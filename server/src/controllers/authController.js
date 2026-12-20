import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';

function duplicateEmail() {
  const error = new Error('An account with this email already exists');
  error.statusCode = 409;
  error.code = 'EMAIL_ALREADY_EXISTS';
  return error;
}

function invalidCredentials() {
  const error = new Error('Invalid email or password');
  error.statusCode = 401;
  error.code = 'INVALID_CREDENTIALS';
  return error;
}

function createToken(user) {
  return jwt.sign(
    { role: user.role },
    env.JWT_SECRET,
    { subject: user.id, expiresIn: '12h' },
  );
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function emailMatches(email) {
  return { email: { $regex: `^${escapeRegex(email)}$`, $options: 'i' } };
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

function userNotFound() {
  const error = new Error('User not found');
  error.statusCode = 404;
  error.code = 'NOT_FOUND';
  return error;
}

export async function postSignup(request, response) {
  const { name, email, password } = request.validated.body;
  if (await User.exists(emailMatches(email))) {
    throw duplicateEmail();
  }

  let user;
  try {
    user = await User.create({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'owner',
    });
  } catch (error) {
    if (error.code === 11000) {
      if (await User.exists(emailMatches(email))) throw duplicateEmail();
    }
    throw error;
  }

  response.status(201).json({
    token: createToken(user),
    user: publicUser(user),
  });
}

export async function postLogin(request, response) {
  const { email, password } = request.validated.body;
  const user = await User.findOne(emailMatches(email)).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw invalidCredentials();
  }

  response.status(200).json({ token: createToken(user) });
}

export async function patchProfile(request, response) {
  const updates = request.validated.body;
  if (updates.email && await User.exists({
    ...emailMatches(updates.email),
    _id: { $ne: request.user.id },
  })) {
    throw duplicateEmail();
  }

  const user = await User.findOne({ _id: request.user.id });
  if (!user) {
    throw userNotFound();
  }

  Object.assign(user, updates);
  try {
    await user.save();
  } catch (error) {
    if (error.code === 11000 && updates.email) throw duplicateEmail();
    throw error;
  }

  response.status(200).json({ user: publicUser(user) });
}

export async function getProfile(request, response) {
  const user = await User.findOne({ _id: request.user.id });
  if (!user) throw userNotFound();
  response.status(200).json({ user: publicUser(user) });
}

export async function patchPassword(request, response) {
  const { currentPassword, newPassword } = request.validated.body;
  const user = await User.findOne({ _id: request.user.id }).select('+passwordHash');
  if (!user) {
    throw userNotFound();
  }
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    const error = new Error('Current password is incorrect');
    error.statusCode = 400;
    error.code = 'INVALID_CURRENT_PASSWORD';
    throw error;
  }

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();
  response.status(200).json({ message: 'Password updated successfully' });
}
