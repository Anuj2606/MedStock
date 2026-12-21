import { z } from 'zod';

export const expiryLossQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
}).strict().refine(
  ({ from, to }) => !from || !to || from <= to,
  { message: 'The from date must be on or before the to date' },
);
