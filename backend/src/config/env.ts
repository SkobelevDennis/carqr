import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

// Локальная разработка: backend/.env имеет приоритет над корневым .env.
// В Docker переменные приходят из окружения контейнера и не перезаписываются.
loadDotenv({
  path: [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), '../.env')],
  quiet: true,
});

const DEV_JWT_SECRET = 'dev-only-insecure-jwt-secret-change-me';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1).default('postgres://postgres:postgres@localhost:5432/carqr'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  // Не BASE_URL: это имя перехватывает Vite/Vitest (значение «/»), ломая валидацию URL.
  APP_BASE_URL: z.string().url().default('http://localhost:3000'),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET должен быть не короче 16 символов')
    .default(DEV_JWT_SECRET),
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^[1-9]\d*[smhd]$/, 'JWT_EXPIRES_IN должен иметь вид, например, 7d или 12h')
    .default('7d'),
  // Мессенджеры (этап 4). Токены/секреты могут быть пустыми в dev,
  // но соответствующие адаптер/вебхук требуют их в момент вызова.
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  TELEGRAM_BOT_USERNAME: z.string().min(1).default('YourCarNotifyBot'),
  TELEGRAM_WEBHOOK_SECRET: z.string().default(''),
  TELEGRAM_API_BASE: z.string().url().default('https://api.telegram.org'),
  VK_GROUP_TOKEN: z.string().default(''),
  VK_BOT_USERNAME: z.string().min(1).default('your_vk_community'),
  VK_WEBHOOK_SECRET: z.string().default(''),
  VK_CONFIRMATION_CODE: z.string().default(''),
  VK_API_BASE: z.string().url().default('https://api.vk.com/method'),
  MAX_BOT_TOKEN: z.string().default(''),
  MAX_BOT_USERNAME: z.string().min(1).default('your_max_bot'),
  MAX_WEBHOOK_SECRET: z.string().default(''),
  MAX_API_BASE: z.string().url().default('https://botapi.max.ru'),
  // Yandex SmartCaptcha (этап 6). Пустой ключ в dev допустим:
  // POST /message вернёт 503 CAPTCHA_NOT_CONFIGURED.
  SMARTCAPTCHA_SERVER_KEY: z.string().default(''),
  SMARTCAPTCHA_API_BASE: z.string().url().default('https://smartcaptcha.yandexcloud.net'),
  // Платежи (этап 5). Пустые ключи допустимы в dev: эндпоинт оплаты
  // вернёт 503 PAYMENT_NOT_CONFIGURED, вебхук — 403 INVALID_WEBHOOK_SECRET.
  PAYMENT_PROVIDER: z.enum(['yookassa']).default('yookassa'),
  PAYMENT_SHOP_ID: z.string().default(''),
  PAYMENT_SECRET_KEY: z.string().default(''),
  PAYMENT_WEBHOOK_SECRET: z.string().default(''),
  PAYMENT_API_BASE: z.string().url().default('https://api.yookassa.ru'),
  PAYMENT_RETURN_URL: z.string().url().default('http://localhost:5173/billing/success'),
  SUBSCRIPTION_PRICE_RUB: z.coerce.number().positive().default(990),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
  // Логгер ещё не сконфигурирован — используем stderr напрямую.
  console.error(`[config] Некорректная конфигурация окружения: ${details}`);
  process.exit(1);
}

// В production запрещаем dev-секрет и короткие значения: HS256-подпись можно подделать.
if (
  parsed.data.NODE_ENV === 'production' &&
  (parsed.data.JWT_SECRET === DEV_JWT_SECRET || parsed.data.JWT_SECRET.length < 32)
) {
  console.error(
    '[config] Некорректная конфигурация окружения: в production JWT_SECRET должен быть не короче 32 символов и отличаться от dev-значения',
  );
  process.exit(1);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
