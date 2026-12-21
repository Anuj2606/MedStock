import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Medicine } from '../src/models/Medicine.js';
import { Sale } from '../src/models/Sale.js';
import { User } from '../src/models/User.js';
import { addDaysToDateOnly, getTodayInIST } from '../src/utils/date.js';
import { getTestOwnerToken, withAuth } from './helpers/auth.js';

process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';

const { default: app } = await import('../src/app.js');
const { connectDatabase } = await import('../src/config/db.js');

const expiry = (days) => addDaysToDateOnly(getTodayInIST(), days);

describe('Sales API', () => {
  let mongo;
  let token;
  let userId;

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDatabase(mongo.getUri());
    await Promise.all([Medicine.init(), Sale.init()]);
    token = await getTestOwnerToken(app);
    userId = (await User.findOne({ email: 'owner@example.test' }))._id;
  }, 60000);

  beforeEach(async () => {
    await Promise.all([Medicine.deleteMany({}), Sale.deleteMany({})]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) {
      await mongo.stop();
    }
  });

  it('sells by medicine name regardless of upper or lower case', async () => {
    await Medicine.create({
      userId, name: 'Case Drug 10 mg', batchNo: 'CD-1', quantity: 10, expiryDate: expiry(40),
    });
    const response = await withAuth(request(app).post('/api/sales'), token)
      .send({ name: 'case DRUG 10 MG', quantity: 4, soldBy: 'Owner' });

    expect(response.status).toBe(201);
    expect((await Medicine.findOne({ batchNo: 'CD-1' })).quantity).toBe(6);
  });

  it('rejects an overly long seller name or medicine name', async () => {
    await Medicine.create({
      userId, name: 'Long Name Drug', batchNo: 'LN-1', quantity: 10, expiryDate: expiry(40),
    });
    const longSeller = await withAuth(request(app).post('/api/sales'), token)
      .send({ name: 'Long Name Drug', quantity: 1, soldBy: 'x'.repeat(101) });
    const longName = await withAuth(request(app).post('/api/sales'), token)
      .send({ name: 'y'.repeat(201), quantity: 1, soldBy: 'Owner' });

    expect(longSeller.status).toBe(400);
    expect(longName.status).toBe(400);
    expect((await Medicine.findOne({ batchNo: 'LN-1' })).quantity).toBe(10);
  });

  it('records a sale and decrements stock', async () => {
    const medicine = await Medicine.create({
      userId,
      name: 'Paracetamol',
      batchNo: 'PARA-1',
      quantity: 8,
      expiryDate: expiry(40),
    });

    const response = await withAuth(request(app).post('/api/sales'), token)
      .send({ medicineId: medicine.id, quantity: 3 });

    expect(response.status).toBe(201);
    expect(response.body.sale.quantity).toBe(3);
    expect(response.body.sale.status).toBe('sold');
    expect(response.body.sale.medicineName).toBe('Paracetamol');
    expect(response.body.sale.batchDetails).toEqual([{ batchNo: 'PARA-1', quantity: 3 }]);
    expect((await Medicine.findById(medicine.id)).quantity).toBe(5);
  });

  it('returns recent sales with seller, item and batch details', async () => {
    const medicine = await Medicine.create({
      userId,
      name: 'History medicine',
      batchNo: 'HISTORY-1',
      quantity: 8,
      expiryDate: expiry(40),
    });
    await withAuth(request(app).post('/api/sales'), token)
      .send({ medicineId: medicine.id, quantity: 2, soldBy: 'Asha' });

    const response = await withAuth(request(app).get('/api/sales'), token);

    expect(response.status).toBe(200);
    expect(response.body.sales).toHaveLength(1);
    expect(response.body.sales[0]).toMatchObject({
      medicineName: 'History medicine',
      batchDetails: [{ batchNo: 'HISTORY-1', quantity: 2 }],
      soldBy: 'Asha',
      status: 'sold',
      quantity: 2,
    });
    expect(response.body.sales[0].soldAt).toBeTruthy();
  });

  it('exports scoped sales as escaped CSV with no supplier contact data', async () => {
    const medicine = await Medicine.create({
      userId,
      name: 'Medicine, "special"',
      batchNo: 'CSV-1',
      quantity: 8,
      expiryDate: expiry(40),
      supplierName: 'Private supplier',
      supplierPhone: '555-1234',
      supplierEmail: 'private@example.test',
    });
    await withAuth(request(app).post('/api/sales'), token)
      .send({ medicineId: medicine.id, quantity: 2, soldBy: 'Asha, "Lead"' });

    const otherUser = await User.create({
      name: 'Other User',
      email: `csv-other-${Date.now()}@example.test`,
      passwordHash: 'not-used-for-authentication',
      role: 'owner',
    });
    const foreignMedicine = await Medicine.create({
      userId: otherUser._id,
      name: 'Private sale medicine',
      batchNo: 'FOREIGN-CSV',
      quantity: 5,
      expiryDate: expiry(40),
    });
    await Sale.create({
      userId: otherUser._id,
      medicineName: foreignMedicine.name,
      medicineId: foreignMedicine._id,
      batchDetails: [{ batchNo: foreignMedicine.batchNo, quantity: 1 }],
      quantity: 1,
      soldBy: 'Other owner',
      allocations: [{ medicineId: foreignMedicine._id, quantity: 1 }],
    });

    const today = getTodayInIST();
    const response = await withAuth(
      request(app).get(`/api/sales/export.csv?from=${today}&to=${today}`),
      token,
    );

    const lines = response.text.trimEnd().split('\r\n');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('attachment; filename="sales.csv"');
    expect(lines[0]).toBe(
      'saleId,soldAt (IST),medicineName,batchNumbers,quantity,status,soldBy',
    );
    expect(lines).toHaveLength(2);
    expect(response.text).toContain('"Medicine, ""special"""');
    expect(response.text).toContain('"Asha, ""Lead"""');
    expect(response.text).not.toContain('private@example.test');
    expect(response.text).not.toContain('555-1234');
    expect(response.text).not.toContain('Private sale medicine');
  });

  it('rejects invalid CSV export dates', async () => {
    const response = await withAuth(
      request(app).get('/api/sales/export.csv?from=2026-02-30'),
      token,
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('fills item and batch details for sales created before history snapshots existed', async () => {
    const medicine = await Medicine.create({
      userId,
      name: 'Legacy history medicine',
      batchNo: 'LEGACY-1',
      quantity: 8,
      expiryDate: expiry(40),
    });
    await Sale.create({
      userId,
      medicineId: medicine._id,
      quantity: 2,
      soldBy: 'Owner',
      allocations: [{ medicineId: medicine._id, quantity: 2 }],
    });

    const response = await withAuth(request(app).get('/api/sales'), token);

    expect(response.status).toBe(200);
    expect(response.body.sales[0]).toMatchObject({
      medicineName: 'Legacy history medicine',
      batchDetails: [{ batchNo: 'LEGACY-1', quantity: 2 }],
    });
  });

  it('rejects a sale when non-expired stock is insufficient without changing stock', async () => {
    const medicine = await Medicine.create({
      userId,
      name: 'Short stock',
      batchNo: 'SHORT-1',
      quantity: 2,
      expiryDate: expiry(40),
    });

    const response = await withAuth(request(app).post('/api/sales'), token)
      .send({ name: 'Short stock', quantity: 3 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await Medicine.findById(medicine.id)).quantity).toBe(2);
    expect(await Sale.countDocuments()).toBe(0);
  });

  it('rejects a sale selected by an expired batch id', async () => {
    const medicine = await Medicine.create({
      userId,
      name: 'Expired stock',
      batchNo: 'EXPIRED-1',
      quantity: 8,
      expiryDate: expiry(-1),
    });

    const response = await withAuth(request(app).post('/api/sales'), token)
      .send({ medicineId: medicine.id, quantity: 1 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('EXPIRED_BATCH');
    expect((await Medicine.findById(medicine.id)).quantity).toBe(8);
  });

  it('allocates sales by FEFO across batches', async () => {
    const [laterBatch, earlierBatch] = await Medicine.create([
      {
        userId,
        name: 'FEFO medicine',
        batchNo: 'LATER',
        quantity: 10,
        expiryDate: expiry(20),
      },
      {
        userId,
        name: 'FEFO medicine',
        batchNo: 'EARLIER',
        quantity: 4,
        expiryDate: expiry(10),
      },
    ]);

    const response = await withAuth(request(app).post('/api/sales'), token)
      .send({ name: 'FEFO medicine', quantity: 7 });

    expect(response.status).toBe(201);
    expect(response.body.sale.allocations).toEqual([
      { medicineId: earlierBatch.id, quantity: 4 },
      { medicineId: laterBatch.id, quantity: 3 },
    ]);
    expect((await Medicine.findById(earlierBatch.id)).quantity).toBe(0);
    expect((await Medicine.findById(laterBatch.id)).quantity).toBe(7);
  });

  it('restores allocated stock when a sale is returned', async () => {
    const medicine = await Medicine.create({
      userId,
      name: 'Return medicine',
      batchNo: 'RETURN-1',
      quantity: 8,
      expiryDate: expiry(40),
    });
    const created = await withAuth(request(app).post('/api/sales'), token)
      .send({ name: 'Return medicine', quantity: 3 });

    const returned = await withAuth(
      request(app).post(`/api/sales/${created.body.sale._id}/return`),
      token,
    );

    expect(returned.status).toBe(200);
    expect(returned.body.sale.status).toBe('returned');
    expect((await Medicine.findById(medicine.id)).quantity).toBe(8);
  });

  it('rejects returning a sale more than once', async () => {
    const medicine = await Medicine.create({
      userId,
      name: 'Double return',
      batchNo: 'RETURN-2',
      quantity: 8,
      expiryDate: expiry(40),
    });
    const created = await withAuth(request(app).post('/api/sales'), token)
      .send({ medicineId: medicine.id, quantity: 3 });
    const saleId = created.body.sale._id;

    await withAuth(request(app).post(`/api/sales/${saleId}/return`), token);
    const duplicateReturn = await withAuth(request(app).post(`/api/sales/${saleId}/return`), token);

    expect(duplicateReturn.status).toBe(409);
    expect(duplicateReturn.body.error.code).toBe('SALE_ALREADY_RETURNED');
    expect((await Medicine.findById(medicine.id)).quantity).toBe(8);
  });
});
