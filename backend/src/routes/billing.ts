import { Router } from 'express';
import { env } from '../config/env.js';
import { HttpError } from '../lib/http-error.js';
import { isRecord } from '../lib/webhook-payload.js';
import { verifyWebhookSecret } from '../lib/webhook-secret.js';
import { authRequired, getAuthUserId } from '../middleware/auth.js';
import {
  createSubscriptionPayment,
  processPaymentNotification,
} from '../services/billing.service.js';

export const billingRouter: Router = Router();

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** T5.1: инициализация оплаты годовой подписки (ЮKassa, redirect на confirmation_url). */
billingRouter.post('/billing/subscribe', authRequired, async (_req, res) => {
  const result = await createSubscriptionPayment(getAuthUserId(res));
  res.json(result);
});

/**
 * T5.2: вебхук платёжного провайдера.
 * Секрет передаётся в заголовке X-Payment-Webhook-Secret (или в поле secret тела).
 */
billingRouter.post('/webhooks/payment', async (req, res) => {
  const bodySecret = isRecord(req.body) ? req.body.secret : undefined;
  const provided =
    headerValue(req.headers['x-payment-webhook-secret']) ??
    (typeof bodySecret === 'string' ? bodySecret : undefined);

  if (!verifyWebhookSecret(provided, env.PAYMENT_WEBHOOK_SECRET)) {
    throw new HttpError(403, 'INVALID_WEBHOOK_SECRET', 'Неверный или отсутствующий секрет вебхука');
  }

  const result = await processPaymentNotification(req.body);
  res.json({ ok: true, applied: result.applied });
});
