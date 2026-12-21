import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Medicine } from '../src/models/Medicine.js';
import { RestockDraft } from '../src/models/RestockDraft.js';
import { User } from '../src/models/User.js';
import { dateOnlyToDate, addDaysToDateOnly, getTodayInIST } from '../src/utils/date.js';
import { getTestOwnerToken, withAuth } from './helpers/auth.js';

process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.SMTP_HOST = 'smtp.example.test';
process.env.SMTP_PORT = '587';
process.env.SMTP_SECURE = 'false';
process.env.SMTP_USER = 'test-user';
process.env.SMTP_PASSWORD = 'test-password';
process.env.SMTP_FROM = 'MedStock <medstock@example.test>';

const sendMail = jest.fn();
const createTransport = jest.fn(() => ({ sendMail }));
jest.unstable_mockModule('nodemailer', () => ({
  default: { createTransport },
}));

const { default: app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { appendEvent } = await import('../src/services/restockService.js');
const { connectDatabase } = await import('../src/config/db.js');
const expiry = dateOnlyToDate(addDaysToDateOnly(getTodayInIST(), 60));

describe('Restock order API', () => {
  let mongo;
  let token;
  let userId;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDatabase(mongo.getUri());
    await Promise.all([Medicine.init(), RestockDraft.init()]);
    token = await getTestOwnerToken(app);
    userId = (await User.findOne({ email: 'owner@example.test' }))._id;
  }, 30000);

  beforeEach(async () => {
    await Promise.all([Medicine.deleteMany({}), RestockDraft.deleteMany({})]);
    sendMail.mockReset();
    sendMail.mockResolvedValue({ messageId: 'mock-message-id' });
    createTransport.mockClear();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  async function createMedicine(overrides = {}, ownerId = userId) {
    return Medicine.create({
      userId: ownerId,
      name: 'Paracetamol 500 mg',
      batchNo: `PCM-${Date.now()}-${Math.random()}`,
      quantity: 3,
      expiryDate: expiry,
      supplierName: 'Northstar Pharma',
      supplierEmail: 'orders@example.test',
      supplierPhone: '+91 98765 43210',
      ...overrides,
    });
  }

  async function createDraft(medicine, channel = 'email', ownerToken = token) {
    return withAuth(request(app).post('/api/restock/drafts'), ownerToken)
      .send({ medicineId: medicine.id, quantity: 20, channel });
  }

  it('rejects an unreasonably large restock quantity', async () => {
    const medicine = await createMedicine();
    const response = await withAuth(request(app).post('/api/restock/drafts'), token)
      .send({ medicineId: medicine.id, quantity: 10000000, channel: 'email' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  async function sendEmail(draftId, ownerToken = token) {
    return withAuth(request(app).post(`/api/restock/drafts/${draftId}/send`), ownerToken)
      .send({ confirm: true });
  }

  function extractDispatchToken() {
    const email = sendMail.mock.calls[sendMail.mock.calls.length - 1][0];
    return new URL(email.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
  }

  async function sentEmailOrder() {
    const medicine = await createMedicine();
    const created = await createDraft(medicine);
    const sent = await sendEmail(created.body.draft._id);
    return { medicine, created, sent, rawToken: extractDispatchToken() };
  }

  it('creates a drafted order with a created event and sends no email', async () => {
    const medicine = await createMedicine();
    const response = await createDraft(medicine);

    expect(response.status).toBe(201);
    expect(response.body.draft.status).toBe('drafted');
    expect(response.body.draft.lines).toEqual([{
      medicineId: medicine.id,
      medicineName: medicine.name,
      batchNo: medicine.batchNo,
      quantity: 20,
    }]);
    expect(response.body.draft.events.map((event) => [event.status, event.by]))
      .toEqual([['created', 'owner']]);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('requires confirm true before sending email', async () => {
    const medicine = await createMedicine();
    const created = await createDraft(medicine);
    const response = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: false });

    expect(response.status).toBe(400);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sends an email, records sent state and event, and stores only a token hash', async () => {
    const medicine = await createMedicine();
    const created = await createDraft(medicine);
    const response = await sendEmail(created.body.draft._id);
    const rawToken = extractDispatchToken();
    const stored = await RestockDraft.collection.findOne({
      _id: new mongoose.Types.ObjectId(created.body.draft._id),
    });
    const expectedHash = createHash('sha256').update(rawToken).digest('hex');
    const email = sendMail.mock.calls[0][0];

    expect(response.status).toBe(200);
    expect(response.body.draft.status).toBe('sent');
    expect(response.body.draft.sentAt).toBeTruthy();
    expect(response.body.draft.dispatchTokenHash).toBeUndefined();
    expect(stored.dispatchTokenHash).toBe(expectedHash);
    expect(stored.dispatchTokenHash).not.toBe(rawToken);
    expect(JSON.stringify(stored)).not.toContain(rawToken);
    expect(stored.dispatchTokenExpiresAt.getTime())
      .toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60 * 1000);
    expect(stored.dispatchTokenExpiresAt.getTime())
      .toBeLessThanOrEqual(Date.now() + 7 * 24 * 60 * 60 * 1000);
    expect(/Track or confirm this order: http:\/\/localhost:5173\/supplier\/order\?token=[a-f\d]{64}/i
      .test(email.text)).toBe(true);
    expect(/Track or confirm this order: <a href="http:\/\/localhost:5173\/supplier\/order\?token=[a-f\d]{64}"/i
      .test(email.html)).toBe(true);
    expect(response.body.draft.events.map((event) => [event.status, event.by]))
      .toEqual([['created', 'owner'], ['sent', 'owner']]);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'orders@example.test',
      subject: 'Restock request: Paracetamol 500 mg',
    }));
  });

  it('leaves the order drafted without a token when email delivery fails', async () => {
    const medicine = await createMedicine();
    const created = await createDraft(medicine);
    sendMail.mockRejectedValueOnce(Object.assign(
      new Error('SMTP delivery failed'),
      { code: 'ETEST', command: 'DATA', responseCode: 550 },
    ));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const response = await sendEmail(created.body.draft._id);
      const stored = await RestockDraft.collection.findOne({
        _id: new mongoose.Types.ObjectId(created.body.draft._id),
      });

      expect(response.status).toBe(502);
      expect(stored.status).toBe('drafted');
      expect(stored.dispatchTokenHash).toBeUndefined();
      expect(stored.dispatchTokenExpiresAt).toBeUndefined();
      expect(stored.events.map((event) => event.status)).toEqual(['created']);
      expect(log).toHaveBeenCalledWith('Restock email delivery failed', {
        code: 'ETEST',
        command: 'DATA',
        responseCode: 550,
      });
    } finally {
      log.mockRestore();
    }
  });

  it('returns only supplier-safe fields from a valid public order link', async () => {
    const { medicine, rawToken } = await sentEmailOrder();
    const response = await request(app).get(
      `/api/supplier/orders?token=${encodeURIComponent(rawToken)}`,
    );

    expect(response.status).toBe(200);
    expect(Object.keys(response.body.order).sort()).toEqual([
      'batchNo',
      'lines',
      'medicineName',
      'orderDate',
      'quantity',
      'status',
    ]);
    expect(response.body.order).toMatchObject({
      medicineName: medicine.name,
      batchNo: medicine.batchNo,
      quantity: 20,
      status: 'sent',
    });
    expect(Number.isNaN(Date.parse(response.body.order.orderDate))).toBe(false);
  });

  it('dispatches using the supplier token and appends the supplier event', async () => {
    const { created, rawToken } = await sentEmailOrder();
    const response = await request(app).post('/api/supplier/orders/dispatch')
      .send({ token: rawToken });
    const stored = await RestockDraft.findById(created.body.draft._id)
      .select('+dispatchTokenHash +dispatchTokenExpiresAt +dispatchTokenReplayHash')
      .lean();

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('dispatched');
    expect(stored.status).toBe('dispatched');
    expect(stored.dispatchedAt).toBeTruthy();
    expect(stored.dispatchTokenHash).toBeUndefined();
    expect(stored.dispatchTokenExpiresAt).toBeUndefined();
    expect(stored.dispatchTokenReplayHash)
      .toBe(createHash('sha256').update(rawToken).digest('hex'));
    expect(stored.events.map((event) => [event.status, event.by]))
      .toEqual([['created', 'owner'], ['sent', 'owner'], ['dispatched', 'supplier']]);
  });

  it('round-trips an emailed order through public dispatch and the authenticated owner list', async () => {
    const { medicine, rawToken } = await sentEmailOrder();
    const supplierOrder = await request(app).get(
      `/api/supplier/orders?token=${encodeURIComponent(rawToken)}`,
    );
    const unauthenticatedOwnerList = await request(app).get('/api/restock/orders');
    const dispatch = await request(app).post('/api/supplier/orders/dispatch')
      .send({ token: rawToken });
    const ownerList = await withAuth(request(app).get('/api/restock/orders'), token);
    const order = ownerList.body.orders[0];

    expect(supplierOrder.status).toBe(200);
    expect(supplierOrder.body.order).toMatchObject({
      medicineName: medicine.name,
      batchNo: medicine.batchNo,
      quantity: 20,
      status: 'sent',
    });
    expect(unauthenticatedOwnerList.status).toBe(401);
    expect(dispatch.status).toBe(200);
    expect(dispatch.body).toEqual({ status: 'dispatched' });
    expect(ownerList.status).toBe(200);
    expect(ownerList.body).toHaveProperty('orders');
    expect(order).toMatchObject({
      supplierName: 'Northstar Pharma',
      status: 'dispatched',
      lines: [expect.objectContaining({
        medicineName: medicine.name,
        batchNo: medicine.batchNo,
        quantity: 20,
      })],
    });
    expect(order.sentAt).toBeTruthy();
    expect(order.dispatchedAt).toBeTruthy();
    expect(order.events.map(({ status, by }) => [status, by])).toEqual([
      ['created', 'owner'],
      ['sent', 'owner'],
      ['dispatched', 'supplier'],
    ]);
  });

  it('normalizes legacy orders that lack line snapshots and event history', async () => {
    const medicine = await createMedicine();
    const createdAt = new Date('2025-01-01T00:00:00.000Z');
    const sentAt = new Date('2025-01-02T00:00:00.000Z');
    const dispatchedAt = new Date('2025-01-03T00:00:00.000Z');
    await RestockDraft.collection.insertOne({
      userId,
      medicineId: medicine._id,
      quantity: 12,
      channel: 'email',
      message: 'Legacy order',
      status: 'dispatched',
      createdAt,
      sentAt,
      dispatchedAt,
    });

    const response = await withAuth(request(app).get('/api/restock/orders'), token);
    const [order] = response.body.orders;

    expect(response.status).toBe(200);
    expect(order).toMatchObject({
      supplierName: 'Northstar Pharma',
      status: 'dispatched',
      lines: [{
        medicineId: medicine.id,
        medicineName: medicine.name,
        batchNo: medicine.batchNo,
        quantity: 12,
      }],
    });
    expect(order.events.map(({ status, by }) => [status, by])).toEqual([
      ['created', 'owner'],
      ['sent', 'owner'],
      ['dispatched', 'system'],
    ]);
  });

  it('returns 409 for a repeated dispatch and 404 for expired or random tokens', async () => {
    const { created, rawToken } = await sentEmailOrder();
    const first = await request(app).post('/api/supplier/orders/dispatch')
      .send({ token: rawToken });
    const repeated = await request(app).post('/api/supplier/orders/dispatch')
      .send({ token: rawToken });
    const randomToken = 'a'.repeat(64);
    const random = await request(app).post('/api/supplier/orders/dispatch')
      .send({ token: randomToken });

    expect(first.status).toBe(200);
    expect(repeated.status).toBe(409);
    expect(repeated.body.error.message).toBe('Order has already been dispatched');
    expect(random.status).toBe(404);

    const another = await sentEmailOrder();
    await RestockDraft.updateOne(
      { _id: another.created.body.draft._id, userId },
      { $set: { dispatchTokenExpiresAt: new Date(Date.now() - 1000) } },
    );
    const expired = await request(app).post('/api/supplier/orders/dispatch')
      .send({ token: another.rawToken });
    const expiredLookup = await request(app).get(
      `/api/supplier/orders?token=${encodeURIComponent(another.rawToken)}`,
    );
    const randomLookup = await request(app).get(
      `/api/supplier/orders?token=${randomToken}`,
    );

    expect(expired.status).toBe(404);
    expect(expiredLookup.status).toBe(404);
    expect(randomLookup.status).toBe(404);
    expect(expiredLookup.body.error.code).toBe(randomLookup.body.error.code);
    expect(expiredLookup.body.error.message).toBe(randomLookup.body.error.message);
    expect(created.body.draft.status).toBe('drafted');
  });

  it('does not allow a dispatched order to transition back to sent', async () => {
    const { created, rawToken } = await sentEmailOrder();
    await request(app).post('/api/supplier/orders/dispatch').send({ token: rawToken });
    const order = await RestockDraft.findOne({ _id: created.body.draft._id, userId });

    await expect(appendEvent(order, 'sent', 'owner')).rejects.toMatchObject({
      statusCode: 409,
      code: 'ORDER_ALREADY_DISPATCHED',
    });
    expect((await RestockDraft.findById(order._id)).status).toBe('dispatched');
  });

  it('lists only the authenticated owner orders with ordered event history', async () => {
    const medicine = await createMedicine();
    const created = await createDraft(medicine);
    await sendEmail(created.body.draft._id);
    const otherOwner = await User.create({
      name: 'Other Owner',
      email: 'other-owner@example.test',
      passwordHash: 'test-hash',
      role: 'owner',
    });
    const otherOwnerToken = jwt.sign(
      { role: 'owner', sessionVersion: 0 },
      env.JWT_SECRET,
      { subject: otherOwner.id, expiresIn: '1h' },
    );
    const otherMedicine = await createMedicine({
      name: 'Other medicine',
      supplierName: 'Other supplier',
      supplierEmail: 'other@example.test',
    }, otherOwner._id);
    await createDraft(otherMedicine, 'email', otherOwnerToken);

    const response = await withAuth(request(app).get('/api/restock/orders'), token);
    const otherResponse = await withAuth(
      request(app).get('/api/restock/orders'),
      otherOwnerToken,
    );

    expect(response.status).toBe(200);
    expect(response.body.orders).toHaveLength(1);
    expect(response.body.orders[0]).toMatchObject({
      supplierName: 'Northstar Pharma',
      status: 'sent',
      lines: [expect.objectContaining({ medicineName: medicine.name })],
    });
    expect(response.body.orders[0].events.map((event) => event.status))
      .toEqual(['created', 'sent']);
    expect(otherResponse.body.orders).toHaveLength(1);
    expect(otherResponse.body.orders[0].supplierName).toBe('Other supplier');
  });

  it('keeps WhatsApp drafts unsent until the owner confirms the link was opened', async () => {
    const medicine = await createMedicine();
    const created = await createDraft(medicine, 'whatsapp');
    const sendUrl = `/api/restock/drafts/${created.body.draft._id}/send`;
    const linkResponse = await withAuth(request(app).post(sendUrl), token)
      .send({ confirm: true });

    expect(linkResponse.status).toBe(200);
    expect(linkResponse.body.draft.status).toBe('drafted');
    expect(linkResponse.body.requiresOpenConfirmation).toBe(true);
    expect(linkResponse.body.link).toContain('https://wa.me/919876543210?text=');
    expect(sendMail).not.toHaveBeenCalled();

    const sentResponse = await withAuth(request(app).post(sendUrl), token)
      .send({ confirm: true, opened: true });
    expect(sentResponse.status).toBe(200);
    expect(sentResponse.body.draft.status).toBe('sent');
    expect(sentResponse.body.draft.events.map((event) => event.status))
      .toEqual(['created', 'sent']);
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('supports cancellation of drafted orders with an owner event', async () => {
    const medicine = await createMedicine();
    const created = await createDraft(medicine);
    const response = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/cancel`),
      token,
    ).send({ confirm: true });

    expect(response.status).toBe(200);
    expect(response.body.draft.status).toBe('cancelled');
    expect(response.body.draft.events.map((event) => [event.status, event.by]))
      .toEqual([['created', 'owner'], ['cancelled', 'owner']]);
  });
});
