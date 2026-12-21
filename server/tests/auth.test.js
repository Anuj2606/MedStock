import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Medicine } from '../src/models/Medicine.js';
import { User } from '../src/models/User.js';

process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';

const { default: app } = await import('../src/app.js');
const { connectDatabase } = await import('../src/config/db.js');

const ownerEmail = 'owner@example.test';
const ownerPassword = 'valid-owner-password';

describe('Auth API', () => {
  let mongo;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await connectDatabase(mongo.getUri());
    await Promise.all([Medicine.init(), User.init()]);
  }, 30000);

  beforeEach(async () => {
    await User.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  async function createOwner(email = ownerEmail, password = ownerPassword) {
    return User.create({
      name: 'Test Owner',
      email,
      passwordHash: await bcrypt.hash(password, 4),
      role: 'owner',
    });
  }

  it('allows multiple signups, hashes passwords, and returns no hash', async () => {
    const response = await request(app).post('/api/auth/signup').send({
      name: '  New Owner  ',
      email: ' New.Owner@Example.Test ',
      password: 'abc123',
    });
    const user = await User.findOne({ email: 'new.owner@example.test' }).select('+passwordHash');

    expect(response.status).toBe(201);
    expect(response.body.user).toEqual({
      id: user.id,
      name: 'New Owner',
      email: 'new.owner@example.test',
      role: 'owner',
    });
    expect(response.body.user.passwordHash).toBeUndefined();
    expect(await bcrypt.compare('abc123', user.passwordHash)).toBe(true);
    expect(jwt.decode(response.body.token).exp).toBeGreaterThan(jwt.decode(response.body.token).iat);

    const secondSignup = await request(app).post('/api/auth/signup').send({
      name: 'Another Owner',
      email: 'another@example.test',
      password: 'another-strong-password',
    });
    expect(secondSignup.status).toBe(201);
    expect(secondSignup.body.user.email).toBe('another@example.test');
  });

  it('rejects a duplicate email regardless of letter casing', async () => {
    await createOwner();

    const response = await request(app).post('/api/auth/signup').send({
      name: 'Duplicate Owner',
      email: ownerEmail.toUpperCase(),
      password: 'another-strong-password',
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('rejects weak passwords', async () => {
    const response = await request(app).post('/api/auth/signup').send({
      name: 'Weak Password Owner',
      email: 'weak@example.test',
      password: 'short',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(await User.exists({ email: 'weak@example.test' })).toBeNull();
  });

  it('logs in with a case-insensitive email and returns an expiring JWT', async () => {
    await createOwner();

    const response = await request(app).post('/api/auth/login').send({
      email: ownerEmail.toUpperCase(),
      password: ownerPassword,
    });
    const claims = jwt.decode(response.body.token);

    expect(response.status).toBe(200);
    expect(claims.exp).toBeGreaterThan(claims.iat);
    expect(response.body.passwordHash).toBeUndefined();
  });

  it('uses the same generic login error for a wrong email or password', async () => {
    await createOwner();

    const wrongPassword = await request(app).post('/api/auth/login').send({
      email: ownerEmail,
      password: 'wrong-password',
    });
    const wrongEmail = await request(app).post('/api/auth/login').send({
      email: 'missing@example.test',
      password: 'wrong-password',
    });

    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe('Invalid email or password');
    expect(wrongEmail.body.error.message).toBe(wrongPassword.body.error.message);
  });

  it('continues to reject protected routes without a token', async () => {
    const response = await request(app).get('/api/medicines');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('updates the authenticated profile and rejects an email already in use', async () => {
    const owner = await createOwner();
    const secondOwner = await User.create({
      name: 'Second Owner',
      email: 'second@example.test',
      passwordHash: await bcrypt.hash(ownerPassword, 4),
      role: 'owner',
    });
    const login = await request(app).post('/api/auth/login').send({
      email: ownerEmail,
      password: ownerPassword,
    });

    const profile = await request(app).get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    const duplicateEmail = await request(app).patch('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ email: secondOwner.email });
    const updated = await request(app).patch('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ name: 'Updated Owner', email: 'updated@example.test' });

    expect(duplicateEmail.status).toBe(409);
    expect(duplicateEmail.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
    expect(profile.status).toBe(200);
    expect(profile.body.user.passwordHash).toBeUndefined();
    expect(profile.body.user.email).toBe(ownerEmail);
    expect(updated.status).toBe(200);
    expect(updated.body.user).toMatchObject({
      id: owner.id,
      name: 'Updated Owner',
      email: 'updated@example.test',
    });
    expect(updated.body.user.passwordHash).toBeUndefined();
  });

  it('changes the password, signs out older sessions, and returns a fresh token', async () => {
    await createOwner();
    const login = await request(app).post('/api/auth/login').send({
      email: ownerEmail,
      password: ownerPassword,
    });
    const oldToken = login.body.token;
    const changed = await request(app).patch('/api/auth/password')
      .set('Authorization', `Bearer ${oldToken}`)
      .send({ currentPassword: ownerPassword, newPassword: 'brand-new-password' });

    expect(changed.status).toBe(200);
    expect(typeof changed.body.token).toBe('string');
    const withOld = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldToken}`);
    const withNew = await request(app).get('/api/auth/me')
      .set('Authorization', `Bearer ${changed.body.token}`);
    expect(withOld.status).toBe(401);
    expect(withNew.status).toBe(200);
  });

  it('rejects password changes with the wrong current password', async () => {
    await createOwner();
    const login = await request(app).post('/api/auth/login').send({
      email: ownerEmail,
      password: ownerPassword,
    });
    const response = await request(app).patch('/api/auth/password')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({
        currentPassword: 'wrong-password',
        newPassword: 'new-valid-password',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    expect(response.body.passwordHash).toBeUndefined();
  });
});
