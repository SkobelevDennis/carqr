import { defineConfig } from 'vitest/config';

function withDatabaseName(rawUrl: string, databaseName: string): string {
  const url = new URL(rawUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function withRedisDb(rawUrl: string, db: number): string {
  const url = new URL(rawUrl);
  url.pathname = `/${db}`;
  return url.toString();
}

const rawDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgres://postgres:postgres@localhost:5432/carqr';
const rawRedisUrl = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6379';

// Интеграционные тесты работают с отдельной БД carqr_test (создаётся в globalSetup)
// и отдельным номером Redis DB, чтобы не затрагивать dev-данные.
const databaseUrl = process.env.TEST_DATABASE_URL
  ? rawDatabaseUrl
  : withDatabaseName(rawDatabaseUrl, 'carqr_test');
const redisUrl = process.env.TEST_REDIS_URL ? rawRedisUrl : withRedisDb(rawRedisUrl, 15);

const mockPort = process.env.INTEGRATION_MOCK_PORT ?? '3901';
const mockBase = `http://127.0.0.1:${mockPort}`;

process.env.DATABASE_URL = databaseUrl;
process.env.REDIS_URL = redisUrl;
process.env.INTEGRATION_MOCK_PORT = mockPort;

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/__tests__/integration/**/*.test.ts'],
    globalSetup: ['src/__tests__/integration/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      APP_BASE_URL: 'http://localhost:3000',
      JWT_SECRET: 'integration-jwt-secret-0123456789abcdef',
      JWT_EXPIRES_IN: '1h',
      TELEGRAM_BOT_TOKEN: 'integration-telegram-token',
      TELEGRAM_BOT_USERNAME: 'integration_bot',
      TELEGRAM_WEBHOOK_SECRET: 'integration-telegram-secret',
      TELEGRAM_API_BASE: `${mockBase}/telegram`,
      VK_GROUP_TOKEN: 'integration-vk-token',
      VK_BOT_USERNAME: 'integration_vk',
      VK_WEBHOOK_SECRET: 'integration-vk-secret',
      VK_CONFIRMATION_CODE: 'integration-vk-confirmation',
      VK_API_BASE: `${mockBase}/vk/method`,
      MAX_BOT_TOKEN: 'integration-max-token',
      MAX_BOT_USERNAME: 'integration_max_bot',
      MAX_WEBHOOK_SECRET: 'integration-max-secret',
      MAX_API_BASE: `${mockBase}/max`,
      SMARTCAPTCHA_SERVER_KEY: 'integration-smartcaptcha-key',
      SMARTCAPTCHA_API_BASE: `${mockBase}/captcha`,
      PAYMENT_PROVIDER: 'yookassa',
      PAYMENT_SHOP_ID: 'integration-shop',
      PAYMENT_SECRET_KEY: 'integration-payment-secret',
      PAYMENT_WEBHOOK_SECRET: 'integration-payment-webhook-secret',
      PAYMENT_API_BASE: `${mockBase}/payments`,
      PAYMENT_RETURN_URL: 'http://localhost:5173/billing/success',
      SUBSCRIPTION_PRICE_RUB: '990',
      INTEGRATION_MOCK_PORT: mockPort,
    },
  },
});
