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
  type RecordedRequest,
} from './mock-providers.js';

const app = createApp();
let mock: MockProviders;
let ownerA: { token: string; userId: string };
let ownerB: { token: string; userId: string };
let ownerC: { token: string; userId: string };
let activeQrId: string;

function auth(req: request.Test, token: string): request.Test {
  return req.set('Authorization', `Bearer ${token}`);
}

async function registerUser(email: string): Promise<{ token: string; userId: string }> {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ email, password: 'strong-password-123' });
  expect(res.status).toBe(201);
  return { token: res.body.token as string, userId: res.body.user.id as string };
}

async function insertQr(
  slug: string,
  options: { status?: 'NEW' | 'ACTIVE' | 'BLOCKED'; userId?: string | null } = {},
): Promise<string> {
  const status = options.status ?? 'NEW';
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO qr_codes (slug, status, user_id, photo_enabled, activated_at, batch_id)
     VALUES ($1, $2::qr_status, $3, TRUE, CASE WHEN $2 = 'ACTIVE' THEN NOW() ELSE NULL END, 'integration')
     RETURNING id`,
    [slug, status, options.userId ?? null],
  );
  return rows[0]!.id;
}

function requestsTo(pathSuffix: string): RecordedRequest[] {
  return mock.requests.filter((req) => req.path.endsWith(pathSuffix));
}

function postMessage(
  slug: string,
  fields: { text?: string; captcha?: string; fingerprint?: string; ip?: string },
) {
  let req = request(app)
    .post(`/api/qr/${slug}/message`)
    .set('X-Forwarded-For', fields.ip ?? '198.51.100.1');
  if (fields.captcha !== undefined) req = req.field('captcha_token', fields.captcha);
  if (fields.text !== undefined) req = req.field('text', fields.text);
  if (fields.fingerprint !== undefined) req = req.field('fingerprint', fields.fingerprint);
  return req;
}

beforeAll(async () => {
  mock = await startMockProviders();
  await resetIntegrationState();
  ownerA = await registerUser('owner-a@example.com');
  ownerB = await registerUser('owner-b@example.com');
  ownerC = await registerUser('owner-c@example.com');

  await insertQr('qrnew0001');
  await insertQr('qrblock01', { status: 'BLOCKED', userId: ownerA.userId });
  await insertQr('qrfreeph', { status: 'ACTIVE', userId: ownerA.userId });
  activeQrId = await insertQr('qractive1', { status: 'ACTIVE', userId: ownerA.userId });
  await insertQr('qrlimit01', { status: 'ACTIVE', userId: ownerA.userId });
  await insertQr('qrmext001', { status: 'ACTIVE', userId: ownerC.userId });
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

// ---------------------------------------------------------------------------
// T9.2: все публичные и приватные эндпоинты на реальной БД/Redis + HTTP-моках
// ---------------------------------------------------------------------------

describe('Health и авторизация (интеграция)', () => {
  it('GET /health проверяет реальные PostgreSQL и Redis', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { db: 'up', redis: 'up' } });
  });

  it('регистрация/логин/me и защита приватных роутов', async () => {
    const duplicate = await request(app)
      .post('/api/auth/register')
      .send({ email: 'OWNER-A@example.com', password: 'strong-password-123' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error).toBe('EMAIL_TAKEN');

    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'owner-a@example.com', password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe('INVALID_CREDENTIALS');

    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'OWNER-A@example.com', password: 'strong-password-123' });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();

    const meUnauthorized = await request(app).get('/api/auth/me');
    expect(meUnauthorized.status).toBe(401);

    const me = await auth(request(app).get('/api/auth/me'), login.body.token as string);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('owner-a@example.com');
    expect(me.body.user).not.toHaveProperty('password_hash');
  });
});

describe('Публичные QR-эндпоинты и активация (интеграция)', () => {
  it('GET /api/qr/:slug отдаёт NEW/ACTIVE/BLOCKED и ошибки', async () => {
    const fresh = await request(app).get('/api/qr/qrnew0001');
    expect(fresh.status).toBe(200);
    expect(fresh.body).toEqual({ status: 'NEW' });

    const blocked = await request(app).get('/api/qr/qrblock01');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toBe('QR_BLOCKED');

    const active = await request(app).get('/api/qr/qractive1');
    expect(active.status).toBe(200);
    expect(active.body).toMatchObject({
      status: 'ACTIVE',
      slug: 'qractive1',
      can_attach_photo: false,
    });
    expect(active.body.quick_messages).toHaveLength(4);

    expect((await request(app).get('/api/qr/missing123')).status).toBe(404);
    expect((await request(app).get('/api/qr/bad.slug')).body.error).toBe('INVALID_SLUG');
  });

  it('POST /api/qr/:slug/activate атомарно переводит NEW → ACTIVE и защищён JWT', async () => {
    const unauthorized = await request(app).post('/api/qr/qrnew0001/activate');
    expect(unauthorized.status).toBe(401);

    const first = await auth(request(app).post('/api/qr/qrnew0001/activate'), ownerB.token);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ slug: 'qrnew0001', status: 'ACTIVE', photo_enabled: true });
    expect(first.body.activated_at).toBeTruthy();

    const repeat = await auth(request(app).post('/api/qr/qrnew0001/activate'), ownerB.token);
    expect(repeat.status).toBe(200);
    expect(repeat.body.activated_at).toBe(first.body.activated_at);

    const foreign = await auth(request(app).post('/api/qr/qrnew0001/activate'), ownerA.token);
    expect(foreign.status).toBe(409);
    expect(foreign.body.error).toBe('QR_ALREADY_ACTIVATED');
  });

  it('GET/PATCH /api/me/qr закрыты JWT, возвращают только свои QR и меняют статус/фото', async () => {
    expect((await request(app).get('/api/me/qr')).status).toBe(401);

    const listA = await auth(request(app).get('/api/me/qr'), ownerA.token);
    expect(listA.status).toBe(200);
    const slugsA = (listA.body.items as Array<{ slug: string }>).map((item) => item.slug);
    expect(slugsA).toContain('qractive1');
    expect(slugsA).not.toContain('qrnew0001');

    const listB = await auth(request(app).get('/api/me/qr'), ownerB.token);
    expect((listB.body.items as Array<{ slug: string }>).map((item) => item.slug)).toContain(
      'qrnew0001',
    );

    const foreignPatch = await auth(
      request(app).patch('/api/me/qr/qractive1').send({ photo_enabled: false }),
      ownerB.token,
    );
    expect(foreignPatch.status).toBe(404);

    const invalidPatch = await auth(
      request(app).patch('/api/me/qr/qractive1').send({}),
      ownerA.token,
    );
    expect(invalidPatch.status).toBe(400);

    const disablePhoto = await auth(
      request(app).patch('/api/me/qr/qractive1').send({ photo_enabled: false }),
      ownerA.token,
    );
    expect(disablePhoto.status).toBe(200);
    expect(disablePhoto.body.photo_enabled).toBe(false);

    const publicDisabled = await request(app).get('/api/qr/qractive1');
    expect(publicDisabled.body.can_attach_photo).toBe(false);

    await auth(
      request(app).patch('/api/me/qr/qractive1').send({ photo_enabled: true }),
      ownerA.token,
    );
    const blocked = await auth(
      request(app).patch('/api/me/qr/qractive1').send({ status: 'BLOCKED' }),
      ownerA.token,
    );
    expect(blocked.status).toBe(200);
    expect((await request(app).get('/api/qr/qractive1')).status).toBe(403);

    const restored = await auth(
      request(app).patch('/api/me/qr/qractive1').send({ status: 'ACTIVE' }),
      ownerA.token,
    );
    expect(restored.status).toBe(200);
    expect((await request(app).get('/api/qr/qractive1')).status).toBe(200);
  });
});

describe('Мессенджеры, вебхуки и доставка (интеграция)', () => {
  async function createLinkToken(token: string, platform: 'TELEGRAM' | 'VK' | 'MAX') {
    const res = await auth(request(app).post('/api/bots/link-token').send({ platform }), token);
    expect(res.status).toBe(200);
    expect(res.body.expires_in).toBe(600);
    const match = /[?&](?:start|ref)=(lnk_[A-Za-z0-9]+)/.exec(res.body.deep_link as string);
    expect(match?.[1]).toBeTruthy();
    return match![1]!;
  }

  it('POST /api/bots/link-token требует JWT и валидирует платформу', async () => {
    expect(
      (await request(app).post('/api/bots/link-token').send({ platform: 'TELEGRAM' })).status,
    ).toBe(401);
    const invalid = await auth(
      request(app).post('/api/bots/link-token').send({ platform: 'WHATSAPP' }),
      ownerA.token,
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe('VALIDATION_ERROR');
  });

  it('Telegram webhook привязывает чат по /start <token> и показывает привязку в ЛК', async () => {
    const linkToken = await createLinkToken(ownerA.token, 'TELEGRAM');

    const wrongSecret = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'wrong')
      .send({ message: { text: `/start ${linkToken}`, chat: { id: 555001 } } });
    expect(wrongSecret.status).toBe(403);

    const webhook = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'integration-telegram-secret')
      .send({
        message: {
          text: `/start ${linkToken}`,
          chat: { id: 555001, username: 'owner_a' },
        },
      });
    expect(webhook.status).toBe(200);
    expect(webhook.body).toEqual({ ok: true });

    const welcome = requestsTo('/sendMessage');
    expect(welcome).toHaveLength(1);
    const welcomeBody = JSON.parse(welcome[0]!.bodyText) as Record<string, unknown>;
    expect(welcomeBody.chat_id).toBe('555001');
    expect(String(welcomeBody.text)).toContain('Чат привязан');

    const bindings = await auth(request(app).get('/api/me/bindings'), ownerA.token);
    expect(bindings.status).toBe(200);
    expect(bindings.body.items).toHaveLength(1);
    expect(bindings.body.items[0]).toMatchObject({
      platform: 'TELEGRAM',
      username: 'owner_a',
      is_primary: true,
    });
    expect(bindings.body.items[0]).not.toHaveProperty('chat_id');
  });

  it('VK и MAX вебхуки привязывают чаты и проверяют секреты', async () => {
    const vkWrong = await request(app)
      .post('/api/webhooks/vk')
      .send({ type: 'confirmation', secret: 'wrong' });
    expect(vkWrong.status).toBe(403);

    const vkConfirmation = await request(app)
      .post('/api/webhooks/vk')
      .send({ type: 'confirmation', secret: 'integration-vk-secret' });
    expect(vkConfirmation.status).toBe(200);
    expect(vkConfirmation.text).toBe('integration-vk-confirmation');

    const vkToken = await createLinkToken(ownerB.token, 'VK');
    const vkStart = await request(app)
      .post('/api/webhooks/vk')
      .send({
        type: 'message_new',
        secret: 'integration-vk-secret',
        object: { message: { text: `/start ${vkToken}`, peer_id: 777001 } },
      });
    expect(vkStart.status).toBe(200);
    expect(vkStart.text).toBe('ok');

    const maxWrong = await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', 'wrong')
      .send({ update_type: 'bot_started' });
    expect(maxWrong.status).toBe(403);

    const maxToken = await createLinkToken(ownerB.token, 'MAX');
    const maxStart = await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', 'integration-max-secret')
      .send({
        update_type: 'bot_started',
        payload: maxToken,
        user: { user_id: 888001, username: 'owner_b_max' },
      });
    expect(maxStart.status).toBe(200);

    const bindingsB = await auth(request(app).get('/api/me/bindings'), ownerB.token);
    const platforms = (bindingsB.body.items as Array<{ platform: string }>)
      .map((item) => item.platform)
      .sort();
    expect(platforms).toEqual(['MAX', 'VK']);

    // MAX-доставка для владельца C с привязкой MAX.
    const maxTokenC = await createLinkToken(ownerC.token, 'MAX');
    await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', 'integration-max-secret')
      .send({
        update_type: 'bot_started',
        payload: maxTokenC,
        user: { user_id: 888002, username: 'owner_c_max' },
      });

    mock.requests.length = 0;
    const sendMax = await postMessage('qrmext001', {
      text: 'Сообщение в MAX',
      captcha: 'valid-captcha',
      ip: '198.51.100.21',
    });
    expect(sendMax.status).toBe(200);
    expect(sendMax.body).toEqual({ success: true, delivered_to: 'MAX' });
    const maxSendRequests = requestsTo('/max/messages');
    expect(maxSendRequests).toHaveLength(1);
    expect(maxSendRequests[0]!.bodyText).toContain('Сообщение в MAX');
    expect(maxSendRequests[0]!.query.get('chat_id')).toBe('888002');
  });

  it('VK-доставка выбирает основную привязку и передаёт keyboard block_sender', async () => {
    mock.requests.length = 0;
    const res = await postMessage('qrnew0001', {
      text: 'Сообщение в VK',
      captcha: 'valid-captcha',
      fingerprint: 'fp-vk-1',
      ip: '198.51.100.20',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, delivered_to: 'VK' });
    const vkSend = requestsTo('/messages.send');
    expect(vkSend).toHaveLength(1);
    const params = new URLSearchParams(vkSend[0]!.bodyText);
    expect(params.get('message')).toBe('Сообщение в VK');
    expect(params.get('peer_id')).toBe('777001');
    expect(params.get('keyboard')).toContain('block_sender:');
  });

  it('POST /message доставляет в Telegram, пишет messages_log, историю и блокирует отправителя', async () => {
    mock.requests.length = 0;
    const sent = await postMessage('qractive1', {
      text: '  Машина мешает выезду  ',
      captcha: 'valid-captcha',
      fingerprint: 'fp-int-1',
      ip: '198.51.100.10',
    });
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ success: true, delivered_to: 'TELEGRAM' });

    const telegramSend = requestsTo('/sendMessage');
    expect(telegramSend).toHaveLength(1);
    const payload = JSON.parse(telegramSend[0]!.bodyText) as {
      chat_id: string;
      text: string;
      reply_markup: { inline_keyboard: Array<Array<{ callback_data: string }>> };
    };
    expect(payload.chat_id).toBe('555001');
    expect(payload.text).toBe('Машина мешает выезду');
    const callbackData = payload.reply_markup.inline_keyboard[0]?.[0]?.callback_data ?? '';
    const messageLogId = callbackData.replace('block_sender:', '');
    expect(messageLogId).toMatch(/^[0-9a-f-]{36}$/);

    const dbLog = await pool.query<{ id: string; sender_ip: string; has_photo: boolean }>(
      'SELECT id, host(sender_ip) AS sender_ip, has_photo FROM messages_log WHERE qr_code_id = $1',
      [activeQrId],
    );
    expect(dbLog.rows).toHaveLength(1);
    expect(dbLog.rows[0]).toMatchObject({
      id: messageLogId,
      sender_ip: '198.51.100.10',
      has_photo: false,
    });

    const history = await auth(
      request(app).get('/api/me/qr/qractive1/messages?limit=10&offset=0'),
      ownerA.token,
    );
    expect(history.status).toBe(200);
    expect(history.body).toMatchObject({ limit: 10, offset: 0, total: 1 });
    expect(history.body.items[0]).toMatchObject({
      id: messageLogId,
      sender_ip: '198.51.100.10',
      sender_fingerprint: 'fp-int-1',
      has_photo: false,
      is_blocked_sender: false,
    });

    const foreignHistory = await auth(
      request(app).get('/api/me/qr/qractive1/messages'),
      ownerB.token,
    );
    expect(foreignHistory.status).toBe(404);

    const invalidPagination = await auth(
      request(app).get('/api/me/qr/qractive1/messages?limit=101'),
      ownerA.token,
    );
    expect(invalidPagination.status).toBe(400);

    const block = await auth(
      request(app).post(`/api/me/qr/qractive1/messages/${messageLogId}/block`),
      ownerA.token,
    );
    expect(block.status).toBe(200);
    expect(block.body.is_blocked_sender).toBe(true);

    const blockedAgain = await postMessage('qractive1', {
      text: 'Ещё одно сообщение',
      captcha: 'valid-captcha',
      fingerprint: 'fp-int-1',
      ip: '198.51.100.11',
    });
    expect(blockedAgain.status).toBe(403);
    expect(blockedAgain.body.error).toBe('SENDER_BLOCKED');
  });
});

describe('Подписка, фото и биллинг (интеграция)', () => {
  it('фото без подписки → 403 SUBSCRIPTION_REQUIRED, после оплаты → отправка фото', async () => {
    const noSub = await postMessage('qrfreeph', {
      text: 'Фото без подписки',
      captcha: 'valid-captcha',
      fingerprint: 'fp-photo-1',
      ip: '198.51.100.30',
    }).attach('photo', JPEG_BYTES, { filename: 'photo.jpg', contentType: 'image/jpeg' });
    expect(noSub.status).toBe(403);
    expect(noSub.body.error).toBe('SUBSCRIPTION_REQUIRED');

    const invalidCaptcha = await postMessage('qractive1', {
      text: 'Капча',
      captcha: 'bad-token',
      ip: '198.51.100.31',
    });
    expect(invalidCaptcha.status).toBe(400);
    expect(invalidCaptcha.body.error).toBe('CAPTCHA_FAILED');

    const subscribe = await auth(request(app).post('/api/billing/subscribe'), ownerA.token);
    expect(subscribe.status).toBe(200);
    expect(subscribe.body).toMatchObject({ status: 'pending', amount: 990, currency: 'RUB' });
    const paymentId = subscribe.body.payment_id as string;
    expect(subscribe.body.confirmation_url).toContain(paymentId);

    const paymentRequest = mock.requests.find((req) => req.path === '/payments/v3/payments');
    expect(paymentRequest?.headers.authorization).toBe(
      `Basic ${Buffer.from('integration-shop:integration-payment-secret').toString('base64')}`,
    );

    const paymentsRow = await pool.query<{ status: string }>(
      'SELECT status FROM payments WHERE provider_payment_id = $1',
      [paymentId],
    );
    expect(paymentsRow.rows[0]?.status).toBe('pending');

    const wrongSecret = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', 'wrong')
      .send({ event: 'payment.succeeded', object: { id: paymentId } });
    expect(wrongSecret.status).toBe(403);

    mock.requests.length = 0;
    const notification = {
      type: 'notification',
      event: 'payment.succeeded',
      object: {
        id: paymentId,
        status: 'succeeded',
        paid: true,
        amount: { value: '990.00', currency: 'RUB' },
      },
    };
    const applied = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', 'integration-payment-webhook-secret')
      .send(notification);
    expect(applied.status).toBe(200);
    expect(applied.body).toEqual({ ok: true, applied: true });

    const notify = requestsTo('/sendMessage');
    expect(notify.length).toBeGreaterThanOrEqual(1);
    expect(notify.some((req) => req.bodyText.includes('Оплата получена'))).toBe(true);

    const repeat = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', 'integration-payment-webhook-secret')
      .send(notification);
    expect(repeat.status).toBe(200);
    expect(repeat.body).toEqual({ ok: true, applied: false });

    const me = await auth(request(app).get('/api/auth/me'), ownerA.token);
    expect(me.body.user.subscription_active).toBe(true);
    expect(me.body.user.subscription_until).toBeTruthy();

    mock.requests.length = 0;
    const withPhoto = await postMessage('qractive1', {
      text: 'Фото после оплаты',
      captcha: 'valid-captcha',
      fingerprint: 'fp-photo-2',
      ip: '198.51.100.32',
    }).attach('photo', JPEG_BYTES, { filename: 'photo.jpg', contentType: 'image/jpeg' });
    expect(withPhoto.status).toBe(200);
    expect(withPhoto.body).toEqual({ success: true, delivered_to: 'TELEGRAM' });

    const photoRequests = requestsTo('/sendPhoto');
    expect(photoRequests).toHaveLength(1);
    expect(photoRequests[0]!.bodyText).toContain('Фото после оплаты');
    expect(photoRequests[0]!.body.includes(JPEG_BYTES)).toBe(true);

    const log = await pool.query<{ has_photo: boolean }>(
      `SELECT has_photo FROM messages_log
       WHERE qr_code_id = (SELECT id FROM qr_codes WHERE slug = 'qractive1')
       ORDER BY created_at DESC LIMIT 1`,
    );
    expect(log.rows[0]?.has_photo).toBe(true);

    const fakePhoto = await postMessage('qrfreeph', {
      text: 'Поддельный файл',
      captcha: 'valid-captcha',
      ip: '198.51.100.33',
    }).attach('photo', Buffer.from('<script>alert(1)</script>'), {
      filename: 'fake.jpg',
      contentType: 'image/jpeg',
    });
    expect(fakePhoto.status).toBe(400);
    expect(fakePhoto.body.error).toBe('UNSUPPORTED_FILE_TYPE');
  });
});

describe('Rate limit и ошибки валидации (интеграция)', () => {
  it('лимиты IP 3/мин и slug 5/час возвращают 429 RATE_LIMITED с Retry-After', async () => {
    for (let i = 0; i < 3; i += 1) {
      const ok = await postMessage('qrlimit01', {
        text: `Сообщение ${i + 1}`,
        captcha: 'valid-captcha',
        ip: '198.51.100.50',
      });
      expect(ok.status).toBe(200);
    }

    const fourth = await postMessage('qrlimit01', {
      text: 'Четвёртое',
      captcha: 'valid-captcha',
      ip: '198.51.100.50',
    });
    expect(fourth.status).toBe(429);
    expect(fourth.body.error).toBe('RATE_LIMITED');
    expect(Number(fourth.headers['retry-after'])).toBeGreaterThan(0);

    await redis.set('rate_limit:message:slug:qrlimit01', '5', 'EX', 3600);
    const slugLimited = await postMessage('qrlimit01', {
      text: 'С другого IP',
      captcha: 'valid-captcha',
      ip: '198.51.100.51',
    });
    expect(slugLimited.status).toBe(429);
    expect(slugLimited.body.error).toBe('RATE_LIMITED');
    expect(Number(slugLimited.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('валидация полей, статусов и отсутствующих ресурсов', async () => {
    const noText = await postMessage('qractive1', { captcha: 'valid-captcha' });
    expect(noText.status).toBe(400);
    expect(noText.body.error).toBe('VALIDATION_ERROR');

    const noCaptcha = await postMessage('qractive1', { text: 'Текст' });
    expect(noCaptcha.status).toBe(400);
    expect(noCaptcha.body.error).toBe('CAPTCHA_FAILED');

    const tooLong = await postMessage('qractive1', {
      text: 'а'.repeat(501),
      captcha: 'valid-captcha',
    });
    expect(tooLong.status).toBe(400);

    const missingQr = await postMessage('missing123', {
      text: 'Текст',
      captcha: 'valid-captcha',
    });
    expect(missingQr.status).toBe(404);

    const blockedQr = await postMessage('qrblock01', {
      text: 'Текст',
      captcha: 'valid-captcha',
    });
    expect(blockedQr.status).toBe(403);
    expect(blockedQr.body.error).toBe('QR_BLOCKED');

    const newOnly = await insertQr('qrnew0002');
    expect(newOnly).toBeTruthy();
    const notActive = await postMessage('qrnew0002', {
      text: 'Текст',
      captcha: 'valid-captcha',
      ip: '198.51.100.90',
    });
    expect(notActive.status).toBe(409);
    expect(notActive.body.error).toBe('QR_NOT_ACTIVE');
  });
});
