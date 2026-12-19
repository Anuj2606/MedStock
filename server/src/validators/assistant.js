import { z } from 'zod';

const chatMessageSchema = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('user'),
    content: z.string().trim().min(1).max(2000),
  }).strict(),
  z.object({
    role: z.literal('assistant'),
    content: z.string().min(1).max(4000),
  }).strict(),
]);

export const assistantChatSchema = z.object({
  messages: z.array(chatMessageSchema)
    .min(1)
    .max(12)
    .refine((messages) => messages.at(-1)?.role === 'user', 'Last message must be from the user'),
}).strict();
