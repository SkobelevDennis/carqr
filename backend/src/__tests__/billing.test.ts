import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/payment.repository.js', () => ({
  createPayment: vi.fn(),
  applySuccessfulPayment: vi.fn(),
  findPaymentByProviderId: vi.fn(),
}));

vi.mock('../repositories/messenger-binding.repository.js', () => ({
  findPrimaryBindingForUser: vi.fn(),
  findPrimaryBindingForQr: vi.fn(),
  findUserIdByPlatformChat: vi.fn(),
}));

vi.mock('../services/adapters/index.js', () => ({
  sendMessengerMessage: vi.fn(),
  answerMessengerCallback: vi.fn(),
}));

import { createApp } from '../app.js';
import { signAuthToken } from '../lib/jwt.js';
import { findPrimaryBindingForUser } from '../repositories/messenger-binding.repository.js';
import { applySuccessfulPayment, createPayment } from '../repositories/payment.repository.js';
import { sendMessengerMessage } from '../services/adapters/index.js';

const app = createApp();

const mockedCreatePayment = vi.mocked(createPayment);
const mockedApplyPayment = vi.mocked(applySuccessfulPayment);
const mockedFindBinding = vi.mocked(findPrimaryBindingForUser);
const mockedSend = vi.mocked(sendMessengerMessage);

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PAYMENT_ID = 'pay-2f1c3b4d-0001-4000-8000-000000000001';
const WEBHOOK_SECRET = 'test-payment-webhook-secret';
const SUBSCRIPTION_UNTIL = new Date('2027-12-21T10:00:00.000Z');

let token: string;
let fetchMock: ReturnType<typeof vi.fn>;

function auth(req: request.Test): request.Test {
  return req.set('Authorization', `Bearer ${token}`);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function paymentNotification(overrides: Record<string, unknown> = {}) {
  return {
    type: 'notification',
    event: 'payment.succeeded',
    object: {
      id: PAYMENT_ID,
      status: 'succeeded',
      paid: true,
      amount: { value: '990.00', currency: 'RUB' },
      ...overrides,
    },
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  token = await signAuthToken(USER_ID);
  mockedCreatePayment.mockResolvedValue({
    id: 'local-payment-id',
    userId: USER_ID,
    provider: 'yookassa',
    providerPaymentId: PAYMENT_ID,
    status: 'pending',
    amount: 990,
    currency: 'RUB',
    paidAt: null,
    createdAt: new Date('2026-12-21T10:00:00.000Z'),
  });
  mockedApplyPayment.mockResolvedValue({
    status: 'applied',
    userId: USER_ID,
    subscriptionUntil: SUBSCRIPTION_UNTIL,
  });
  mockedFindBinding.mockResolvedValue({
    platform: 'TELEGRAM',
    chatId: '123456789',
    username: 'owner',
  });
  mockedSend.mockResolvedValue();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// T5.1: POST /api/billing/subscribe
// ---------------------------------------------------------------------------

describe('POST /api/billing/subscribe', () => {
  it('без JWT возвращает 401 UNAUTHORIZED и не обращается к провайдеру', async () => {
    const res = await request(app).post('/api/billing/subscribe').send({});

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockedCreatePayment).not.toHaveBeenCalled();
  });

  it('создаёт платёж у ЮKassa, сохраняет локально и возвращает ссылку на оплату', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        id: PAYMENT_ID,
        status: 'pending',
        confirmation: { type: 'redirect', confirmation_url: 'https://pay.test/confirm/abc' },
        amount: { value: '990.00', currency: 'RUB' },
      }),
    );

    const res = await auth(request(app).post('/api/billing/subscribe'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      payment_id: PAYMENT_ID,
      status: 'pending',
      confirmation_url: 'https://pay.test/confirm/abc',
      amount: 990,
      currency: 'RUB',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://payments.test/v3/payments');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from('test-shop-id:test-payment-secret').toString('base64')}`,
    );
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['Idempotence-Key']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sent).toEqual({
      amount: { value: '990.00', currency: 'RUB' },
      capture: true,
      confirmation: {
        type: 'redirect',
        return_url: 'http://frontend.test/billing/success',
      },
      description: 'Годовая подписка CarQR',
      metadata: { user_id: USER_ID },
    });

    expect(mockedCreatePayment).toHaveBeenCalledWith({
      userId: USER_ID,
      provider: 'yookassa',
      providerPaymentId: PAYMENT_ID,
      status: 'pending',
      amount: 990,
      currency: 'RUB',
    });
  });

  it('ошибка провайдера (500) превращается в 502 PAYMENT_PROVIDER_ERROR', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'error' }, 500));

    const res = await auth(request(app).post('/api/billing/subscribe'));

    expect(res.status).toBe(502);
    expect(res.body.error).toBe('PAYMENT_PROVIDER_ERROR');
    expect(mockedCreatePayment).not.toHaveBeenCalled();
  });

  it('сетевая ошибка провайдера превращается в 502 PAYMENT_PROVIDER_ERROR', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const res = await auth(request(app).post('/api/billing/subscribe'));

    expect(res.status).toBe(502);
    expect(res.body.error).toBe('PAYMENT_PROVIDER_ERROR');
    expect(mockedCreatePayment).not.toHaveBeenCalled();
  });

  it('некорректный ответ провайдера без confirmation_url → 502', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ id: PAYMENT_ID, status: 'pending', confirmation: {} }),
    );

    const res = await auth(request(app).post('/api/billing/subscribe'));

    expect(res.status).toBe(502);
    expect(res.body.error).toBe('PAYMENT_PROVIDER_ERROR');
    expect(mockedCreatePayment).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// T5.2–T5.5: POST /api/webhooks/payment
