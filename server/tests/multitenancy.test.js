import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { AssistantConversation } from '../src/models/AssistantConversation.js';
import { Medicine } from '../src/models/Medicine.js';
import { RestockDraft } from '../src/models/RestockDraft.js';
import { Sale } from '../src/models/Sale.js';
import { User } from '../src/models/User.js';
import { addDaysToDateOnly, getTodayInIST } from '../src/utils/date.js';
import { withAuth } from './helpers/auth.js';

process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';

const { default: app } = await import('../src/app.js');
const { connectDatabase } = await import('../src/config/db.js');
const expiry = (days) => addDaysToDateOnly(getTodayInIST(), days);

describe('Multi-user data isolation', () => {
  let mongo;
  let userA;
  let userB;
  let tokenA;
  let tokenB;

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDatabase(mongo.getUri());
    const passwordHash = await bcrypt.hash('test-password-123', 4);
    [userA, userB] = await User.create([
      { name: 'User A', email: 'user-a@example.test', passwordHash, role: 'owner' },
      { name: 'User B', email: 'user-b@example.test', passwordHash, role: 'owner' },
    ]);

    const loginA = await request(app).post('/api/auth/login').send({
      email: userA.email,
      password: 'test-password-123',
    });
    const loginB = await request(app).post('/api/auth/login').send({
      email: userB.email,
      password: 'test-password-123',
    });
    tokenA = loginA.body.token;
    tokenB = loginB.body.token;
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  it('isolates inventory, FEFO, sales, returns, restocks, and dashboard data', async () => {
    const [aFirstBatch, aLaterBatch, bSameBatch, bForeignMedicine, bExpiredMedicine] =
      await Medicine.create([
        {
          userId: userA._id,
          name: 'Shared medicine',
          batchNo: 'SAME-BATCH',
          quantity: 3,
          reorderLevel: 0,
          expiryDate: expiry(10),
        },
        {
          userId: userA._id,
          name: 'Shared medicine',
          batchNo: 'A-LATER',
          quantity: 4,
          reorderLevel: 0,
          expiryDate: expiry(20),
        },
        {
          userId: userB._id,
          name: 'Shared medicine',
          batchNo: 'SAME-BATCH',
          quantity: 100,
          reorderLevel: 0,
          expiryDate: expiry(1),
        },
        {
          userId: userB._id,
          name: 'B private medicine',
          batchNo: 'B-PRIVATE',
          quantity: 5,
          reorderLevel: 0,
          expiryDate: expiry(40),
          supplierPhone: '+1 555 555 5555',
        },
        {
          userId: userB._id,
          name: 'B expired medicine',
          batchNo: 'B-EXPIRED',
          quantity: 0,
          reorderLevel: 1,
          expiryDate: expiry(-1),
        },
      ]);

    const listA = await withAuth(request(app).get('/api/medicines'), tokenA);
    expect(listA.status).toBe(200);
    expect(listA.body.medicines).toHaveLength(2);
    expect(listA.body.medicines.map(({ name }) => name)).toEqual([
      'Shared medicine',
      'Shared medicine',
    ]);

    const updateForeign = await withAuth(
      request(app).put(`/api/medicines/${bForeignMedicine.id}`),
      tokenA,
    ).send({ quantity: 2 });
    const deleteForeign = await withAuth(
      request(app).delete(`/api/medicines/${bForeignMedicine.id}`),
      tokenA,
    );
    const sellForeign = await withAuth(request(app).post('/api/sales'), tokenA)
      .send({ medicineId: bForeignMedicine.id, quantity: 1 });
    const draftForeign = await withAuth(request(app).post('/api/restock/drafts'), tokenA)
      .send({ medicineId: bForeignMedicine.id, quantity: 2, channel: 'whatsapp' });

    for (const response of [updateForeign, deleteForeign, sellForeign, draftForeign]) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    }

    const saleA = await withAuth(request(app).post('/api/sales'), tokenA)
      .send({ name: 'Shared medicine', quantity: 4 });
    expect(saleA.status).toBe(201);
    expect(saleA.body.sale.allocations).toEqual([
      { medicineId: aFirstBatch.id, quantity: 3 },
      { medicineId: aLaterBatch.id, quantity: 1 },
    ]);
    expect((await Medicine.findOne({ _id: bSameBatch._id, userId: userB._id })).quantity).toBe(100);

    const saleB = await withAuth(request(app).post('/api/sales'), tokenB)
      .send({ medicineId: bForeignMedicine.id, quantity: 1 });
    const returnForeign = await withAuth(
      request(app).post(`/api/sales/${saleB.body.sale._id}/return`),
      tokenA,
    );
    expect(saleB.status).toBe(201);
    expect(returnForeign.status).toBe(404);
    expect(returnForeign.body.error.code).toBe('NOT_FOUND');
    const salesA = await withAuth(request(app).get('/api/sales'), tokenA);
    expect(salesA.body.sales).toHaveLength(1);
    expect(salesA.body.sales[0]._id).toBe(saleA.body.sale._id);

    const draftB = await withAuth(request(app).post('/api/restock/drafts'), tokenB)
      .send({ medicineId: bForeignMedicine.id, quantity: 2, channel: 'whatsapp' });
    const readForeignDraft = await withAuth(
      request(app).get(`/api/restock/drafts/${draftB.body.draft._id}`),
      tokenA,
    );
    const editForeignDraft = await withAuth(
      request(app).put(`/api/restock/drafts/${draftB.body.draft._id}`),
      tokenA,
    ).send({ message: 'Unauthorized edit' });
    const sendForeignDraft = await withAuth(
      request(app).post(`/api/restock/drafts/${draftB.body.draft._id}/send`),
      tokenA,
    ).send({ confirm: true, opened: true });

    for (const response of [readForeignDraft, editForeignDraft, sendForeignDraft]) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    }

    const conversationB = await AssistantConversation.create({
      userId: userB._id,
      title: 'Private conversation',
    });
    const conversationsA = await withAuth(
      request(app).get('/api/assistant/conversations'),
      tokenA,
    );
    const conversationDetail = await withAuth(
      request(app).get(`/api/assistant/conversations/${conversationB.id}`),
      tokenA,
    );
    expect(conversationsA.body.conversations).toHaveLength(0);
    expect(conversationDetail.status).toBe(404);
    expect(conversationDetail.body.error.code).toBe('NOT_FOUND');

    const dashboardA = await withAuth(request(app).get('/api/dashboard'), tokenA);
    expect(dashboardA.status).toBe(200);
    expect(dashboardA.body.counts).toEqual({ expired: 0, expiring: 2, lowStock: 1 });
    expect(dashboardA.body.lists.expired).toHaveLength(0);
    expect(dashboardA.body.lists.lowStock.map(({ _id }) => _id)).toEqual([aFirstBatch.id]);

    const sharedBatchB = await withAuth(request(app).post('/api/medicines'), tokenB).send({
      name: 'Another shared batch',
      batchNo: 'SAME-BATCH',
      quantity: 1,
      expiryDate: expiry(40),
    });
    expect(sharedBatchB.status).toBe(201);
    expect(sharedBatchB.body.medicine.userId).toBe(userB.id);
    expect(await Sale.countDocuments({ userId: userA._id })).toBe(1);
    expect(await RestockDraft.countDocuments({ userId: userA._id })).toBe(0);
    expect((await Medicine.findOne({ _id: bExpiredMedicine._id, userId: userB._id })).quantity).toBe(0);
  });
});
