import { z } from 'zod';

export const listMessagesQuerySchema = z.object({
  limit: z.coerce
    .number({ error: 'limit должен быть числом' })
    .int('limit должен быть целым числом')
    .min(1, 'limit должен быть не меньше 1')
    .max(100, 'limit не должен превышать 100')
    .default(20),
  offset: z.coerce
    .number({ error: 'offset должен быть числом' })
    .int('offset должен быть целым числом')
    .min(0, 'offset не может быть отрицательным')
    .default(0),
});

export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;

export const patchQrSchema = z
  .object({
    status: z.enum(['ACTIVE', 'BLOCKED']).optional(),
    photo_enabled: z.boolean().optional(),
  })
  .strict()
  .refine((data) => data.status !== undefined || data.photo_enabled !== undefined, {
    message: 'Укажите хотя бы одно поле: status или photo_enabled',
  });

export type PatchQrInput = z.infer<typeof patchQrSchema>;

/** UUID записи messages_log для действий владельца в ЛК (T8.5). */
export const messageIdSchema = z
  .string({ error: 'id сообщения обязателен' })
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Некорректный id сообщения',
  );
