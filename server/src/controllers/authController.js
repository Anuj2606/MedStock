import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { sendPasswordResetEmail } from '../services/emailService.js';

const PASSWORD_RESET_MESSAGE = 'A password reset link has been sent.';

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
    { role: user.role, sessionVersion: user.sessionVersion ?? 0 },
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
  const user = await User.findOne(emailMatches(email))
    .select('+passwordHash +sessionVersion');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw invalidCredentials();
  }

  response.status(200).json({ token: createToken(user) });
}

export async function postForgotPassword(request, response) {
  const { email } = request.validated.body;
  const user = await User.findOne(emailMatches(email));

  // Same response whether or not the account exists, so emails cannot be probed.
  if (!user) {
    response.status(200).json({ message: PASSWORD_RESET_MESSAGE });
    return;
  }

  const resetToken = randomBytes(32).toString('hex');
  const passwordResetTokenHash = createHash('sha256').update(resetToken).digest('hex');
  const passwordResetExpiresAt = new Date(Date.now() + 30 * 60 * 1000);

  await User.updateOne(
    { _id: user._id },
    { $set: { passwordResetTokenHash, passwordResetExpiresAt } },
  );

  const clientOrigin = env.CLIENT_ORIGIN.replace(/\/$/, '');
  const resetUrl = `${clientOrigin}/reset-password?token=${encodeURIComponent(resetToken)}`;
  try {
    await sendPasswordResetEmail({
      to: user.email,
      text: `Use this link to reset your MedStock password. The link expires in 30 minutes:\n\n${resetUrl}`,
    });
  } catch (error) {
    if (error.code === 'SMTP_NOT_CONFIGURED') {
      console.warn('Password reset email not sent because SMTP is not configured');
    } else {
      throw error;
    }
  }

  response.status(200).json({ message: PASSWORD_RESET_MESSAGE });
}

function invalidOrExpiredResetToken() {
  const error = new Error('Password reset link is invalid or has expired');
  error.statusCode = 400;
  error.code = 'INVALID_OR_EXPIRED_RESET_TOKEN';
  return error;
}

export async function postResetPassword(request, response) {
  const { token, newPassword } = request.validated.body;
  const passwordResetTokenHash = createHash('sha256').update(token).digest('hex');
  const user = await User.findOne({
    passwordResetTokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('_id');
  if (!user) throw invalidOrExpiredResetToken();

  const passwordHash = await bcrypt.hash(newPassword, 12);
  const updatedUser = await User.findOneAndUpdate(
    {
      _id: user._id,
      passwordResetTokenHash,
      passwordResetExpiresAt: { $gt: new Date() },
    },
    {
      $set: { passwordHash },
      $unset: {
        passwordResetTokenHash: 1,
        passwordResetExpiresAt: 1,
      },
      $inc: { sessionVersion: 1 },
    },
    { new: false },
  );

  if (!updatedUser) throw invalidOrExpiredResetToken();
  response.status(200).json({ message: 'Password has been reset successfully.' });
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
  const user = await User.findOne({ _id: request.user.id }).select('+passwordHash +sessionVersion');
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
  // Signs out every other session; this device gets a fresh token below.
  user.sessionVersion = (user.sessionVersion ?? 0) + 1;
  await user.save();
  response.status(200).json({
    message: 'Password updated successfully',
    token: createToken(user),
  });
}
