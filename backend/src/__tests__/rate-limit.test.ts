import { beforeEach, describe, expect, it, vi } from 'vitest';

const { evalMock } = vi.hoisted(() => ({ evalMock: vi.fn() }));

vi.mock('../db/redis.js', () => ({
  redis: { eval: evalMock },
  checkRedis: vi.fn(),
  closeRedis: vi.fn(),
}));

import { consumeRateLimit } from '../lib/rate-limit.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('consumeRateLimit (T6.2–T6.3)', () => {
  it('увеличивает счётчик атомарным Lua-скриптом с TTL окна', async () => {
    evalMock.mockResolvedValueOnce([1, 60]);

    const decision = await consumeRateLimit('rate_limit:message:ip:1.2.3.4', 3, 60);

    expect(decision).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(evalMock).toHaveBeenCalledTimes(1);
    const args = evalMock.mock.calls[0] as unknown[];
    expect(args[1]).toBe(1);
    expect(args[2]).toBe('rate_limit:message:ip:1.2.3.4');
    expect(args[3]).toBe('3');
    expect(args[4]).toBe('60');
    const script = String(args[0]);
    expect(script).toContain("redis.call('INCR'");
    expect(script).toContain("redis.call('EXPIRE'");
  });

  it('разрешает запрос на границе лимита (count = limit)', async () => {
    evalMock.mockResolvedValueOnce([3, 55]);

    await expect(consumeRateLimit('key', 3, 60)).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });

  it('при превышении лимита возвращает allowed=false и Retry-After из TTL', async () => {
    evalMock.mockResolvedValueOnce([4, 42]);

    await expect(consumeRateLimit('key', 3, 60)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 42,
    });
  });

  it('если TTL не установлен/истёк — подставляет длину окна', async () => {
    evalMock.mockResolvedValueOnce([6, -1]);

    await expect(consumeRateLimit('key', 5, 3600)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 3600,
    });
  });

  it('неожиданный ответ Redis или ошибка Redis → fail-open (allowed=true)', async () => {
    evalMock.mockResolvedValueOnce('oops');
    await expect(consumeRateLimit('key', 3, 60)).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });

    evalMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(consumeRateLimit('key', 3, 60)).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });
});
