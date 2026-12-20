import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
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
    await Promise.all([Medicine.init(), RestockDraft.init()]);
    token = await getTestOwnerToken(app);
    userId = (await User.findOne({ email: 'owner@example.test' }))._id;
  }, 30000);

  beforeEach(async () => {
    await Promise.all([Medicine.deleteMany({}), RestockDraft.deleteMany({})]);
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
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'orders@example.test',
      subject: 'Restock request: Paracetamol 500 mg',
    }));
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
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ text: editedMessage }));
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
