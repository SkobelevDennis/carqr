import { HttpError } from '../lib/http-error.js';
import { consumeRateLimit } from '../lib/rate-limit.js';

/** T6.2: не более 3 запросов в минуту с одного IP. */
export const IP_RATE_LIMIT = { limit: 3, windowSeconds: 60 } as const;
/** T6.3: не более 5 запросов в час на один slug. */
export const SLUG_RATE_LIMIT = { limit: 5, windowSeconds: 3600 } as const;

function rateLimited(retryAfterSeconds: number, message: string): HttpError {
  return new HttpError(429, 'RATE_LIMITED', message, {
    'Retry-After': String(retryAfterSeconds),
  });
}

/**
 * T6.2–T6.3: лимиты для POST /api/qr/:slug/message.
 * Сначала IP (3/мин), затем slug (5/час); при превышении — 429 RATE_LIMITED
 * с заголовком Retry-After.
 */
export async function checkMessageRateLimits(senderIp: string, slug: string): Promise<void> {
  const byIp = await consumeRateLimit(
    `rate_limit:message:ip:${senderIp}`,
    IP_RATE_LIMIT.limit,
    IP_RATE_LIMIT.windowSeconds,
  );
  if (!byIp.allowed) {
    throw rateLimited(
      byIp.retryAfterSeconds,
      'Слишком много сообщений с одного IP. Попробуйте позже',
    );
  }

  const bySlug = await consumeRateLimit(
    `rate_limit:message:slug:${slug}`,
    SLUG_RATE_LIMIT.limit,
    SLUG_RATE_LIMIT.windowSeconds,
  );
  if (!bySlug.allowed) {
    throw rateLimited(
      bySlug.retryAfterSeconds,
      'Превышен лимит сообщений для этого QR-кода. Попробуйте позже',
    );
  }
}
