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

describe('Expiry loss report API', () => {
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
    if (mongo) await mongo.stop();
  });

  it("counts only this user's expired batches in the requested period and calculates loss", async () => {
    const today = getTodayInIST();
    const from = addDaysToDateOnly(today, -10);
    const to = addDaysToDateOnly(today, -1);
    await Medicine.create([
      {
        userId,
        name: 'Expired in range',
        batchNo: 'LOSS-IN',
        quantity: 4,
        price: 12.5,
        expiryDate: addDaysToDateOnly(today, -3),
      },
      {
        userId,
        name: 'Expired outside range',
        batchNo: 'LOSS-OLD',
        quantity: 9,
        price: 3,
        expiryDate: addDaysToDateOnly(today, -20),
      },
      {
        userId,
        name: 'Not expired',
        batchNo: 'LOSS-FUTURE',
        quantity: 6,
        price: 5,
        expiryDate: addDaysToDateOnly(today, 1),
      },
      {
        userId,
        name: 'No stock remaining',
        batchNo: 'LOSS-EMPTY',
        quantity: 0,
        price: 10,
        expiryDate: addDaysToDateOnly(today, -2),
      },
    ]);
    const otherUser = await User.create({
      name: 'Other User',
      email: `report-other-${Date.now()}@example.test`,
      passwordHash: 'not-used-for-authentication',
      role: 'owner',
    });
    await Medicine.create({
      userId: otherUser._id,
      name: 'Another user expired',
      batchNo: 'LOSS-FOREIGN',
      quantity: 100,
      price: 99,
      expiryDate: addDaysToDateOnly(today, -2),
    });

    const response = await withAuth(
      request(app).get(`/api/reports/expiry-loss?from=${from}&to=${to}`),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.body.rows).toEqual([
      {
        medicineName: 'Expired in range',
        batchNo: 'LOSS-IN',
        expiredQuantity: 4,
        price: 12.5,
        lossValue: 50,
      },
    ]);
    expect(response.body.totals).toEqual({ expiredQuantity: 4, lossValue: 50 });
    expect(response.body.priceMissing).toBe(false);
  });

  it('returns no loss total when expired batches have no price', async () => {
    const today = getTodayInIST();
    await Medicine.create({
      userId,
      name: 'Unpriced expired medicine',
      batchNo: 'LOSS-UNPRICED',
      quantity: 7,
      expiryDate: addDaysToDateOnly(today, -2),
    });

    const response = await withAuth(
      request(app).get('/api/reports/expiry-loss'),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.body.rows[0]).toMatchObject({
      medicineName: 'Unpriced expired medicine',
      expiredQuantity: 7,
      price: null,
      lossValue: null,
    });
    expect(response.body.totals).toEqual({ expiredQuantity: 7, lossValue: null });
    expect(response.body.priceMissing).toBe(true);
  });
});
