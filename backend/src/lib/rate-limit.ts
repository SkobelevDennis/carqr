import { redis } from '../db/redis.js';
import { logger } from './logger.js';

export interface RateLimitDecision {
  allowed: boolean;
  /** Через сколько секунд окно счётчика истечёт (для заголовка Retry-After). */
  retryAfterSeconds: number;
}

/**
 * Атомарно увеличивает счётчик окна и выставляет TTL при первом запросе.
 * Возвращает { count, ttl } — одной операцией, чтобы не оставить ключ без TTL.
 */
const INCR_WINDOW_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
end
local ttl = redis.call('TTL', KEYS[1])
return {current, ttl}
`;

/**
 * Проверка фиксированного окна в Redis: не более `limit` запросов
 * за `windowSeconds` для ключа `key`.
 * При недоступности Redis запрос пропускается (fail-open) с предупреждением
 * в лог, чтобы сбой кэша не останавливал приём сообщений.
 */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitDecision> {
  try {
    const result = (await redis.eval(
      INCR_WINDOW_SCRIPT,
      1,
      key,
      String(limit),
      String(windowSeconds),
    )) as unknown;
    if (!Array.isArray(result) || result.length < 2) {
      throw new Error('Неожиданный ответ Redis от Lua-скрипта rate limit');
    }
    const count = Number(result[0]);
    const ttl = Number(result[1]);
    if (count > limit) {
      return {
        allowed: false,
        retryAfterSeconds: Number.isFinite(ttl) && ttl > 0 ? ttl : windowSeconds,
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : err },
      'Redis недоступен: проверка rate limit пропущена',
    );
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
