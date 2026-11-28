import { z } from 'zod';

/**
 * The note that goes with a file request. It is optional.
 *
 * The limit mirrors `@MaxLength(1000)` on the API's
 * `CreateFileAccessRequestDto`.
 */
export const requestFileSchema = z.object({
  message: z.string().trim().max(1000, 'file_access_message_too_long'),
});

export type RequestFileValues = z.infer<typeof requestFileSchema>;
