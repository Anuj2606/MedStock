import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Medicine } from '../src/models/Medicine.js';
import { RestockDraft } from '../src/models/RestockDraft.js';
import { RestockHistory } from '../src/models/RestockHistory.js';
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
const { connectDatabase } = await import('../src/config/db.js');
const expiry = dateOnlyToDate(addDaysToDateOnly(getTodayInIST(), 60));

describe('Restock draft API', () => {
  let mongo;
  let token;
  let userId;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDatabase(mongo.getUri());
    await Promise.all([Medicine.init(), RestockDraft.init(), RestockHistory.init()]);
    token = await getTestOwnerToken(app);
    userId = (await User.findOne({ email: 'owner@example.test' }))._id;
  }, 30000);

  beforeEach(async () => {
    await Promise.all([
      Medicine.deleteMany({}),
      RestockDraft.deleteMany({}),
      RestockHistory.deleteMany({}),
    ]);
    sendMail.mockReset();
    sendMail.mockResolvedValue({ messageId: 'mock-message-id' });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) {
      await mongo.stop();
    }
  });

  async function createMedicine(overrides = {}) {
    return Medicine.create({
      userId,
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

  async function draft(medicine, channel) {
    return withAuth(request(app).post('/api/restock/drafts'), token)
      .send({ medicineId: medicine.id, quantity: 20, channel });
  }

  async function extractDispatchToken() {
    const email = sendMail.mock.calls[0][0];
    const link = email.text.match(/https?:\/\/\S+/)[0];
    return new URL(link).searchParams.get('token');
  }

  it('creates a draft without creating or sending an email', async () => {
    const medicine = await createMedicine();
    const response = await draft(medicine, 'email');

    expect(response.status).toBe(201);
    expect(response.body.draft.status).toBe('drafted');
    expect(response.body.message).toContain('20 units');
    expect(createTransport).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('retrieves a saved draft for review', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    const response = await withAuth(
      request(app).get(`/api/restock/drafts/${created.body.draft._id}`),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.body.draft._id).toBe(created.body.draft._id);
    expect(response.body.draft.message).toBe(created.body.draft.message);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('rejects sending without confirm true', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    const response = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: false });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(createTransport).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sends email only after confirmation and marks the draft sent', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    const response = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });

    expect(response.status).toBe(200);
    expect(response.body.draft.status).toBe('sent');
    expect(response.body.draft.sentAt).toBeTruthy();
    expect(createTransport).toHaveBeenCalledWith({
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      auth: { user: 'test-user', pass: 'test-password' },
    });
    expect(createTransport).toHaveBeenCalledTimes(1);
    const email = sendMail.mock.calls[0][0];
    expect(email.to === 'orders@example.test').toBe(true);
    expect(email.subject === 'Restock request: Paracetamol 500 mg').toBe(true);
  });

  it('includes the confirmation link and stores only a dispatch token hash', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    let confirmationLinkIncludedAtSend = false;
    let tokenHashWasStoredBeforeSend = false;
    sendMail.mockImplementationOnce(async ({ text }) => {
      confirmationLinkIncludedAtSend = text.includes(
        'Track or confirm this order: http://localhost:5173/supplier/order?token=',
      );
      const draftBeforeSend = await RestockDraft.collection.findOne({
        _id: new mongoose.Types.ObjectId(created.body.draft._id),
      });
      tokenHashWasStoredBeforeSend = Boolean(
        draftBeforeSend.dispatchTokenHash || draftBeforeSend.dispatchTokenExpiresAt,
      );
      return { messageId: 'mock-message-id' };
    });
    const response = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });
    const rawToken = await extractDispatchToken();
    const storedDraft = await RestockDraft.collection.findOne({
      _id: new mongoose.Types.ObjectId(created.body.draft._id),
    });
    const expectedHash = createHash('sha256').update(rawToken).digest('hex');
    const history = await RestockHistory.findOne({
      userId,
      draftId: created.body.draft._id,
    }).lean();
    const email = sendMail.mock.calls[0][0];
    const supplierLink = new URL(email.text.match(/https?:\/\/\S+/)[0]);

    expect(response.status).toBe(200);
    expect(response.body.draft.dispatchTokenHash).toBeUndefined();
    expect(response.body.draft.dispatchTokenExpiresAt).toBeUndefined();
    expect(storedDraft.dispatchTokenHash === expectedHash).toBe(true);
    expect(storedDraft.dispatchTokenHash === rawToken).toBe(false);
    expect(Object.values(storedDraft).some((value) => value === rawToken)).toBe(false);
    expect(storedDraft.dispatchTokenExpiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(storedDraft.dispatchTokenExpiresAt.getTime())
      .toBeLessThanOrEqual(Date.now() + 7 * 24 * 60 * 60 * 1000);
    expect(supplierLink.origin === 'http://localhost:5173').toBe(true);
    expect(supplierLink.pathname === '/supplier/order').toBe(true);
    expect(email.text.includes(
      'Track or confirm this order: http://localhost:5173/supplier/order?token=',
    )).toBe(true);
    expect(email.html.includes(
      'Track or confirm this order: <a href="http://localhost:5173/supplier/order?token=',
    )).toBe(true);
    expect(confirmationLinkIncludedAtSend).toBe(true);
    expect(tokenHashWasStoredBeforeSend).toBe(false);
    expect(supplierLink.searchParams.has('token')).toBe(true);
    expect(history).toMatchObject({
      supplierName: 'Northstar Pharma',
      supplierEmail: 'orders@example.test',
      medicineId: medicine._id,
      medicineName: 'Paracetamol 500 mg',
      quantity: 20,
      channel: 'email',
      status: 'sent',
    });
    expect(history.sentAt).toBeTruthy();
  });

  it('generates a different supplier link for each email restock', async () => {
    const firstMedicine = await createMedicine();
    const firstDraft = await draft(firstMedicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${firstDraft.body.draft._id}/send`),
      token,
    ).send({ confirm: true });

    const secondMedicine = await createMedicine();
    const secondDraft = await draft(secondMedicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${secondDraft.body.draft._id}/send`),
      token,
    ).send({ confirm: true });

    const firstEmail = sendMail.mock.calls[0][0];
    const secondEmail = sendMail.mock.calls[1][0];
    const firstToken = new URL(firstEmail.text.match(/https?:\/\/\S+/)[0])
      .searchParams.get('token');
    const secondToken = new URL(secondEmail.text.match(/https?:\/\/\S+/)[0])
      .searchParams.get('token');
    const supplierLinkPrefix =
      'Track or confirm this order: http://localhost:5173/supplier/order?token=';

    expect(firstEmail.text.includes(supplierLinkPrefix)).toBe(true);
    expect(secondEmail.text.includes(supplierLinkPrefix)).toBe(true);
    expect(firstToken !== secondToken).toBe(true);
  });

  it('confirms dispatch with a valid email token and rejects reuse', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });
    const rawToken = await extractDispatchToken();

    const confirmed = await request(app).post('/api/restock/confirm-dispatch')
      .send({ token: rawToken });
    const reused = await request(app).post('/api/restock/confirm-dispatch')
      .send({ token: rawToken });
    const storedDraft = await RestockDraft.collection.findOne({
      _id: new mongoose.Types.ObjectId(created.body.draft._id),
    });
    const history = await RestockHistory.findOne({
      userId,
      draftId: created.body.draft._id,
    }).lean();

    expect(confirmed.status).toBe(200);
    expect(confirmed.body.message).toBe('Dispatch confirmed successfully.');
    expect(reused.status).toBe(400);
    expect(reused.body.error.code).toBe('INVALID_OR_EXPIRED_DISPATCH_TOKEN');
    expect(reused.body.error.message)
      .toBe('This dispatch confirmation is invalid, expired, or has already been used');
    expect(storedDraft.status).toBe('dispatched');
    expect(storedDraft.dispatchedAt).toBeTruthy();
    expect(storedDraft.dispatchTokenHash).toBeUndefined();
    expect(storedDraft.dispatchTokenExpiresAt).toBeUndefined();
    expect(history.status).toBe('dispatched');
    expect(history.dispatchedAt).toBeTruthy();
  });

  it('supplier order lookup returns only the permitted order details', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });
    const rawToken = await extractDispatchToken();

    const response = await request(app).get(
      `/api/supplier/orders?token=${encodeURIComponent(rawToken)}`,
    );

    expect(response.status).toBe(200);
    expect(Object.keys(response.body.order).sort()).toEqual([
      'batchNo',
      'medicineName',
      'orderDate',
      'quantity',
    ]);
    expect(response.body.order.medicineName).toBe('Paracetamol 500 mg');
    expect(response.body.order.batchNo).toBe(medicine.batchNo);
    expect(response.body.order.quantity).toBe(20);
    expect(Number.isNaN(Date.parse(response.body.order.orderDate))).toBe(false);
  });

  it('supplier dispatch consumes the token and a second dispatch returns 409', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });
    const rawToken = await extractDispatchToken();
    const dispatchUrl = '/api/supplier/orders/dispatch';

    const dispatched = await request(app).post(dispatchUrl).send({ token: rawToken });
    const secondDispatch = await request(app).post(dispatchUrl).send({ token: rawToken });
    const supplierGetAfterDispatch = await request(app).get(
      `/api/supplier/orders?token=${encodeURIComponent(rawToken)}`,
    );
    const storedDraft = await RestockDraft.collection.findOne({
      _id: new mongoose.Types.ObjectId(created.body.draft._id),
    });
    const history = await RestockHistory.findOne({
      userId,
      draftId: created.body.draft._id,
    }).lean();

    expect(dispatched.status).toBe(200);
    expect(secondDispatch.status).toBe(409);
    expect(secondDispatch.body.error.code).toBe('ORDER_ALREADY_DISPATCHED');
    expect(supplierGetAfterDispatch.status).toBe(404);
    expect(storedDraft.status).toBe('dispatched');
    expect(storedDraft.dispatchedAt).toBeTruthy();
    expect(storedDraft.dispatchTokenHash).toBeUndefined();
    expect(storedDraft.dispatchTokenExpiresAt).toBeUndefined();
    expect(history.status).toBe('dispatched');
    expect(history.dispatchedAt).toBeTruthy();
  });

  it('supplier order lookup gives the same 404 for expired and random tokens', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });
    const expiredToken = await extractDispatchToken();
    await RestockDraft.updateOne(
      { _id: created.body.draft._id, userId },
      { $set: { dispatchTokenExpiresAt: new Date(Date.now() - 1000) } },
    );

    const expired = await request(app).get(
      `/api/supplier/orders?token=${encodeURIComponent(expiredToken)}`,
    );
    const random = await request(app).get(
      '/api/supplier/orders?token=random-unmatched-token',
    );
    const historyResponse = await withAuth(request(app).get('/api/restock/history'), token);

    expect(expired.status).toBe(404);
    expect(random.status).toBe(404);
    expect(expired.body.error.code).toBe('SUPPLIER_ORDER_NOT_FOUND');
    expect(random.body.error.code).toBe(expired.body.error.code);
    expect(random.body.error.message).toBe(expired.body.error.message);
    expect(historyResponse.body.history[0].status).toBe('expired');
  });

  it('returns the same generic error for expired and random dispatch tokens', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });
    const expiredToken = await extractDispatchToken();
    await RestockDraft.updateOne(
      { _id: created.body.draft._id, userId },
      { $set: { dispatchTokenExpiresAt: new Date(Date.now() - 1000) } },
    );

    const expired = await request(app).post('/api/restock/confirm-dispatch')
      .send({ token: expiredToken });
    const random = await request(app).post('/api/restock/confirm-dispatch')
      .send({ token: 'random-unmatched-token' });

    expect(expired.status).toBe(400);
    expect(random.status).toBe(400);
    expect(expired.body.error.code).toBe('INVALID_OR_EXPIRED_DISPATCH_TOKEN');
    expect(random.body.error.code).toBe(expired.body.error.code);
    expect(random.body.error.message).toBe(expired.body.error.message);
  });

  it('lists only the authenticated user restock history', async () => {
    const otherSignup = await request(app).post('/api/auth/signup').send({
      name: 'Other Owner',
      email: 'other-owner@example.test',
      password: 'other-owner-password',
    });
    const otherUserId = otherSignup.body.user.id;
    await RestockHistory.create([
      {
        userId,
        draftId: new mongoose.Types.ObjectId(),
        supplierName: 'Current Supplier',
        supplierEmail: 'current@example.test',
        medicineId: new mongoose.Types.ObjectId(),
        medicineName: 'Current Medicine',
        quantity: 4,
        channel: 'email',
        status: 'sent',
        sentAt: new Date('2025-01-02T00:00:00.000Z'),
      },
      {
        userId: otherUserId,
        draftId: new mongoose.Types.ObjectId(),
        supplierName: 'Other Supplier',
        supplierEmail: 'other@example.test',
        medicineId: new mongoose.Types.ObjectId(),
        medicineName: 'Other Medicine',
        quantity: 8,
        channel: 'whatsapp',
        status: 'sent',
        sentAt: new Date('2025-01-03T00:00:00.000Z'),
      },
    ]);

    const response = await withAuth(request(app).get('/api/restock/history'), token);

    expect(response.status).toBe(200);
    expect(response.body.history).toHaveLength(1);
    expect(response.body.history[0].supplierName).toBe('Current Supplier');
    expect(response.body.history[0].medicineName).toBe('Current Medicine');
  });

  it('rejects dispatch without confirm true', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    const response = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/dispatch`),
      token,
    ).send({});

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('rejects dispatch while the draft is still drafted', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    const response = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/dispatch`),
      token,
    ).send({ confirm: true });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('DRAFT_NOT_SENT');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sends one email follow-up and marks a sent draft dispatched', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });
    sendMail.mockClear();

    const response = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/dispatch`),
      token,
    ).send({ confirm: true });

    expect(response.status).toBe(200);
    expect(response.body.draft.status).toBe('dispatched');
    expect(response.body.draft.dispatchedAt).toBeTruthy();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'orders@example.test',
      subject: 'Order dispatched: Paracetamol 500 mg',
      text: 'Order dispatched: Paracetamol 500 mg, quantity 20.',
    }));
  });

  it('rejects dispatching an already dispatched draft', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });
    sendMail.mockClear();

    const firstDispatch = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/dispatch`),
      token,
    ).send({ confirm: true });
    const secondDispatch = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/dispatch`),
      token,
    ).send({ confirm: true });

    expect(firstDispatch.status).toBe(200);
    expect(secondDispatch.status).toBe(409);
    expect(secondDispatch.body.error.code).toBe('DRAFT_ALREADY_DISPATCHED');
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('only marks a WhatsApp draft dispatched after opened confirmation', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'whatsapp');
    const sendUrl = `/api/restock/drafts/${created.body.draft._id}/send`;
    await withAuth(request(app).post(sendUrl), token).send({ confirm: true });
    await withAuth(request(app).post(sendUrl), token).send({ confirm: true, opened: true });
    const dispatchUrl = `/api/restock/drafts/${created.body.draft._id}/dispatch`;

    const linkResponse = await withAuth(request(app).post(dispatchUrl), token)
      .send({ confirm: true });

    expect(linkResponse.status).toBe(200);
    expect(linkResponse.body.draft.status).toBe('sent');
    expect(linkResponse.body.draft.dispatchedAt).toBeUndefined();
    expect(linkResponse.body.requiresOpenConfirmation).toBe(true);
    expect(linkResponse.body.link).toContain('https://wa.me/919876543210?text=');
    expect(new URL(linkResponse.body.link).searchParams.get('text'))
      .toBe('Order dispatched: Paracetamol 500 mg, quantity 20.');

    const dispatched = await withAuth(request(app).post(dispatchUrl), token)
      .send({ confirm: true, opened: true });

    expect(dispatched.status).toBe(200);
    expect(dispatched.body.draft.status).toBe('dispatched');
    expect(dispatched.body.draft.dispatchedAt).toBeTruthy();
    expect(dispatched.body.requiresOpenConfirmation).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('logs safe SMTP diagnostics and keeps the API error generic when delivery fails', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    sendMail.mockRejectedValueOnce(Object.assign(
      new Error('SMTP authentication failed'),
      { code: 'EAUTH', command: 'AUTH', responseCode: 535 },
    ));

    try {
      const response = await withAuth(
        request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
        token,
      ).send({ confirm: true });

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe('EMAIL_SEND_FAILED');
      const storedDraft = await RestockDraft.collection.findOne({
        _id: new mongoose.Types.ObjectId(created.body.draft._id),
      });
      expect(storedDraft.status).toBe('drafted');
      expect(storedDraft.dispatchTokenHash).toBeUndefined();
      expect(storedDraft.dispatchTokenExpiresAt).toBeUndefined();
      expect(await RestockHistory.countDocuments({ userId, draftId: created.body.draft._id }))
        .toBe(0);
      expect(log).toHaveBeenCalledWith('Restock email delivery failed', {
        code: 'EAUTH',
        command: 'AUTH',
        responseCode: 535,
      });
      expect(createTransport).toHaveBeenCalledTimes(1);
      expect((await RestockDraft.findById(created.body.draft._id)).status).toBe('drafted');
    } finally {
      log.mockRestore();
    }
  });

  it('saves edited draft text and sends that text', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    const editedMessage = 'Please send 24 cartons before Friday.';
    const update = await withAuth(
      request(app).put(`/api/restock/drafts/${created.body.draft._id}`),
      token,
    ).send({ message: editedMessage });

    expect(update.status).toBe(200);
    expect(update.body.draft.message).toBe(editedMessage);
    expect(update.body.draft.status).toBe('drafted');

    const sent = await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });

    expect(sent.status).toBe(200);
    expect(sendMail.mock.calls[0][0].text.startsWith(editedMessage)).toBe(true);
  });

  it('rejects editing a draft after it has been sent', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'email');
    await withAuth(
      request(app).post(`/api/restock/drafts/${created.body.draft._id}/send`),
      token,
    ).send({ confirm: true });

    const update = await withAuth(
      request(app).put(`/api/restock/drafts/${created.body.draft._id}`),
      token,
    ).send({ message: 'A later edit' });

    expect(update.status).toBe(409);
    expect(update.body.error.code).toBe('DRAFT_ALREADY_SENT');
  });

  it('does not mark a WhatsApp draft sent until the owner confirms it was opened', async () => {
    const medicine = await createMedicine();
    const created = await draft(medicine, 'whatsapp');
    const sendUrl = `/api/restock/drafts/${created.body.draft._id}/send`;
    const transportCallsBefore = createTransport.mock.calls.length;

    const linkResponse = await withAuth(request(app).post(sendUrl), token)
      .send({ confirm: true });
    expect(linkResponse.status).toBe(200);
    expect(linkResponse.body.link).toContain('https://wa.me/919876543210?text=');
    expect(linkResponse.body.requiresOpenConfirmation).toBe(true);
    expect(linkResponse.body.draft.status).toBe('drafted');
    expect(linkResponse.body.draft.sentAt).toBeUndefined();

    const openedResponse = await withAuth(request(app).post(sendUrl), token)
      .send({ confirm: true, opened: true });
    expect(openedResponse.status).toBe(200);
    expect(openedResponse.body.draft.status).toBe('sent');
    expect(openedResponse.body.draft.sentAt).toBeTruthy();
    expect(openedResponse.body.requiresOpenConfirmation).toBe(false);
    expect(createTransport).toHaveBeenCalledTimes(transportCallsBefore);
  });
});
