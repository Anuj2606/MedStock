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

function signupClosed() {
  const error = new Error('Signup is closed after the first owner account is created. Please log in.');
  error.statusCode = 409;
  error.code = 'SIGNUP_CLOSED';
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

export async function postSignup(request, response) {
  const { name, email, password } = request.validated.body;
  if (await User.exists({ email })) {
    throw duplicateEmail();
  }
  if (await User.exists({})) {
    throw signupClosed();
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
      if (await User.exists({ email })) throw duplicateEmail();
      throw signupClosed();
    }
    throw error;
  }

  response.status(201).json({
    token: createToken(user),
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
  });
}

export async function postLogin(request, response) {
  const { email, password } = request.validated.body;
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw invalidCredentials();
  }

  response.status(200).json({ token: createToken(user) });
}
