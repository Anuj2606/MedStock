import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Medicine } from '../src/models/Medicine.js';
import { User } from '../src/models/User.js';
import { addDaysToDateOnly, getTodayInIST } from '../src/utils/date.js';
import { getTestOwnerToken, withAuth } from './helpers/auth.js';

process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';

const { default: app } = await import('../src/app.js');
const { connectDatabase } = await import('../src/config/db.js');

const expiry = (days) => addDaysToDateOnly(getTodayInIST(), days);

describe('Medicine API', () => {
  let mongo;
  let token;
  let userId;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDatabase(mongo.getUri());
    await Medicine.init();
    token = await getTestOwnerToken(app);
    userId = (await User.findOne({ email: 'owner@example.test' }))._id;
  }, 30000);

  beforeEach(async () => {
    await Medicine.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) {
      await mongo.stop();
    }
  });

  it('rejects past expiry dates on create and update', async () => {
    const expired = await withAuth(request(app).post('/api/medicines'), token).send({
      name: 'Old medicine',
      batchNo: 'OLD-1',
      quantity: 5,
      expiryDate: expiry(-1),
    });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('PAST_EXPIRY_DATE');

    const created = await withAuth(request(app).post('/api/medicines'), token).send({
      name: 'Valid medicine',
      batchNo: 'VALID-1',
      quantity: 5,
      expiryDate: expiry(40),
    });
    const updated = await withAuth(
      request(app).put(`/api/medicines/${created.body.medicine._id}`),
      token,
    ).send({ expiryDate: expiry(-1) });

    expect(updated.status).toBe(400);
    expect(updated.body.error.code).toBe('PAST_EXPIRY_DATE');
  });

  it('rejects negative quantities', async () => {
    const response = await withAuth(request(app).post('/api/medicines'), token).send({
      name: 'Invalid quantity',
      batchNo: 'QTY-1',
      quantity: -1,
      expiryDate: expiry(40),
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects duplicate name and batch pairs', async () => {
    const payload = {
      name: 'Unique medicine',
      batchNo: 'DUP-1',
      quantity: 5,
      expiryDate: expiry(40),
    };
    await withAuth(request(app).post('/api/medicines'), token).send(payload);
    const duplicate = await withAuth(request(app).post('/api/medicines'), token).send(payload);

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE_BATCH');
  });

  it('filters expired, expiring, and low-stock medicines', async () => {
    await Medicine.create([
      { userId, name: 'Expired item', batchNo: 'EXP-1', quantity: 20, expiryDate: expiry(-1) },
      { userId, name: 'Expiring item', batchNo: 'NEAR-1', quantity: 20, expiryDate: expiry(20) },
      { userId, name: 'Low item', batchNo: 'LOW-1', quantity: 2, expiryDate: expiry(60), reorderLevel: 5 },
      { userId, name: 'Healthy item', batchNo: 'OK-1', quantity: 20, expiryDate: expiry(60), reorderLevel: 5 },
      { userId, name: 'Outside window', batchNo: 'FAR-1', quantity: 20, expiryDate: expiry(31) },
    ]);

    const expired = await withAuth(
      request(app).get('/api/medicines?filter=expired'),
      token,
    );
    const expiring = await withAuth(
      request(app).get('/api/medicines?filter=expiring'),
      token,
    );
    const low = await withAuth(request(app).get('/api/medicines?filter=low'), token);

    expect(expired.body.medicines.map(({ name }) => name)).toEqual(['Expired item']);
    expect(expiring.body.medicines.map(({ name }) => name)).toEqual(['Expiring item']);
    expect(low.body.medicines.map(({ name }) => name)).toEqual(['Low item']);
  });
});
