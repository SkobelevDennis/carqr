import { timingSafeEqual } from 'node:crypto';

/**
 * Сравнение секрета вебхука за постоянное время.
 * Пустой ожидаемый секрет означает, что вебхук не настроен — запрос отклоняется.
 */
export function verifyWebhookSecret(
  provided: string | null | undefined,
  expected: string,
): boolean {
  if (typeof provided !== 'string' || provided.length === 0 || expected.length === 0) {
    return false;
  }
  const providedBuffer = Buffer.from(provided, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return timingSafeEqual(providedBuffer, expectedBuffer);
}
