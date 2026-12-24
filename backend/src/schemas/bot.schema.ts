import { z } from 'zod';

/** Платформы, для которых доступна привязка чата через deep link (этап 4). */
export const linkPlatformSchema = z.enum(['TELEGRAM', 'VK', 'MAX']);

export const linkTokenSchema = z
  .object({
    platform: linkPlatformSchema,
  })
  .strict();

export type LinkTokenBody = z.infer<typeof linkTokenSchema>;
