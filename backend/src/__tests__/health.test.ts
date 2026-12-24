import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/pool.js', () => ({
  pool: {},
  checkDatabase: vi.fn(),
  closeDatabase: vi.fn(),
}));

vi.mock('../db/redis.js', () => ({
  redis: {},
  checkRedis: vi.fn(),
  closeRedis: vi.fn(),
}));

import { createApp } from '../app.js';
import { checkDatabase } from '../db/pool.js';
import { checkRedis } from '../db/redis.js';

const mockedCheckDatabase = vi.mocked(checkDatabase);
const mockedCheckRedis = vi.mocked(checkRedis);

const app = createApp();

describe('GET /health', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('возвращает 200 и status=ok, когда PostgreSQL и Redis доступны', async () => {
    mockedCheckDatabase.mockResolvedValue(true);
    mockedCheckRedis.mockResolvedValue(true);

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      checks: { db: 'up', redis: 'up' },
    });
    expect(typeof res.body.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
  });

  it('возвращает 503 при недоступном Redis', async () => {
    mockedCheckDatabase.mockResolvedValue(true);
    mockedCheckRedis.mockResolvedValue(false);

    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      status: 'degraded',
      checks: { db: 'up', redis: 'down' },
    });
  });

  it('возвращает 503 при недоступной БД', async () => {
    mockedCheckDatabase.mockResolvedValue(false);
    mockedCheckRedis.mockResolvedValue(true);

    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      status: 'degraded',
      checks: { db: 'down', redis: 'up' },
    });
  });
});
