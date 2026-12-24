import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/rate-limit.js', () => ({
  consumeRateLimit: vi.fn(),
}));

import { consumeRateLimit } from '../lib/rate-limit.js';
import {
  IP_RATE_LIMIT,
  SLUG_RATE_LIMIT,
  checkMessageRateLimits,
} from '../services/rate-limit.service.js';

const mockedConsume = vi.mocked(consumeRateLimit);

beforeEach(() => {
  vi.clearAllMocks();
  mockedConsume.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
});

describe('checkMessageRateLimits (T6.2–T6.3)', () => {
  it('проверяет IP (3/мин) и slug (5/час) с ожидаемыми ключами и окнами', async () => {
    await checkMessageRateLimits('203.0.113.10', 'active01');

    expect(IP_RATE_LIMIT).toEqual({ limit: 3, windowSeconds: 60 });
    expect(SLUG_RATE_LIMIT).toEqual({ limit: 5, windowSeconds: 3600 });
    expect(mockedConsume.mock.calls).toEqual([
      ['rate_limit:message:ip:203.0.113.10', 3, 60],
      ['rate_limit:message:slug:active01', 5, 3600],
    ]);
  });

  it('превышение лимита по IP → 429 RATE_LIMITED с Retry-After, slug не проверяется', async () => {
    mockedConsume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 17 });

    await expect(checkMessageRateLimits('203.0.113.10', 'active01')).rejects.toMatchObject({
      statusCode: 429,
      code: 'RATE_LIMITED',
      headers: { 'Retry-After': '17' },
    });
    expect(mockedConsume).toHaveBeenCalledTimes(1);
  });

  it('превышение лимита по slug → 429 RATE_LIMITED с Retry-After', async () => {
    mockedConsume.mockResolvedValueOnce({ allowed: true, retryAfterSeconds: 0 });
    mockedConsume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 1234 });

    await expect(checkMessageRateLimits('203.0.113.10', 'active01')).rejects.toMatchObject({
      statusCode: 429,
      code: 'RATE_LIMITED',
      headers: { 'Retry-After': '1234' },
    });
    expect(mockedConsume).toHaveBeenCalledTimes(2);
  });
});
