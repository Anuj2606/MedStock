import { z } from 'zod';

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const createRestockDraftSchema = z.object({
  medicineId: objectIdSchema,
  quantity: z.number().int().min(1),
  channel: z.enum(['email', 'whatsapp']),
}).strict();

export const updateRestockDraftSchema = z.object({
  message: z.string().trim().min(1),
}).strict();

export const sendRestockDraftSchema = z.object({
  confirm: z.literal(true),
  opened: z.boolean().optional(),
}).strict();

export const dispatchRestockDraftSchema = z.object({
  confirm: z.literal(true),
  opened: z.boolean().optional(),
}).strict();

export const confirmDispatchSchema = z.object({
  token: z.string().trim().min(1).max(512),
}).strict();

export const supplierOrderTokenSchema = z.object({
  token: z.string().trim().min(1).max(512),
}).strict();

export const supplierDispatchSchema = z.object({
  token: z.string().trim().min(1).max(512),
}).strict();

export const restockDraftIdSchema = z.object({
  id: objectIdSchema,
}).strict();
