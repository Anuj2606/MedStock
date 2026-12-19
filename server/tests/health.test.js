import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';

const { default: app } = await import('../src/app.js');
const { connectDatabase } = await import('../src/config/db.js');

describe('GET /api/health', () => {
  let mongo;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDatabase(mongo.getUri());
  }, 30000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) {
      await mongo.stop();
    }
  });

  it('returns 200 after the database connects', async () => {
    const response = await request(app).get('/api/health');

    expect(mongoose.connection.readyState).toBe(1);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('returns the standard error shape for unknown routes', async () => {
    const response = await request(app).get('/api/unknown');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
        details: null,
      },
    });
  });
});
