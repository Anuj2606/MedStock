import { z } from 'zod';

const dateOnlySchema = z.iso.date().transform((value) => new Date(`${value}T00:00:00.000Z`));

const medicineFields = {
  name: z.string().trim().min(1),
  batchNo: z.string().trim().min(1),
  quantity: z.number().int().min(0),
  price: z.number().min(0).optional(),
  expiryDate: dateOnlySchema,
  reorderLevel: z.number().int().min(0).optional(),
  supplierName: z.string().trim().optional(),
  supplierPhone: z.string().trim().optional(),
  supplierEmail: z.string().trim().refine(
    (value) => value === '' || z.email().safeParse(value).success,
    'Enter a valid email address',
  ).optional(),
};

export const createMedicineSchema = z.object({
  ...medicineFields,
  reorderLevel: medicineFields.reorderLevel,
}).strict();

export const updateMedicineSchema = z.object(medicineFields).partial().strict().refine(
  (medicine) => Object.keys(medicine).length > 0,
  { message: 'At least one field must be provided' },
);

export const medicineFilterSchema = z.object({
  filter: z.enum(['expired', 'expiring', 'low']).optional(),
}).strict();

export const medicineSuggestionQuerySchema = z.object({
  q: z.string().trim().min(2),
}).strict();

export const nextMedicineBatchQuerySchema = z.object({
  name: z.string().trim().min(1),
  year: z.string().regex(/^\d{4}$/, 'Year must contain four digits'),
}).strict();

export const medicineIdSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid medicine id'),
}).strict();
