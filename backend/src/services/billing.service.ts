import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { HttpError } from '../lib/http-error.js';
import { logger } from '../lib/logger.js';
import { isRecord } from '../lib/webhook-payload.js';
import { findPrimaryBindingForUser } from '../repositories/messenger-binding.repository.js';
import { applySuccessfulPayment, createPayment } from '../repositories/payment.repository.js';
import { sendMessengerMessage } from './adapters/index.js';

/** OQ-6: платёжный провайдер этапа 5 — ЮKassa (redirect-сценарий). */
export const PAYMENT_PROVIDER = 'yookassa';
export const SUBSCRIPTION_CURRENCY = 'RUB';

export interface SubscribeResult {
  payment_id: string;
  status: string;
  confirmation_url: string;
  amount: number;
  currency: string;
}

interface ProviderAmount {
  value?: unknown;
  currency?: unknown;
}

interface ProviderPayment {
  id?: unknown;
  status?: unknown;
  confirmation?: { confirmation_url?: unknown };
  amount?: ProviderAmount;
}

export interface PaymentNotificationResult {
  applied: boolean;
  ignored?: boolean;
}

function ensurePaymentConfigured(): void {
  if (env.PAYMENT_SHOP_ID.length === 0 || env.PAYMENT_SECRET_KEY.length === 0) {
    throw new HttpError(
      503,
      'PAYMENT_NOT_CONFIGURED',
      'Платёжный провайдер не настроен: задайте PAYMENT_SHOP_ID и PAYMENT_SECRET_KEY',
    );
  }
}

function formatAmount(amount: number): string {
  return amount.toFixed(2);
}

