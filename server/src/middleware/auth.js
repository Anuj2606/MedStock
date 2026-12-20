import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User } from '../models/User.js';

function unauthorized() {
  const error = new Error('Authentication required');
  error.statusCode = 401;
  error.code = 'UNAUTHORIZED';
  return error;
}

export async function authenticate(request, response, next) {
  const authorization = request.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return next(unauthorized());
  }

  try {
    const payload = jwt.verify(authorization.slice(7), env.JWT_SECRET);
    if (
      typeof payload !== 'object'
      || payload === null
      || payload.role !== 'owner'
      || typeof payload.sub !== 'string'
      || !mongoose.isValidObjectId(payload.sub)
    ) {
      return next(unauthorized());
    }

    const user = await User.findOne({ _id: payload.sub })
      .select('+sessionVersion')
      .lean();
    const tokenVersion = Number.isInteger(payload.sessionVersion)
      ? payload.sessionVersion
      : 0;
    if (!user || (user.sessionVersion ?? 0) !== tokenVersion) {
      return next(unauthorized());
    }

    request.user = { id: payload.sub, role: payload.role };
    return next();
  } catch (error) {
    if (
      error instanceof jwt.JsonWebTokenError
      || error instanceof jwt.NotBeforeError
    ) {
      return next(unauthorized());
    }
    return next(error);
  }
}
