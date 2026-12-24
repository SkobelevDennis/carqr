import { z } from 'zod';

export const emailSchema = z
  .string({ error: 'email обязателен' })
  .trim()
  .toLowerCase()
  .max(255, 'email не должен превышать 255 символов')
  .email('Некорректный email');

export const phoneSchema = z
  .string({ error: 'Телефон должен быть строкой' })
  .trim()
  .regex(/^\+?[0-9]{10,15}$/, 'Телефон: 10–15 цифр, допускается ведущий +');

export const passwordSchema = z
  .string({ error: 'password обязателен' })
  .min(8, 'Пароль должен быть не короче 8 символов')
  .max(72, 'Пароль не должен превышать 72 символа');

export const registerSchema = z
  .object({
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
    password: passwordSchema,
  })
  .strict()
  .refine((data) => data.email !== undefined || data.phone !== undefined, {
    message: 'Укажите email или телефон',
    path: ['email'],
  });

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z
  .object({
    identifier: z
      .string({ error: 'identifier обязателен' })
      .trim()
      .min(1, 'Укажите email или телефон')
      .max(255, 'identifier слишком длинный'),
    password: z.string({ error: 'password обязателен' }).min(1, 'Укажите пароль'),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;
