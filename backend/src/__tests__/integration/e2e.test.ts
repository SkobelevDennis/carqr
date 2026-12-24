import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { pool } from '../../db/pool.js';
import {
  closeIntegrationResources,
  resetIntegrationState,
  startMockProviders,
  type MockProviders,
} from './mock-providers.js';

const app = createApp();
let mock: MockProviders;
let token: string;
let userId: string;
const SLUG = 'e2eqr0001';
const QR_ID = { value: '' };
const CHAT_ID = '900001';

beforeAll(async () => {
  mock = await startMockProviders();
  await resetIntegrationState();

  const register = await request(app)
    .post('/api/auth/register')
    .send({ email: 'e2e-owner@example.com', password: 'e2e-strong-password' });
  expect(register.status).toBe(201);
  token = register.body.token as string;
  userId = register.body.user.id as string;

  const qr = await pool.query<{ id: string }>(
    `INSERT INTO qr_codes (slug, status, batch_id)
     VALUES ($1, 'NEW', 'e2e_batch') RETURNING id`,
    [SLUG],
  );
  QR_ID.value = qr.rows[0]!.id;
});

afterAll(async () => {
  await mock.close();
  await resetIntegrationState();
  await closeIntegrationResources();
});

describe('T9.3 E2E: сканирование → сообщение → Telegram → блокировка отправителя', () => {
  it('проходит полный сценарий владельца и отправителя через реальные БД, Redis и HTTP-адаптеры', async () => {
    // 1. Сканирование новой таблички.
    const scanNew = await request(app).get(`/api/qr/${SLUG}`);
    expect(scanNew.status).toBe(200);
    expect(scanNew.body).toEqual({ status: 'NEW' });

    // 2. Активация владельцем.
    const activate = await request(app)
      .post(`/api/qr/${SLUG}/activate`)
      .set('Authorization', `Bearer ${token}`);
    expect(activate.status).toBe(200);
    expect(activate.body).toMatchObject({ slug: SLUG, status: 'ACTIVE', photo_enabled: true });

    const scanActive = await request(app).get(`/api/qr/${SLUG}`);
    expect(scanActive.status).toBe(200);
    expect(scanActive.body).toMatchObject({ status: 'ACTIVE', slug: SLUG });
    expect(scanActive.body.can_attach_photo).toBe(false);

    // 3. Привязка Telegram-чата через deep link и вебхук.
    const link = await request(app)
      .post('/api/bots/link-token')
      .set('Authorization', `Bearer ${token}`)
      .send({ platform: 'TELEGRAM' });
    expect(link.status).toBe(200);
    const deepLink = link.body.deep_link as string;
    const match = /[?&]start=(lnk_[A-Za-z0-9]+)/.exec(deepLink);
    expect(deepLink.startsWith('https://t.me/')).toBe(true);
    expect(match?.[1]).toBeTruthy();

    const start = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'integration-telegram-secret')
      .send({
        update_id: 1,
        message: {
          text: `/start ${match![1]!}`,
          chat: { id: Number(CHAT_ID), username: 'e2e_owner' },
        },
      });
    expect(start.status).toBe(200);
    expect(start.body).toEqual({ ok: true });

    const binding = await pool.query<{ chat_id: string; platform: string }>(
      'SELECT chat_id, platform FROM messenger_bindings WHERE user_id = $1',
      [userId],
    );
    expect(binding.rows).toEqual([{ chat_id: CHAT_ID, platform: 'TELEGRAM' }]);

    // 4. Отправка сообщения со сканированием → приход в Telegram.
    mock.requests.length = 0;
    const message = await request(app)
      .post(`/api/qr/${SLUG}/message`)
      .set('X-Forwarded-For', '203.0.113.10')
      .field('text', 'E2E: машина мешает выезду')
      .field('captcha_token', 'valid-captcha')
      .field('fingerprint', 'fp-e2e-sender');

    expect(message.status).toBe(200);
    expect(message.body).toEqual({ success: true, delivered_to: 'TELEGRAM' });

    const telegramSend = mock.requests.find((req) => req.path.endsWith('/sendMessage'));
    expect(telegramSend).toBeTruthy();
    const telegramPayload = JSON.parse(telegramSend!.bodyText) as {
      chat_id: string;
      text: string;
      reply_markup: { inline_keyboard: Array<Array<{ callback_data: string }>> };
    };
    expect(telegramPayload.chat_id).toBe(CHAT_ID);
    expect(telegramPayload.text).toBe('E2E: машина мешает выезду');

    const callbackData = telegramPayload.reply_markup.inline_keyboard[0]?.[0]?.callback_data;
    expect(callbackData).toMatch(/^block_sender:[0-9a-f-]{36}$/);
    const messageLogId = callbackData!.slice('block_sender:'.length);

    const logRow = await pool.query<{
      id: string;
      qr_code_id: string;
      host: string;
      has_photo: boolean;
      is_blocked_sender: boolean;
    }>(
      `SELECT id, qr_code_id, host(sender_ip) AS host, has_photo, is_blocked_sender
       FROM messages_log WHERE id = $1`,
      [messageLogId],
    );
    expect(logRow.rows[0]).toEqual({
      id: messageLogId,
      qr_code_id: QR_ID.value,
      host: '203.0.113.10',
      has_photo: false,
      is_blocked_sender: false,
    });

    // 5. Владелец нажимает inline-кнопку «Заблокировать отправителя».
    mock.requests.length = 0;
    const callback = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'integration-telegram-secret')
      .send({
        update_id: 2,
        callback_query: {
          id: 'cb-e2e-1',
          data: callbackData,
          from: { id: Number(CHAT_ID) },
          message: { chat: { id: Number(CHAT_ID) } },
        },
      });
    expect(callback.status).toBe(200);
    expect(callback.body).toEqual({ ok: true });

    const answer = mock.requests.find((req) => req.path.endsWith('/answerCallbackQuery'));
    expect(answer).toBeTruthy();
    const answerPayload = JSON.parse(answer!.bodyText) as Record<string, unknown>;
    expect(answerPayload.callback_query_id).toBe('cb-e2e-1');
    expect(String(answerPayload.text)).toContain('заблокирован');

    const blockedRow = await pool.query<{ is_blocked_sender: boolean }>(
      'SELECT is_blocked_sender FROM messages_log WHERE id = $1',
      [messageLogId],
    );
    expect(blockedRow.rows[0]?.is_blocked_sender).toBe(true);

    // 6. Повторная отправка тем же отправителем (тот же fingerprint, новый IP) отклоняется.
    mock.requests.length = 0;
    const repeated = await request(app)
      .post(`/api/qr/${SLUG}/message`)
      .set('X-Forwarded-For', '203.0.113.11')
      .field('text', 'E2E: повторное сообщение')
      .field('captcha_token', 'valid-captcha')
      .field('fingerprint', 'fp-e2e-sender');

    expect(repeated.status).toBe(403);
    expect(repeated.body.error).toBe('SENDER_BLOCKED');
    expect(mock.requests.some((req) => req.path.endsWith('/sendMessage'))).toBe(false);

    const count = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM messages_log WHERE qr_code_id = $1',
      [QR_ID.value],
    );
    expect(count.rows[0]?.count).toBe('1');

    // 7. История в ЛК отражает заблокированного отправителя.
    const history = await request(app)
      .get(`/api/me/qr/${SLUG}/messages`)
      .set('Authorization', `Bearer ${token}`);
    expect(history.status).toBe(200);
    expect(history.body.total).toBe(1);
    expect(history.body.items[0]).toMatchObject({
      id: messageLogId,
      sender_ip: '203.0.113.10',
      sender_fingerprint: 'fp-e2e-sender',
      is_blocked_sender: true,
    });
  });
});
