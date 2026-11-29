import { z } from 'zod';

export const requestResponseSchema = z.object({
  response: z.string().trim().max(1000, 'file_access_message_too_long'),
});

export type RequestResponseValues = z.infer<typeof requestResponseSchema>;
