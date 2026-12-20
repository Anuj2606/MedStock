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
    fetchMock
      .mockResolvedValueOnce(providerResponse([{ text: 'There are two units left.' }]))
      .mockResolvedValueOnce(providerResponse([{ text: 'The stock is below the reorder level.' }]));

    const first = await chat('How much stock remains?');
    const second = await withAuth(request(app).post('/api/assistant/chat'), token)
      .send({
        conversationId: first.body.conversationId,
        messages: [{ role: 'user', content: 'Is it below the reorder level?' }],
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
    expect(list.body.conversations[0].title).toBe('How much stock remains?');
    expect(detail.status).toBe(200);
    expect(detail.body.conversation.messages.map(({ role, content }) => [role, content])).toEqual([
      ['user', 'How much stock remains?'],
      ['assistant', 'There are two units left.'],
      ['user', 'Is it below the reorder level?'],
      ['assistant', 'The stock is below the reorder level.'],
    ]);
    const followUpRequest = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(followUpRequest.contents.map(({ role }) => role)).toEqual(['user', 'model', 'user']);
  });

  it('cleans up Markdown markers and filler in assistant replies', async () => {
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

    const response = await chat('Check Ibuprofen expiring soon.');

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
    fetchMock.mockResolvedValueOnce(providerResponse([{
      functionCall: { name: 'get_expiring', args: { days: 0 } },
    }]));

    const response = await chat();

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('LLM_INVALID_TOOL_ARGUMENTS');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await Medicine.countDocuments()).toBe(0);
  });

  it('does not execute more than three tool calls in a message', async () => {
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
      expect(find).not.toHaveBeenCalled();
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

    const response = await chat('Summarize the Paracetamol stock and expiry.');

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

    const response = await chat('Please create a restock draft for 25 units.');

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
