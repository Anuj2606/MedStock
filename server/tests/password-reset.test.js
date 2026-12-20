import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { User } from '../src/models/User.js';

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
const { env } = await import('../src/config/env.js');

const ownerEmail = 'reset-owner@example.test';
const currentPassword = 'current-test-password';
const resetMessage = 'A password reset link has been sent.';

function expectNoSensitiveFields(response) {
  const body = JSON.stringify(response.body);
  expect(body).not.toContain('passwordHash');
  expect(body).not.toContain('passwordResetTokenHash');
  expect(body).not.toContain('passwordResetExpiresAt');
}

describe('Password reset API', () => {
  let mongo;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDatabase(mongo.getUri());
    await User.init();
  }, 30000);

  beforeEach(async () => {
    await User.deleteMany({});
    sendMail.mockReset();
    sendMail.mockResolvedValue({ messageId: 'mock-message-id' });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  async function createOwner() {
    return User.create({
      name: 'Reset Owner',
      email: ownerEmail,
      passwordHash: await bcrypt.hash(currentPassword, 4),
      role: 'owner',
    });
  }

  async function requestReset(email = ownerEmail) {
    return request(app).post('/api/auth/forgot-password').send({ email });
  }

  async function extractEmailToken() {
    const email = sendMail.mock.calls[0][0];
    const link = email.text.match(/https?:\/\/\S+/)[0];
    return new URL(link).searchParams.get('token');
  }

  it('sends a reset link for an existing email and asks unknown emails to sign up', async () => {
    await createOwner();

    const existing = await requestReset(`  ${ownerEmail.toUpperCase()}  `);
    const unknown = await requestReset('unknown@example.test');

    expect(existing.status).toBe(200);
    expect(unknown.status).toBe(404);
    expect(existing.body).toEqual({ message: resetMessage });
    expect(unknown.body.error).toEqual({
      code: 'ACCOUNT_NOT_FOUND',
      message: 'Account not found. Please sign up first.',
      details: null,
    });
    expectNoSensitiveFields(existing);
    expectNoSensitiveFields(unknown);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('returns the generic response when SMTP is not configured', async () => {
    await createOwner();
    const originalSmtpConfig = {
      SMTP_HOST: env.SMTP_HOST,
      SMTP_PORT: env.SMTP_PORT,
      SMTP_USER: env.SMTP_USER,
      SMTP_PASSWORD: env.SMTP_PASSWORD,
      SMTP_FROM: env.SMTP_FROM,
    };
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      env.SMTP_HOST = undefined;
      env.SMTP_PORT = undefined;
      env.SMTP_USER = undefined;
      env.SMTP_PASSWORD = undefined;
      env.SMTP_FROM = undefined;

      const response = await requestReset();

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ message: resetMessage });
      expectNoSensitiveFields(response);
      expect(warning).toHaveBeenCalledWith(
        'Password reset email not sent because SMTP is not configured',
      );
      expect(sendMail).not.toHaveBeenCalled();
    } finally {
      Object.assign(env, originalSmtpConfig);
      warning.mockRestore();
    }
  });

  it('does not report success when the reset email fails to send', async () => {
    await createOwner();
    sendMail.mockRejectedValueOnce(new Error('SMTP delivery failed'));
    const deliveryLog = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const response = await requestReset();

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe('EMAIL_SEND_FAILED');
      expect(response.body.error.message).toBe('Internal server error');
      expectNoSensitiveFields(response);
    } finally {
      deliveryLog.mockRestore();
    }
  });

  it('stores only a SHA-256 token hash and includes the raw token only in the email link', async () => {
    const owner = await createOwner();
    const response = await requestReset();
    const token = await extractEmailToken();
    const stored = await User.collection.findOne({ _id: owner._id });
    const expectedHash = createHash('sha256').update(token).digest('hex');
    const email = sendMail.mock.calls[0][0];

    expect(response.status).toBe(200);
    expect(stored.passwordResetTokenHash === expectedHash).toBe(true);
    expect(stored.passwordResetTokenHash === token).toBe(false);
    expect(stored.passwordResetExpiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(stored.passwordResetExpiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60 * 1000);
    expect(Object.values(stored).some((value) => value === token)).toBe(false);
    expect(email.to).toBe(ownerEmail);
    const resetLink = email.text.match(/https?:\/\/\S+/)[0];
    const parsedResetLink = new URL(resetLink);
    expect(resetLink.startsWith(env.CLIENT_ORIGIN)).toBe(true);
    expect(parsedResetLink.pathname).toBe('/reset-password');
    expect(parsedResetLink.searchParams.has('token')).toBe(true);
    expect(parsedResetLink.searchParams.get('token') === token).toBe(true);
    expectNoSensitiveFields(response);
  });

  it('resets the password once and allows login with the new password', async () => {
    await createOwner();
    await requestReset();
    const token = await extractEmailToken();
    const oldLogin = await request(app).post('/api/auth/login').send({
      email: ownerEmail,
      password: currentPassword,
    });
    const reset = await request(app).post('/api/auth/reset-password').send({
      token,
      newPassword: 'new-valid-password',
    });
    const secondUse = await request(app).post('/api/auth/reset-password').send({
      token,
      newPassword: 'another-new-password',
    });
    const login = await request(app).post('/api/auth/login').send({
      email: ownerEmail,
      password: 'new-valid-password',
    });
    const revokedSession = await request(app).get('/api/auth/me')
      .set('Authorization', `Bearer ${oldLogin.body.token}`);
    const stored = await User.collection.findOne({ email: ownerEmail });

    expect(oldLogin.status).toBe(200);
    expect(reset.status).toBe(200);
    expect(reset.body.message).toBe('Password has been reset successfully.');
    expectNoSensitiveFields(reset);
    expect(secondUse.status).toBe(400);
    expect(secondUse.body.error.code).toBe('INVALID_OR_EXPIRED_RESET_TOKEN');
    expectNoSensitiveFields(secondUse);
    expect(login.status).toBe(200);
    expect(revokedSession.status).toBe(401);
    expect(revokedSession.body.error.code).toBe('UNAUTHORIZED');
    expectNoSensitiveFields(login);
    expectNoSensitiveFields(revokedSession);
    expect(stored.passwordResetTokenHash).toBeUndefined();
    expect(stored.passwordResetExpiresAt).toBeUndefined();
  });

  it('omits password and reset fields from auth responses', async () => {
    const signup = await request(app).post('/api/auth/signup').send({
      name: 'New Reset Owner',
      email: ownerEmail,
      password: currentPassword,
    });
    const login = await request(app).post('/api/auth/login').send({
      email: ownerEmail,
      password: currentPassword,
    });
    const profile = await request(app).get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    const profileUpdate = await request(app).patch('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ name: 'Updated Reset Owner' });
    const passwordUpdate = await request(app).patch('/api/auth/password')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({
        currentPassword,
        newPassword: 'new-auth-password',
      });
    const wrongPassword = await request(app).patch('/api/auth/password')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({
        currentPassword: 'incorrect-password',
        newPassword: 'another-new-password',
      });

    for (const response of [signup, login, profile, profileUpdate, passwordUpdate, wrongPassword]) {
      expectNoSensitiveFields(response);
    }
  });

  it('rejects expired and random reset tokens with the same error', async () => {
    const owner = await createOwner();
    const expiredToken = randomBytes(32).toString('hex');
    const expiredTokenHash = createHash('sha256').update(expiredToken).digest('hex');
    await User.updateOne(
      { _id: owner._id },
      {
        $set: {
          passwordResetTokenHash: expiredTokenHash,
          passwordResetExpiresAt: new Date(Date.now() - 1000),
        },
      },
    );

    const hashPassword = jest.spyOn(bcrypt, 'hash');
    try {
      const expired = await request(app).post('/api/auth/reset-password').send({
        token: expiredToken,
        newPassword: 'new-valid-password',
      });
      const random = await request(app).post('/api/auth/reset-password').send({
        token: randomBytes(32).toString('hex'),
        newPassword: 'new-valid-password',
      });

      for (const response of [expired, random]) {
        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe('INVALID_OR_EXPIRED_RESET_TOKEN');
        expectNoSensitiveFields(response);
      }
      expect(hashPassword).not.toHaveBeenCalled();
    } finally {
      hashPassword.mockRestore();
    }
  });
});
