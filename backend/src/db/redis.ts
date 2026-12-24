import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

/**
 * Ленивое подключение: соединение не устанавливается при импорте модуля,
 * что позволяет запускать приложение и тесты без работающего Redis.
 */
export const redis = new Redis(env.REDIS_URL, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 0,
  connectTimeout: 1_500,
  retryStrategy: (times) => (times >= 3 ? null : 200),
});

redis.on('error', (err: Error) => {
  logger.warn({ err: err.message }, 'Ошибка соединения с Redis');
});

export async function checkRedis(): Promise<boolean> {
  try {
    if (redis.status === 'wait' || redis.status === 'end') {
      await redis.connect();
    }
    if (redis.status !== 'ready') return false;
    return (await redis.ping()) === 'PONG';
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : err },
      'Проверка доступности Redis не прошла',
    );
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  if (redis.status === 'wait') {
    redis.disconnect();
    return;
  }
  if (redis.status === 'end') return;
  try {
    await redis.quit();
  } catch {
    redis.disconnect();
  }
}
