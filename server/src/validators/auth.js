import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email().transform((email) => email.toLowerCase()),
  password: z.string().min(1),
}).strict();

export const signupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().transform((email) => email.toLowerCase()),
  password: z.string()
    .min(6, 'Password must be at least 6 characters')
    .refine(
      (password) => Buffer.byteLength(password, 'utf8') <= 72,
      'Password must be 72 UTF-8 bytes or fewer',
    ),
}).strict();
