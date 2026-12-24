import { env } from '../config/env.js';
import { HttpError } from '../lib/http-error.js';
import { logger } from '../lib/logger.js';

const CAPTCHA_TIMEOUT_MS = 5_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * T6.1: серверная проверка токена Yandex SmartCaptcha.
 * Возвращает true только при ответе `{ status: 'ok' }`; ошибки сети/API
 * провайдера выделены в 502 CAPTCHA_PROVIDER_ERROR, чтобы не путать их
 * с неверным токеном (`400 CAPTCHA_FAILED`).
 */
export async function verifyCaptchaToken(token: string, senderIp: string): Promise<boolean> {
  if (env.SMARTCAPTCHA_SERVER_KEY.length === 0) {
    throw new HttpError(
      503,
      'CAPTCHA_NOT_CONFIGURED',
      'Проверка капчи не настроена: задайте SMARTCAPTCHA_SERVER_KEY',
    );
  }

  let response: Response;
  try {
    response = await fetch(`${env.SMARTCAPTCHA_API_BASE}/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: env.SMARTCAPTCHA_SERVER_KEY,
        token,
        ip: senderIp,
      }).toString(),
      signal: AbortSignal.timeout(CAPTCHA_TIMEOUT_MS),
    });
  } catch (err) {
    logger.error({ err }, 'Сервис SmartCaptcha недоступен');
    throw new HttpError(502, 'CAPTCHA_PROVIDER_ERROR', 'Сервис проверки капчи недоступен');
  }

  if (!response.ok) {
    logger.error({ status: response.status }, 'SmartCaptcha вернул ошибку');
    throw new HttpError(
      502,
      'CAPTCHA_PROVIDER_ERROR',
      `Сервис проверки капчи вернул ошибку ${response.status}`,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (err) {
    logger.error({ err }, 'Некорректный ответ SmartCaptcha');
    throw new HttpError(502, 'CAPTCHA_PROVIDER_ERROR', 'Некорректный ответ сервиса проверки капчи');
  }

  if (!isRecord(body) || typeof body.status !== 'string') {
    logger.error('В ответе SmartCaptcha отсутствует поле status');
    throw new HttpError(502, 'CAPTCHA_PROVIDER_ERROR', 'Некорректный ответ сервиса проверки капчи');
  }

  return body.status === 'ok';
}
