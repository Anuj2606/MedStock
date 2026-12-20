import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Medicine } from '../src/models/Medicine.js';
import { addDaysToDateOnly, getTodayInIST } from '../src/utils/date.js';
import {
  createTestOwner,
  TEST_OWNER_EMAIL,
  TEST_OWNER_PASSWORD,
  withAuth,
} from './helpers/auth.js';

process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';

const { default: app } = await import('../src/app.js');
const { connectDatabase } = await import('../src/config/db.js');
const expiry = (days) => addDaysToDateOnly(getTodayInIST(), days);

describe('Authentication and dashboard', () => {
  let mongo;
  let token;
  let userId;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDatabase(mongo.getUri());
    await Medicine.init();
    const owner = await createTestOwner();
    userId = owner._id;
    const login = await request(app).post('/api/auth/login').send({
      email: TEST_OWNER_EMAIL,
      password: TEST_OWNER_PASSWORD,
    });
    token = login.body.token;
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

  it('returns a JWT for valid owner credentials', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: TEST_OWNER_EMAIL,
      password: TEST_OWNER_PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(typeof response.body.token).toBe('string');
    expect(response.body.token.length).toBeGreaterThan(0);
  });

  it('rejects invalid login credentials', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: TEST_OWNER_EMAIL,
      password: 'incorrect-password',
    });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rejects protected routes without a token', async () => {
    const response = await request(app).get('/api/medicines');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns dashboard counts and lists for expired, expiring, and low stock', async () => {
    await Medicine.create([
      {
        userId,
        name: 'Expired sample',
        batchNo: 'DASH-EXP',
        quantity: 20,
        expiryDate: expiry(-1),
        reorderLevel: 10,
      },
      {
        userId,
        name: 'Expiring later',
        batchNo: 'DASH-LATER',
        quantity: 20,
        expiryDate: expiry(15),
        reorderLevel: 10,
      },
      {
        userId,
        name: 'Expiring urgent',
        batchNo: 'DASH-URGENT',
        quantity: 2,
        expiryDate: expiry(3),
        reorderLevel: 5,
      },
      {
        userId,
        name: 'Expiring empty',
        batchNo: 'DASH-EMPTY',
        quantity: 0,
        expiryDate: expiry(8),
        reorderLevel: 10,
      },
      {
        userId,
        name: 'Low stock sample',
        batchNo: 'DASH-LOW',
        quantity: 2,
        expiryDate: expiry(60),
        reorderLevel: 5,
      },
      {
        userId,
        name: 'Healthy sample',
        batchNo: 'DASH-OK',
        quantity: 20,
        expiryDate: expiry(60),
        reorderLevel: 10,
      },
    ]);

    const response = await withAuth(request(app).get('/api/dashboard'), token);

    expect(response.status).toBe(200);
    expect(response.body.counts).toEqual({ expired: 1, expiring: 3, lowStock: 3 });
    expect(response.body.lists.expired.map(({ name }) => name)).toEqual(['Expired sample']);
    expect(response.body.lists.expiring.map(({ name }) => name)).toEqual([
      'Expiring urgent',
      'Expiring empty',
      'Expiring later',
    ]);
    expect(response.body.lists.expiring.map(({ daysLeft }) => daysLeft)).toEqual([3, 8, 15]);
    expect(response.body.lists.expiring.map(({ actionNeeded }) => actionNeeded)).toEqual([
      'Prioritize sale or return',
      'No stock remaining',
      'Plan stock rotation',
    ]);
    expect(response.body.lists.lowStock.map(({ name }) => name)).toEqual([
      'Expiring empty',
      'Expiring urgent',
      'Low stock sample',
    ]);
  });
});
