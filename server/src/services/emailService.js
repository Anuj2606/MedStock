import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

function createServiceError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

export async function sendRestockEmail({ to, subject, text }) {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !SMTP_FROM) {
    throw createServiceError(
      503,
      'SMTP_NOT_CONFIGURED',
      'Email delivery is not configured',
    );
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });

  try {
    return await transporter.sendMail({ from: SMTP_FROM, to, subject, text });
  } catch {
    throw createServiceError(502, 'EMAIL_SEND_FAILED', 'Email delivery failed');
  }
}