// ---------------------------------------------------------------------------

describe('POST /api/webhooks/payment', () => {
  it('без секрета или с неверным секретом → 403 INVALID_WEBHOOK_SECRET', async () => {
    const missing = await request(app).post('/api/webhooks/payment').send(paymentNotification());
    expect(missing.status).toBe(403);
    expect(missing.body.error).toBe('INVALID_WEBHOOK_SECRET');

    const wrong = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', 'wrong')
      .send(paymentNotification());
    expect(wrong.status).toBe(403);
    expect(wrong.body.error).toBe('INVALID_WEBHOOK_SECRET');
    expect(mockedApplyPayment).not.toHaveBeenCalled();
  });

  it('успешный платёж продлевает подписку, уведомляет владельца и отвечает 200', async () => {
    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send(paymentNotification());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: true });

    expect(mockedApplyPayment).toHaveBeenCalledWith({
      provider: 'yookassa',
      providerPaymentId: PAYMENT_ID,
      amount: 990,
      currency: 'RUB',
    });
    expect(mockedFindBinding).toHaveBeenCalledWith(USER_ID);
    expect(mockedSend).toHaveBeenCalledWith('TELEGRAM', '123456789', {
      text: 'Оплата получена. Годовая подписка активна до 21.12.2027. Спасибо!',
    });
  });

  it('принимает секрет также в поле secret тела запроса', async () => {
    const res = await request(app)
      .post('/api/webhooks/payment')
      .send({ ...paymentNotification(), secret: WEBHOOK_SECRET });

    expect(res.status).toBe(200);
    expect(mockedApplyPayment).toHaveBeenCalledTimes(1);
  });

  it('повторный вебхук не продлевает подписку дважды и не шлёт уведомление', async () => {
    mockedApplyPayment.mockResolvedValueOnce({
      status: 'already_processed',
      userId: USER_ID,
      subscriptionUntil: SUBSCRIPTION_UNTIL,
    });

    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send(paymentNotification());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: false });
    expect(mockedApplyPayment).toHaveBeenCalledTimes(1);
    expect(mockedFindBinding).not.toHaveBeenCalled();
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it('неизвестный платёж → 404 PAYMENT_NOT_FOUND', async () => {
    mockedApplyPayment.mockResolvedValueOnce({ status: 'not_found' });

    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send(paymentNotification());

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('PAYMENT_NOT_FOUND');
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it('несовпадение суммы или валюты → 400 PAYMENT_AMOUNT_MISMATCH', async () => {
    mockedApplyPayment.mockResolvedValueOnce({ status: 'amount_mismatch' });

    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send(paymentNotification({ amount: { value: '1.00', currency: 'RUB' } }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('PAYMENT_AMOUNT_MISMATCH');
    expect(mockedApplyPayment).toHaveBeenCalledWith({
      provider: 'yookassa',
      providerPaymentId: PAYMENT_ID,
      amount: 1,
      currency: 'RUB',
    });
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it('событие не payment.succeeded игнорируется без обращения к БД', async () => {
    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send({ event: 'payment.canceled', object: { id: PAYMENT_ID } });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: false });
    expect(mockedApplyPayment).not.toHaveBeenCalled();
  });

  it('payment.succeeded с неподтверждённым статусом → 400 PAYMENT_NOT_SUCCEEDED', async () => {
    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send(paymentNotification({ status: 'pending', paid: false }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('PAYMENT_NOT_SUCCEEDED');
    expect(mockedApplyPayment).not.toHaveBeenCalled();
  });

  it('некорректное тело уведомления → 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send({ event: 'payment.succeeded', object: { id: PAYMENT_ID } });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(mockedApplyPayment).not.toHaveBeenCalled();
  });

  it('ошибка уведомления владельца не отменяет продление подписки', async () => {
    mockedSend.mockRejectedValueOnce(new Error('messenger unavailable'));

    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send(paymentNotification());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: true });
  });

  it('без привязки мессенджера платёж применяется, уведомление пропускается', async () => {
    mockedFindBinding.mockResolvedValueOnce(null);

    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send(paymentNotification());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, applied: true });
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it('уведомление доставляется через VK/MAX по основной привязке', async () => {
    mockedFindBinding.mockResolvedValueOnce({
      platform: 'VK',
      chatId: '777000111',
      username: 'owner',
    });

    const res = await request(app)
      .post('/api/webhooks/payment')
      .set('X-Payment-Webhook-Secret', WEBHOOK_SECRET)
      .send(paymentNotification());

    expect(res.status).toBe(200);
    expect(mockedSend).toHaveBeenCalledWith('VK', '777000111', {
      text: 'Оплата получена. Годовая подписка активна до 21.12.2027. Спасибо!',
    });
  });
});
