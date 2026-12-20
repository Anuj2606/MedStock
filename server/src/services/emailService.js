import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

function createServiceError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

let transporter;

function getTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !SMTP_FROM) {
    throw createServiceError(
      503,
      'SMTP_NOT_CONFIGURED',
      'Email delivery is not configured',
    );
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    });
  }

  return transporter;
}

export async function sendRestockEmail({ to, subject, text, html }) {
  const { SMTP_FROM } = env;
  const transporter = getTransporter();

  try {
    return await transporter.sendMail({ from: SMTP_FROM, to, subject, text, html });
  } catch (error) {
    console.error('Restock email delivery failed', {
      code: error.code,
      command: error.command,
      responseCode: error.responseCode,
    });
    throw createServiceError(502, 'EMAIL_SEND_FAILED', 'Email delivery failed');
  }
}

export async function sendPasswordResetEmail({ to, text }) {
  const { SMTP_FROM } = env;
  const emailTransporter = getTransporter();

  try {
    return await emailTransporter.sendMail({
      from: SMTP_FROM,
      to,
      subject: 'Reset your MedStock password',
      text,
    });
  } catch (error) {
    console.error('Password reset email delivery failed', {
      code: error.code,
      command: error.command,
      responseCode: error.responseCode,
    });
    throw createServiceError(502, 'EMAIL_SEND_FAILED', 'Email delivery failed');
  }
}
