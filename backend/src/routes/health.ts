import { Router } from 'express';
import { checkDatabase } from '../db/pool.js';
import { checkRedis } from '../db/redis.js';

export const healthRouter: Router = Router();

/**
 * GET /health
 * 200 { status: 'ok', checks: { db: 'up', redis: 'up' }, timestamp }
 * 503 { status: 'degraded', checks: { db: 'up'|'down', redis: 'up'|'down' }, timestamp }
 */
healthRouter.get('/health', async (_req, res) => {
  const [db, cache] = await Promise.all([checkDatabase(), checkRedis()]);
  const ok = db && cache;

  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    checks: {
      db: db ? 'up' : 'down',
      redis: cache ? 'up' : 'down',
    },
    timestamp: new Date().toISOString(),
  });
});
