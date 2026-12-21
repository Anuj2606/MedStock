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

  it('rejects a malformed supplier email but allows an empty one', async () => {
    const base = { name: 'Email check', quantity: 5, expiryDate: expiry(40) };
    const bad = await withAuth(request(app).post('/api/medicines'), token)
      .send({ ...base, batchNo: 'EM-1', supplierEmail: 'not-an-email' });
    const empty = await withAuth(request(app).post('/api/medicines'), token)
      .send({ ...base, batchNo: 'EM-2', supplierEmail: '' });
    const valid = await withAuth(request(app).post('/api/medicines'), token)
      .send({ ...base, batchNo: 'EM-3', supplierEmail: 'orders@example.test' });

    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    expect(empty.status).toBe(201);
    expect(valid.status).toBe(201);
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

  it('rejects negative medicine prices', async () => {
    const response = await withAuth(request(app).post('/api/medicines'), token).send({
      name: 'Invalid price',
      batchNo: 'PRICE-1',
      quantity: 5,
      price: -0.01,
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

  it('keeps one spelling per medicine name, ignoring case and extra spaces', async () => {
    const first = await withAuth(request(app).post('/api/medicines'), token).send({
      name: 'Casing Test 500 mg', batchNo: 'CASE-1', quantity: 5, expiryDate: expiry(40),
    });
    const second = await withAuth(request(app).post('/api/medicines'), token).send({
      name: '  casing   TEST 500 MG ', batchNo: 'CASE-2', quantity: 7, expiryDate: expiry(50),
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.medicine.name).toBe('Casing Test 500 mg');

    const renamed = await withAuth(request(app).put(`/api/medicines/${second.body.medicine._id}`), token)
      .send({ name: 'CASING TEST 500 mg' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.medicine.name).toBe('Casing Test 500 mg');
  });

  it("suggests distinct owned names using each name's most recent batch", async () => {
    const olderBatch = await Medicine.create({
      userId,
      name: 'Amoxicillin 500 mg',
      batchNo: 'AMO-OLD',
      quantity: 5,
      expiryDate: expiry(40),
      reorderLevel: 4,
      supplierName: 'Old supplier',
      supplierPhone: '111',
      supplierEmail: 'old@example.test',
    });
    await Medicine.collection.updateOne(
      { _id: olderBatch._id },
      { $set: { createdAt: new Date('2020-01-01T00:00:00.000Z') } },
    );
    await Medicine.create({
      userId,
      name: 'Amoxicillin 500 mg',
      batchNo: 'AMO-NEW',
      quantity: 8,
      expiryDate: expiry(60),
      reorderLevel: 7,
      supplierName: 'Current supplier',
      supplierPhone: '222',
      supplierEmail: 'current@example.test',
    });
    const otherUser = await User.create({
      name: 'Other User',
      email: `other-${Date.now()}@example.test`,
      passwordHash: 'not-used-for-authentication',
      role: 'owner',
    });
    await Medicine.create({
      userId: otherUser._id,
      name: 'Amoxicillin 250 mg',
      batchNo: 'FOREIGN-AMO',
      quantity: 12,
      expiryDate: expiry(50),
      supplierName: 'Other supplier',
    });

    const response = await withAuth(
      request(app).get('/api/medicines/suggest?q=amox'),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.body.suggestions).toEqual([
      {
        name: 'Amoxicillin 500 mg',
        supplierName: 'Current supplier',
        supplierPhone: '222',
        supplierEmail: 'current@example.test',
        reorderLevel: 7,
      },
    ]);
  });

  it('requires at least two characters for medicine suggestions', async () => {
    const response = await withAuth(
      request(app).get('/api/medicines/suggest?q=a'),
      token,
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('limits suggestions to eight distinct matching names', async () => {
    await Medicine.create(Array.from({ length: 9 }, (_, index) => ({
      userId,
      name: `Generic amoxicillin ${index}`,
      batchNo: `AMOX-${index}`,
      quantity: 5,
      expiryDate: expiry(40),
    })));

    const response = await withAuth(
      request(app).get('/api/medicines/suggest?q=amox'),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.body.suggestions).toHaveLength(8);
    expect(new Set(response.body.suggestions.map(({ name }) => name)).size).toBe(8);
  });

  it("suggests the next batch number without using another user's batches", async () => {
    await Medicine.create([
      {
        userId,
        name: 'Amoxicillin 500 mg',
        batchNo: 'AMO-2026-B01',
        quantity: 5,
        expiryDate: expiry(40),
      },
      {
        userId,
        name: 'Amoxicillin 500 mg',
        batchNo: 'AMO-2026-B03',
        quantity: 5,
        expiryDate: expiry(40),
      },
    ]);
    const otherUser = await User.create({
      name: 'Other User',
      email: `batch-other-${Date.now()}@example.test`,
      passwordHash: 'not-used-for-authentication',
      role: 'owner',
    });
    await Medicine.create({
      userId: otherUser._id,
      name: 'Amoxicillin 500 mg',
      batchNo: 'AMO-2026-B02',
      quantity: 5,
      expiryDate: expiry(40),
    });

    const response = await withAuth(
      request(app).get(
        '/api/medicines/next-batch?name=Amoxicillin%20500%20mg&year=2026',
      ),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.body.batchNo).toBe('AMO-2026-B02');
    expect(await Medicine.exists({ userId, batchNo: response.body.batchNo })).toBeNull();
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
