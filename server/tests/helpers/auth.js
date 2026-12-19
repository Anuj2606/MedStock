import bcrypt from 'bcryptjs';
import request from 'supertest';
import { User } from '../../src/models/User.js';

export const TEST_OWNER_EMAIL = 'owner@example.test';
export const TEST_OWNER_PASSWORD = 'test-owner-password';

export async function createTestOwner() {
  await User.init();
  return User.create({
    name: 'Test Owner',
    email: TEST_OWNER_EMAIL,
    passwordHash: await bcrypt.hash(TEST_OWNER_PASSWORD, 4),
    role: 'owner',
  });
}

export async function getTestOwnerToken(app) {
  await createTestOwner();
  const response = await request(app).post('/api/auth/login').send({
    email: TEST_OWNER_EMAIL,
    password: TEST_OWNER_PASSWORD,
  });
  if (response.status !== 200 || typeof response.body.token !== 'string') {
    throw new Error('Unable to authenticate test owner');
  }
  return response.body.token;
}

export function withAuth(requestBuilder, token) {
  return requestBuilder.set('Authorization', `Bearer ${token}`);
}
