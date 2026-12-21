import { z } from 'zod';

const saleIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid sale id');

export const createSaleSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  medicineId: saleIdSchema.optional(),
  quantity: z.number().int().min(1),
  soldBy: z.string().trim().min(1).max(100).optional(),
}).strict().refine(
  (sale) => Boolean(sale.name) !== Boolean(sale.medicineId),
  { message: 'Provide either a medicine name or medicine id' },
);

export const saleIdParamsSchema = z.object({
  id: saleIdSchema,
}).strict();

export const salesExportQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
}).strict().refine(
  ({ from, to }) => !from || !to || from <= to,
  { message: 'The from date must be on or before the to date' },
);
