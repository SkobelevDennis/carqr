import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { pool } from '../../db/pool.js';
import { redis } from '../../db/redis.js';
import {
  JPEG_BYTES,
  closeIntegrationResources,
  resetIntegrationState,
  startMockProviders,
  type MockProviders,
} from './mock-providers.js';

const app = createApp();
let mock: MockProviders;
let token: string;
let ownerId: string;
const SLUG = 'secqr0001';

beforeAll(async () => {
  mock = await startMockProviders();
  await resetIntegrationState();

  const register = await request(app)
    .post('/api/auth/register')
    .send({ email: 'security-owner@example.com', password: 'security-password-123' });
  expect(register.status).toBe(201);
  token = register.body.token as string;
  ownerId = register.body.user.id as string;

  await pool.query(
    `INSERT INTO qr_codes (slug, status, user_id, photo_enabled, activated_at, batch_id)
     VALUES ($1, 'ACTIVE', $2, TRUE, NOW(), 'security')`,
    [SLUG, ownerId],
  );
  await pool.query(
    `INSERT INTO messenger_bindings (user_id, platform, chat_id, username)
     VALUES ($1, 'TELEGRAM', '777001', 'security_owner')`,
    [ownerId],
  );
});

beforeEach(async () => {
  mock.requests.length = 0;
  await redis.flushdb();
});

afterAll(async () => {
  await mock.close();
  await resetIntegrationState();
  await closeIntegrationResources();
});

function postPhoto(ip: string, buffer: Buffer, contentType: string, field = 'photo') {
  return request(app)
    .post(`/api/qr/${SLUG}/message`)
    .set('X-Forwarded-For', ip)
    .field('text', 'Проверка файла')
    .field('captcha_token', 'valid-captcha')
    .attach(field, buffer, { filename: 'photo', contentType });
}

describe('T9.4: проверка безопасности', () => {
  it('SQL-инъекции в slug, логине, пагинации не выполняются (параметризация запросов)', async () => {
    const slugInjection = await request(app).get(`/api/qr/${encodeURIComponent("' OR 1=1 --")}`);
    expect(slugInjection.status).toBe(400);
    expect(slugInjection.body.error).toBe('INVALID_SLUG');

    const quoteSlug = await request(app).get('/api/qr/abc%27');
    expect(quoteSlug.status).toBe(400);
    expect(quoteSlug.body.error).toBe('INVALID_SLUG');

    for (const identifier of ["' OR '1'='1", "security-owner@example.com' --"]) {
      const login = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password: 'anything' });
      expect(login.status).toBe(401);
      expect(login.body.error).toBe('INVALID_CREDENTIALS');
    }

    const paginationInjection = await request(app)
      .get(`/api/me/qr/${SLUG}/messages?limit=10&offset=0%27%20OR%20%271%27=%271`)
      .set('Authorization', `Bearer ${token}`);
    expect(paginationInjection.status).toBe(400);
    expect(paginationInjection.body.error).toBe('VALIDATION_ERROR');

    const table = await pool.query<{ reg: string | null }>(
      "SELECT to_regclass('public.qr_codes')::text AS reg",
    );
    expect(table.rows[0]?.reg).toBe('qr_codes');
  });

  it('XSS в тексте сообщения доставляется как обычный текст без HTML-интерпретации', async () => {
    const payload = `<script>alert('xss')</script><img src=x onerror="alert(1)">`;
    const res = await request(app)
      .post(`/api/qr/${SLUG}/message`)
      .set('X-Forwarded-For', '203.0.113.40')
      .field('text', payload)
      .field('captcha_token', 'valid-captcha')
      .field('fingerprint', 'fp-xss');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');

    const send = mock.requests.find((req) => req.path.endsWith('/sendMessage'));
    expect(send).toBeTruthy();
    const body = JSON.parse(send!.bodyText) as Record<string, unknown>;
    expect(body.text).toBe(payload);
    expect(body).not.toHaveProperty('parse_mode');
  });

  it('размеры и содержимое файлов проверяются до доставки', async () => {
    const tooLarge = await postPhoto(
      '203.0.113.41',
      Buffer.alloc(5 * 1024 * 1024 + 1),
      'image/jpeg',
    );
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error).toBe('FILE_TOO_LARGE');

    const fakeMime = await postPhoto(
      '203.0.113.42',
      Buffer.from('<html><script>alert(1)</script></html>'),
      'image/png',
    );
    expect(fakeMime.status).toBe(400);
    expect(fakeMime.body.error).toBe('UNSUPPORTED_FILE_TYPE');

    const wrongField = await postPhoto('203.0.113.43', JPEG_BYTES, 'image/jpeg', 'file');
    expect(wrongField.status).toBe(400);
    expect(wrongField.body.error).toBe('UNEXPECTED_FILE');

    expect(mock.requests.some((req) => req.path.endsWith('/sendPhoto'))).toBe(false);
  });

  it('вебхуки отклоняют отсутствующий и неверный секрет (timing-safe)', async () => {
    const telegramMissing = await request(app)
      .post('/api/webhooks/telegram')
      .send({ message: { text: '/start lnk_x', chat: { id: 1 } } });
    expect(telegramMissing.status).toBe(403);
    expect(telegramMissing.body.error).toBe('INVALID_WEBHOOK_SECRET');

    const telegramWrong = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'integration-telegram-secret-wrong')
      .send({ message: { text: '/start lnk_x', chat: { id: 1 } } });
    expect(telegramWrong.status).toBe(403);

    const vkWrong = await request(app)
      .post('/api/webhooks/vk')
      .send({ type: 'confirmation', secret: 'wrong-secret' });
    expect(vkWrong.status).toBe(403);
    expect(vkWrong.body.error).toBe('INVALID_WEBHOOK_SECRET');

    const maxWrong = await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', 'wrong-secret')
      .send({ update_type: 'bot_started' });
    expect(maxWrong.status).toBe(403);

    const paymentWrong = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', 'wrong-secret')
      .send({ event: 'payment.succeeded', object: { id: 'unknown' } });
    expect(paymentWrong.status).toBe(403);
    expect(paymentWrong.body.error).toBe('INVALID_WEBHOOK_SECRET');

    const bindings = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM bot_link_tokens',
    );
    expect(bindings.rows[0]?.count).toBe('0');
  });
});
