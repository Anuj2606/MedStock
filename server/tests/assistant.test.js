import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Medicine } from '../src/models/Medicine.js';
import { RestockDraft } from '../src/models/RestockDraft.js';
import { AssistantConversation } from '../src/models/AssistantConversation.js';
import { User } from '../src/models/User.js';
import { executeMedstockTool } from '../src/llm/medstockTools.js';
import { addDaysToDateOnly, dateOnlyToDate, getTodayInIST } from '../src/utils/date.js';
import { getTestOwnerToken, withAuth } from './helpers/auth.js';

process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';
process.env.LLM_API_KEY = 'test-api-key';

const originalFetch = globalThis.fetch;
const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const sendMail = jest.fn();
const createTransport = jest.fn(() => ({ sendMail }));
jest.unstable_mockModule('nodemailer', () => ({
  default: { createTransport },
}));

const { default: app } = await import('../src/app.js');
const { connectDatabase } = await import('../src/config/db.js');
const expiry = dateOnlyToDate(addDaysToDateOnly(getTodayInIST(), 60));

function providerResponse(parts) {
  return {
    ok: true,
    json: async () => ({ candidates: [{ content: { role: 'model', parts } }] }),
  };
}

describe('Assistant API', () => {
  let mongo;
  let token;
  let userId;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDatabase(mongo.getUri());
    await Promise.all([Medicine.init(), RestockDraft.init(), AssistantConversation.init()]);
    token = await getTestOwnerToken(app);
    userId = (await User.findOne({ email: 'owner@example.test' }))._id;
  }, 30000);

  beforeEach(async () => {
    await Promise.all([
      Medicine.deleteMany({}),
      RestockDraft.deleteMany({}),
      AssistantConversation.deleteMany({}),
    ]);
    fetchMock.mockReset();
    sendMail.mockReset();
    createTransport.mockClear();
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  async function createMedicine(overrides = {}) {
    return Medicine.create({
      userId,
      name: 'Paracetamol 500 mg',
      batchNo: 'PCM-001',
      quantity: 2,
      reorderLevel: 10,
      expiryDate: expiry,
      supplierName: 'Northstar Pharma',
      supplierEmail: 'orders@example.test',
      supplierPhone: '+91 98765 43210',
      ...overrides,
    });
  }

  function chat(message = 'Check inventory') {
    return withAuth(request(app).post('/api/assistant/chat'), token)
      .send({ messages: [{ role: 'user', content: message }] });
  }

  it('requires owner authentication and a final user message', async () => {
    const unauthorized = await request(app).post('/api/assistant/chat')
      .send({ messages: [{ role: 'user', content: 'Check stock' }] });
    const invalid = await withAuth(request(app).post('/api/assistant/chat'), token)
      .send({ messages: [{ role: 'assistant', content: 'Earlier answer' }] });

    expect(unauthorized.status).toBe(401);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the low-stock tool and returns the model response', async () => {
    await createMedicine();
    fetchMock
      .mockResolvedValueOnce(providerResponse([{
        functionCall: { name: 'get_low_stock', args: {} },
      }]))
      .mockResolvedValueOnce(providerResponse([{ text: 'Paracetamol is below its reorder level.' }]));

    const response = await chat();

    expect(response.status).toBe(200);
    expect(response.body.reply).toBe('Paracetamol is below its reorder level.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstRequest = JSON.parse(fetchMock.mock.calls[0][1].body);
    const systemInstruction = firstRequest.systemInstruction.parts[0].text;
    expect(systemInstruction).toContain('Your name is Doosey');
    expect(systemInstruction).toContain('Use plain text only');
    expect(firstRequest.tools[0].functionDeclarations.map(({ name }) => name)).toEqual([
      'get_expiring',
      'get_low_stock',
      'get_medicine',
      'draft_restock',
    ]);
    expect(JSON.stringify(fetchMock.mock.calls[1][1].body)).not.toContain('orders@example.test');
  });

  it('scopes low-stock assistant results to the authenticated user', async () => {
    await createMedicine();
    const otherOwner = await User.create({
      name: 'Other Owner',
      email: 'other-owner@example.test',
      passwordHash: 'test-hash',
      role: 'owner',
    });
    await Medicine.create({
      userId: otherOwner._id,
      name: 'Private low-stock medicine',
      batchNo: 'PRIVATE-LOW',
      quantity: 0,
      reorderLevel: 10,
      expiryDate: expiry,
    });

    const medicines = await executeMedstockTool('get_low_stock', {}, userId);

    expect(medicines).toHaveLength(1);
    expect(medicines[0].name).toBe('Paracetamol 500 mg');
  });

  it('saves conversations and returns them through the authenticated history endpoints', async () => {
    await createMedicine({ batchNo: 'BASE-001' });
    fetchMock
      .mockResolvedValueOnce(providerResponse([{ text: 'There are two units left.' }]))
      .mockResolvedValueOnce(providerResponse([{ text: 'The stock is below the reorder level.' }]));

    const first = await chat('Anything worrying on my shelves?');
    const second = await withAuth(request(app).post('/api/assistant/chat'), token)
      .send({
        conversationId: first.body.conversationId,
        messages: [{ role: 'user', content: 'Is that a problem?' }],
      });

    const list = await withAuth(request(app).get('/api/assistant/conversations'), token);
    const detail = await withAuth(
      request(app).get(`/api/assistant/conversations/${first.body.conversationId}`),
      token,
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.conversationId).toBe(first.body.conversationId);
    expect(list.status).toBe(200);
    expect(list.body.conversations).toHaveLength(1);
    expect(list.body.conversations[0].title).toBe('Anything worrying on my shelves?');
    expect(detail.status).toBe(200);
    expect(detail.body.conversation.messages.map(({ role, content }) => [role, content])).toEqual([
      ['user', 'Anything worrying on my shelves?'],
      ['assistant', 'There are two units left.'],
      ['user', 'Is that a problem?'],
      ['assistant', 'The stock is below the reorder level.'],
    ]);
    const followUpRequest = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(followUpRequest.contents.map(({ role }) => role)).toEqual(['user', 'model', 'user']);
  });

  it('cleans up Markdown markers and filler in assistant replies', async () => {
    await createMedicine({ batchNo: 'BASE-001' });
    fetchMock.mockResolvedValueOnce(providerResponse([{
      text: 'OK. Only one medicine batch expires in the next 30 days:\n* **Amoxicillin 250 mg** (Batch: AMX-2026-B04) expires January 3, 2027. There are 23 units remaining.',
    }]));

    const response = await chat();

    expect(response.status).toBe(200);
    expect(response.body.reply).toBe(
      'Only one medicine batch expires in the next 30 days:\n• Amoxicillin 250 mg (Batch: AMX-2026-B04) expires January 3, 2027. There are 23 units remaining.',
    );
    expect(response.body.reply).not.toMatch(/[*#`]/);
  });

  it('returns expiring and exact-name batches without supplier contact details', async () => {
    const expiringMedicine = await createMedicine({
      name: 'Ibuprofen 200 mg',
      batchNo: 'IBU-001',
      expiryDate: dateOnlyToDate(addDaysToDateOnly(getTodayInIST(), 7)),
    });
    fetchMock
      .mockResolvedValueOnce(providerResponse([
        { functionCall: { name: 'get_expiring', args: { days: 10 } } },
        { functionCall: { name: 'get_medicine', args: { name: 'ibuprofen 200 mg' } } },
      ]))
      .mockResolvedValueOnce(providerResponse([{ text: 'One matching batch expires in 7 days.' }]));

    const response = await chat('Anything worrying on my shelves, please?');

    expect(response.status).toBe(200);
    expect(response.body.reply).toBe('One matching batch expires in 7 days.');
    const toolResponseRequest = JSON.parse(fetchMock.mock.calls[1][1].body);
    const functionResponses = toolResponseRequest.contents.at(-1).parts;
    expect(functionResponses).toHaveLength(2);
    expect(functionResponses[0].functionResponse.response.result[0]).toMatchObject({
      id: expiringMedicine.id,
      name: 'Ibuprofen 200 mg',
      batchNo: 'IBU-001',
    });
    expect(JSON.stringify(functionResponses)).not.toContain('orders@example.test');
  });

  it('rejects invalid model tool arguments before running a tool', async () => {
    await createMedicine({ batchNo: 'BASE-001' });
    fetchMock.mockResolvedValueOnce(providerResponse([{
      functionCall: { name: 'get_expiring', args: { days: 0 } },
    }]));

    const response = await chat();

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('LLM_INVALID_TOOL_ARGUMENTS');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await Medicine.countDocuments()).toBe(1);
  });

  it('does not execute more than three tool calls in a message', async () => {
    await createMedicine({ batchNo: 'BASE-001' });
    const find = jest.spyOn(Medicine, 'find');
    fetchMock.mockResolvedValueOnce(providerResponse(
      Array.from({ length: 4 }, () => ({
        functionCall: { name: 'get_low_stock', args: {} },
      })),
    ));

    try {
      const response = await chat();

      expect(response.status).toBe(200);
      expect(response.body.reply).toContain('up to three inventory lookups');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(find.mock.calls.every(([query]) => Object.keys(query).length === 1)).toBe(true);
    } finally {
      find.mockRestore();
    }
  });

  it('summarizes tool results after the third lookup without offering more tools', async () => {
    await createMedicine();
    fetchMock
      .mockResolvedValueOnce(providerResponse([
        { functionCall: { name: 'get_low_stock', args: {} } },
        { functionCall: { name: 'get_medicine', args: { name: 'Paracetamol 500 mg' } } },
        { functionCall: { name: 'get_expiring', args: { days: 30 } } },
      ]))
      .mockResolvedValueOnce(providerResponse([{ text: 'Paracetamol is low in stock and no batches expire within 30 days.' }]));

    const response = await chat('Anything worrying about my shelves overall?');

    expect(response.status).toBe(200);
    expect(response.body.reply).toBe('Paracetamol is low in stock and no batches expire within 30 days.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const finalRequest = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(finalRequest.tools).toBeUndefined();
    expect(finalRequest.contents.at(-1).parts).toHaveLength(3);
  });

  it('creates only a draft when the model requests a restock draft', async () => {
    const medicine = await createMedicine();
    fetchMock.mockResolvedValueOnce(providerResponse([{
      functionCall: {
        name: 'draft_restock',
        args: { medicineId: medicine.id, quantity: 25, channel: 'email' },
      },
    }]));

    const response = await chat('Please handle that for me, 25 units.');

    expect(response.status).toBe(200);
    expect(response.body.reply).toContain('Nothing was sent');
    expect(response.body.createdDrafts).toHaveLength(1);
    expect(response.body.createdDrafts[0]).toMatchObject({
      medicineId: medicine.id,
      quantity: 25,
      channel: 'email',
      status: 'drafted',
    });
    expect(await RestockDraft.countDocuments()).toBe(1);
    expect(sendMail).not.toHaveBeenCalled();
    expect(createTransport).not.toHaveBeenCalled();
  });
});

describe('Doosey RAG pipeline', () => {
  let mongo;
  let token;
  let userId;
  const ask = (message, extra = {}) => withAuth(request(app).post('/api/assistant/chat'), token)
    .send({ messages: [{ role: 'user', content: message }], ...extra });

  beforeAll(async () => {
    globalThis.fetch = fetchMock;
    mongo = await MongoMemoryServer.create();
    await mongoose.disconnect();
    await connectDatabase(mongo.getUri());
    await Promise.all([Medicine.init(), RestockDraft.init(), AssistantConversation.init()]);
    token = await getTestOwnerToken(app);
    userId = (await User.findOne({ email: 'owner@example.test' }))._id;
  }, 30000);

  beforeEach(async () => {
    await Promise.all([Medicine.deleteMany({}), RestockDraft.deleteMany({}), AssistantConversation.deleteMany({})]);
    fetchMock.mockReset();
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  const make = (overrides) => Medicine.create({
    userId,
    name: 'Cetirizine 10 mg',
    batchNo: 'CET-1',
    quantity: 3,
    reorderLevel: 10,
    price: 5,
    expiryDate: expiry,
    supplierName: 'Northstar Pharma',
    supplierEmail: 'orders@example.test',
    ...overrides,
  });

  it('answers predefined questions from the database without calling the model', async () => {
    await make();
    const response = await ask('which medicines are low on stock?');
    expect(response.status).toBe(200);
    expect(response.body.reply).toContain('Cetirizine 10 mg: only 3 left');
    expect(response.body.intent).toBe('low_stock');
    expect(response.body.via).toBe('data');
    expect(response.body.sources[0]).toMatchObject({ type: 'medicine', label: 'Cetirizine 10 mg · CET-1' });
    expect(response.body.followUps.length).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify(response.body)).not.toContain('orders@example.test');
  });

  it('finds a medicine despite typos and refreshes cached answers after a data change', async () => {
    await make();
    const first = await ask('how much cetirizin do we have');
    expect(first.body.intent).toBe('medicine_lookup');
    expect(first.body.reply).toContain('You have 3 units of Cetirizine 10 mg');

    expect((await ask('how much cetirizin do we have')).body.via).toBe('cache');

    await Medicine.updateOne({ userId, batchNo: 'CET-1' }, { quantity: 40 });
    const after = await ask('how much cetirizin do we have');
    expect(after.body.via).toBe('data');
    expect(after.body.reply).toContain('You have 40 units of Cetirizine 10 mg');
  });

  it('never leaks another owner\'s data', async () => {
    await make({ userId: new mongoose.Types.ObjectId(), name: 'Secret Drug', batchNo: 'S-1' });
    const response = await ask('which medicines are low on stock?');
    expect(response.body.reply).not.toContain('Secret');
  });

  it('collects missing details over turns and creates only a draft', async () => {
    await make();
    const first = await ask('draft a restock for cetirizine');
    expect(first.body.reply).toMatch(/^How many units of Cetirizine 10 mg/);
    expect(first.body.createdDrafts).toEqual([]);

    const second = await ask('40 units by email', { conversationId: first.body.conversationId });
    expect(second.body.createdDrafts).toHaveLength(1);
    expect(second.body.createdDrafts[0]).toMatchObject({ quantity: 40, channel: 'email', status: 'drafted' });
    expect(await RestockDraft.countDocuments({ status: 'drafted' })).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the model with retrieved records for open questions', async () => {
    await make();
    fetchMock.mockResolvedValueOnce(providerResponse([{ text: 'Looks fine.' }]));
    const response = await ask('Anything odd about the Northstar Pharma batches?');
    expect(response.body.reply).toBe('Looks fine.');
    expect(response.body.via).toBe('llm');
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.systemInstruction.parts[0].text).toContain('Retrieved owner data');
    expect(sent.systemInstruction.parts[0].text).not.toContain('orders@example.test');
  });

  it('declines medical advice and counts drafted orders as pending', async () => {
    await make();
    const medical = await ask('what are the side effects of cetirizine?');
    expect(medical.body.intent).toBe('medical_advice');
    expect(medical.body.reply).toContain("can't advise on medical");
    await ask('draft a restock for cetirizine, 20 units by email');
    const pending = await ask('which restock orders are pending?');
    expect(pending.body.reply).toContain('1 draft is saved but not sent yet');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('degrades gracefully when the model is rate limited or fails', async () => {
    await make();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({ error: { status: 'RESOURCE_EXHAUSTED' } }) });
    const limited = await ask('Anything odd about the Northstar Pharma batches?');
    expect(limited.status).toBe(200);
    expect(limited.body.via).toBe('fallback');
    expect(limited.body.reply).toContain('usage limit');
    expect(limited.body.followUps.length).toBeGreaterThan(0);

    fetchMock.mockRejectedValueOnce(new Error('network down'));
    const down = await ask('Is the Northstar Pharma shelf tidy?');
    expect(down.status).toBe(200);
    expect(down.body.via).toBe('fallback');
  });

  it('handles small talk, gibberish and an empty inventory without the model', async () => {
    const empty = await ask('how much paracetamol do we have');
    expect(empty.body.intent).toBe('no_medicines');
    await make();
    expect((await ask('thanks')).body.intent).toBe('smalltalk');
    expect((await ask('???')).body.intent).toBe('help');
    expect((await ask('what is paracetamol used for')).body.intent).toBe('medical_advice');
    expect((await ask('reorder suggestions')).body.intent).toBe('reorder_suggestions');
    expect((await ask('which items are below reorder level')).body.intent).toBe('low_stock');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not mistake a medicine strength for a quantity and keeps the chosen channel', async () => {
    await make({ name: 'Paracetamol 500 mg', batchNo: 'P5' });
    await make({ name: 'Paracetamol 650 mg', batchNo: 'P6' });
    const first = await ask('draft a restock by whatsapp');
    expect(first.body.reply).toContain('(WhatsApp)');
    const second = await ask('paracetamol 650', { conversationId: first.body.conversationId });
    expect(second.body.createdDrafts).toEqual([]);
    expect(second.body.reply).toContain('How many units of Paracetamol 650 mg');
    const third = await ask('120', { conversationId: first.body.conversationId });
    expect(third.body.createdDrafts[0]).toMatchObject({ quantity: 120, channel: 'whatsapp' });
  });

  it('filters batches by units and keeps a stock filter from becoming a restock quantity', async () => {
    await make({ name: 'Big Stock', batchNo: 'B1', quantity: 80 });
    await make({ name: 'Small Stock', batchNo: 'S1', quantity: 5 });
    const first = await ask('draft and order');
    expect(first.body.reply).toContain('Which medicine should I draft a restock for?');
    expect(first.body.reply).toContain('Small Stock');
    const filtered = await ask('units with 22 and above', { conversationId: first.body.conversationId });
    expect(filtered.body.intent).toBe('stock_filter');
    expect(filtered.body.reply).toContain('Big Stock');
    expect(filtered.body.reply).not.toContain('Small Stock');
    expect(filtered.body.createdDrafts).toEqual([]);
    expect((await ask('stock under 10')).body.reply).toContain('Small Stock');
  });

  it('describes older orders that have no supplier or lines and groups repeats', async () => {
    const batch = await make({ name: 'Legacy Drug', batchNo: 'L1' });
    const old = { userId, medicineId: batch._id, quantity: 10, channel: 'email', message: 'hello', status: 'sent', sentAt: new Date() };
    await RestockDraft.collection.insertMany([{ ...old }, { ...old }, { ...old }]);
    const response = await ask('which restock orders are pending?');
    expect(response.body.reply).toContain('3 orders are with suppliers');
    expect(response.body.reply).toContain('Legacy Drug from Northstar Pharma: 3 orders, 30 units in all');
    expect(response.body.reply).not.toContain('Supplier:');
  });

  it('names older sales that only stored a medicine id', async () => {
    const batch = await make({ name: 'Idonly Drug', batchNo: 'ID1', quantity: 50 });
    const { Sale } = await import('../src/models/Sale.js');
    await Sale.collection.insertOne({ userId, medicineId: batch._id, quantity: 7, soldAt: new Date(), status: 'sold', soldBy: 'owner', batchDetails: [] });
    const response = await ask('what sells best');
    expect(response.body.reply).toContain('Idonly Drug');
    expect(response.body.reply).not.toContain('Unknown medicine');
  });

  it('understands Hindi and Hinglish questions from the database without the model', async () => {
    await make({ name: 'Paracetamol 500 mg', batchNo: 'HP1', quantity: 36 });
    await make({ name: 'Cetirizine 10 mg', batchNo: 'HC1', quantity: 3 });
    const stock = await ask('पैरासिटामोल कितना है');
    expect(stock.body.intent).toBe('medicine_lookup');
    expect(stock.body.reply).toContain('36 units of Paracetamol 500 mg');
    expect((await ask('कौन सी दवाइयां कम हैं')).body.intent).toBe('low_stock');
    expect((await ask('kaunsi dawai kam hai')).body.reply).toContain('Cetirizine 10 mg');
    expect((await ask('सेटिरिज़िन का स्टॉक कितना है')).body.reply).toContain('Cetirizine 10 mg');
    expect((await ask('is hafte ki bikri batao')).body.intent).toBe('sales_summary');
    expect((await ask('नमस्ते')).body.intent).toBe('greeting');
    expect((await ask('30 यूनिट से ज्यादा वाली दवाइयां')).body.reply).toContain('Paracetamol 500 mg');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lists the medicines in stock without calling the model', async () => {
    await make({ name: 'Alpha Tab', batchNo: 'L1', quantity: 12 });
    await make({ name: 'Beta Syrup', batchNo: 'L2', quantity: 0 });
    for (const q of ['What are the medicnies available ?', 'list all my medicines', 'what do we have']) {
      const response = await ask(q);
      expect(response.body.intent).toBe('list_medicines');
      expect(response.body.reply).toContain('Alpha Tab: 12 units');
      expect(response.body.reply).toContain('Beta Syrup: out of stock');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats the draught typo as draft', async () => {
    await make({ name: 'Draftable', batchNo: 'D1', quantity: 5 });
    expect((await ask('what is the recent draught status')).body.intent).toBe('orders_status');
  });

  it('answers price questions and formats money and wording cleanly', async () => {
    await make({ name: 'Priced Drug', batchNo: 'PR1', quantity: 20, price: 12.5 });
    await make({ name: 'Second Drug', batchNo: 'PR2', quantity: 10, price: 1000 });
    const price = await ask('what is the price of priced drug');
    expect(price.body.intent).toBe('medicine_price');
    expect(price.body.reply).toContain('Priced Drug is priced at ₹12.50 per unit.');

    const value = await ask('what is my stock worth');
    expect(value.body.reply).toContain('₹10,250');
    expect(value.body.reply).not.toMatch(/₹10,250\.\d/);

    const sales = await ask('sales of priced drug this week');
    expect(sales.body.reply).toContain('during this week');
    expect(sales.body.reply).not.toContain('in this week');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves the predefined query list', async () => {
    const response = await withAuth(request(app).get('/api/assistant/suggestions'), token);
    expect(response.status).toBe(200);
    expect(response.body.queries.length).toBeGreaterThan(8);
  });
});