/** T5.1: создание платежа у ЮKassa и локальной записи со статусом pending. */
export async function createSubscriptionPayment(userId: string): Promise<SubscribeResult> {
  ensurePaymentConfigured();

  const amount = formatAmount(env.SUBSCRIPTION_PRICE_RUB);
  const credentials = Buffer.from(
    `${env.PAYMENT_SHOP_ID}:${env.PAYMENT_SECRET_KEY}`,
    'utf8',
  ).toString('base64');

  let response: Response;
  try {
    response = await fetch(`${env.PAYMENT_API_BASE}/v3/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/json',
        'Idempotence-Key': randomUUID(),
      },
      body: JSON.stringify({
        amount: { value: amount, currency: SUBSCRIPTION_CURRENCY },
        capture: true,
        confirmation: {
          type: 'redirect',
          return_url: env.PAYMENT_RETURN_URL,
        },
        description: 'Годовая подписка CarQR',
        metadata: { user_id: userId },
      }),
    });
  } catch (err) {
    logger.error({ err, userId }, 'Платёжный провайдер недоступен');
    throw new HttpError(502, 'PAYMENT_PROVIDER_ERROR', 'Платёжный провайдер недоступен');
  }

  if (!response.ok) {
    logger.error({ userId, status: response.status }, 'Платёжный провайдер вернул ошибку');
    throw new HttpError(
      502,
      'PAYMENT_PROVIDER_ERROR',
      `Платёжный провайдер вернул ошибку ${response.status}`,
    );
  }

  let body: ProviderPayment;
  try {
    body = (await response.json()) as ProviderPayment;
  } catch (err) {
    logger.error({ err, userId }, 'Некорректный ответ платёжного провайдера');
    throw new HttpError(502, 'PAYMENT_PROVIDER_ERROR', 'Некорректный ответ платёжного провайдера');
  }

  const providerPaymentId = typeof body.id === 'string' ? body.id : '';
  const status = typeof body.status === 'string' ? body.status : '';
  const confirmationUrl = body.confirmation?.confirmation_url;
  if (
    providerPaymentId.length === 0 ||
    status.length === 0 ||
    typeof confirmationUrl !== 'string' ||
    confirmationUrl.length === 0
  ) {
    logger.error({ userId, body }, 'В ответе платёжного провайдера нет id/status/confirmation_url');
    throw new HttpError(502, 'PAYMENT_PROVIDER_ERROR', 'Некорректный ответ платёжного провайдера');
  }

  const currency =
    typeof body.amount?.currency === 'string' ? body.amount.currency : SUBSCRIPTION_CURRENCY;
  await createPayment({
    userId,
    provider: PAYMENT_PROVIDER,
    providerPaymentId,
    status: status === 'succeeded' ? 'succeeded' : 'pending',
    amount: env.SUBSCRIPTION_PRICE_RUB,
    currency,
  });

  logger.info({ userId, providerPaymentId, amount, currency }, 'Платёж создан');

  return {
    payment_id: providerPaymentId,
    status,
    confirmation_url: confirmationUrl,
    amount: env.SUBSCRIPTION_PRICE_RUB,
    currency,
  };
}

/** Текст уведомления владельцу об успешной оплате (T5.5). */
export function buildSubscriptionNotification(subscriptionUntil: Date): string {
  const date = subscriptionUntil.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Moscow',
  });
  return `Оплата получена. Годовая подписка активна до ${date}. Спасибо!`;
}

/**
 * T5.5: уведомление в основную привязку владельца.
 * Ошибка доставки не должна отменять уже применённый платёж.
 */
export async function notifySubscriptionActivated(
  userId: string,
  subscriptionUntil: Date,
): Promise<void> {
  try {
    const binding = await findPrimaryBindingForUser(userId);
    if (!binding) {
      logger.info({ userId }, 'У владельца нет привязки мессенджера, уведомление пропущено');
      return;
    }
    if (binding.platform === 'WHATSAPP') {
      logger.info({ userId }, 'WHATSAPP пока не поддерживается, уведомление пропущено');
      return;
    }
    await sendMessengerMessage(binding.platform, binding.chatId, {
      text: buildSubscriptionNotification(subscriptionUntil),
    });
    logger.info({ userId, platform: binding.platform }, 'Владелец уведомлён об оплате');
  } catch (err) {
    logger.error({ err, userId }, 'Не удалось уведомить владельца об оплате');
  }
}

interface PaymentData {
  paymentId: string;
  amount: number;
  currency: string;
}

function parseEnvelope(body: unknown): { event: string; object: Record<string, unknown> } {
  if (!isRecord(body)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Ожидается JSON-объект уведомления');
  }
  const event = typeof body.event === 'string' ? body.event : '';
  const object = isRecord(body.object) ? body.object : null;
  if (event.length === 0 || !object) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Уведомление должно содержать event и object');
  }
  return { event, object };
}

function parsePaymentData(object: Record<string, unknown>): PaymentData {
  const paymentId = typeof object.id === 'string' ? object.id : '';
  const amountRecord = isRecord(object.amount) ? object.amount : null;
  const rawValue = amountRecord?.value;
  const amount = typeof rawValue === 'string' ? Number(rawValue) : NaN;
  const currency = typeof amountRecord?.currency === 'string' ? amountRecord.currency : '';

  if (paymentId.length === 0 || !Number.isFinite(amount) || amount <= 0 || currency.length !== 3) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'В уведомлении нет корректных object.id, object.amount.value и object.amount.currency',
    );
  }

  return { paymentId, amount, currency };
}

/**
 * T5.2–T5.3: проверка уведомления провайдера и идемпотентное продление подписки.
 * Секрет вебхука проверяется в роуте до вызова этой функции.
 */
export async function processPaymentNotification(
  body: unknown,
): Promise<PaymentNotificationResult> {
  const { event, object } = parseEnvelope(body);

  if (event !== 'payment.succeeded') {
    const paymentId = typeof object.id === 'string' ? object.id : null;
    logger.info({ event, paymentId }, 'Платёжное событие пропущено');
    return { applied: false, ignored: true };
  }

  const payment = parsePaymentData(object);

  if (object.status !== 'succeeded' || object.paid !== true) {
    throw new HttpError(
      400,
      'PAYMENT_NOT_SUCCEEDED',
      'Событие payment.succeeded пришло для неподтверждённого платежа',
    );
  }

  const result = await applySuccessfulPayment({
    provider: PAYMENT_PROVIDER,
    providerPaymentId: payment.paymentId,
    amount: payment.amount,
    currency: payment.currency,
  });

  switch (result.status) {
    case 'not_found':
      throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Платёж не найден');
    case 'amount_mismatch':
      throw new HttpError(400, 'PAYMENT_AMOUNT_MISMATCH', 'Сумма или валюта платежа не совпадает');
    case 'already_processed':
      logger.info({ paymentId: payment.paymentId }, 'Повторный вебхук: платёж уже обработан');
      return { applied: false, ignored: true };
    case 'applied':
      logger.info(
        {
          paymentId: payment.paymentId,
          userId: result.userId,
          subscriptionUntil: result.subscriptionUntil,
        },
        'Подписка продлена на год',
      );
      await notifySubscriptionActivated(result.userId, result.subscriptionUntil);
      return { applied: true };
  }
}
