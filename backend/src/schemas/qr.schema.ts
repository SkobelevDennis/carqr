import { z } from 'zod';

/**
 * Slug из URL: короткий код QR-кода (qr_codes.slug VARCHAR(16)).
 * Ограничиваем латиницей и цифрами — ровно то, что генерирует seed.
 */
export const slugSchema = z
  .string()
  .regex(/^[A-Za-z0-9]{1,16}$/, '1–16 символов (латиница и цифры)');

/**
 * Текстовые поля multipart-запроса POST /api/qr/:slug/message.
 * captcha_token обязателен (T6.1) и проверяется через Yandex SmartCaptcha.
 */
export const messageFieldsSchema = z.object({
  text: z
    .string({ error: 'text обязателен' })
    .trim()
    .min(1, 'text обязателен')
    .max(500, 'text не должен превышать 500 символов'),
  captcha_token: z
    .string({ error: 'captcha_token обязателен' })
    .trim()
    .min(1, 'captcha_token обязателен')
    .max(4096, 'captcha_token не должен превышать 4096 символов'),
  fingerprint: z.string().max(128).optional(),
});

export type MessageFields = z.infer<typeof messageFieldsSchema>;
