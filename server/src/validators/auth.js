import { z } from 'zod';

const signupPasswordSchema = z.string()
  .min(6, 'Password must be at least 6 characters')
  .refine(
    (password) => Buffer.byteLength(password, 'utf8') <= 72,
    'Password must be 72 UTF-8 bytes or fewer',
  );

export const loginSchema = z.object({
  email: z.string().trim().email().transform((email) => email.toLowerCase()),
  password: z.string().min(1),
}).strict();

export const signupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().transform((email) => email.toLowerCase()),
  password: signupPasswordSchema,
}).strict();

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().transform((email) => email.toLowerCase()),
}).strict();

export const resetPasswordSchema = z.object({
  token: z.string().min(1).max(512),
  newPassword: signupPasswordSchema,
}).strict();

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().email().transform((email) => email.toLowerCase()).optional(),
}).strict().refine(
  (profile) => Object.keys(profile).length > 0,
  { message: 'At least one field must be provided' },
);

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string()
    .min(8, 'Password must be at least 8 characters')
    .refine(
      (password) => Buffer.byteLength(password, 'utf8') <= 72,
      'Password must be 72 UTF-8 bytes or fewer',
    ),
}).strict();
