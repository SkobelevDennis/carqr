import { randomUUID } from 'node:crypto';
import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from './lib/logger.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { authRouter } from './routes/auth.js';
import { billingRouter } from './routes/billing.js';
import { botsRouter } from './routes/bots.js';
import { healthRouter } from './routes/health.js';
import { meRouter } from './routes/me.js';
import { qrRouter } from './routes/qr.js';
import { webhooksRouter } from './routes/webhooks.js';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  // Базовые security-заголовки (T9.4): запрещаем MIME-sniffing, framing и утечку Referer.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  // Приложение работает за reverse-proxy (nginx / docker), нужен для корректного IP в rate limit.
  app.set('trust proxy', 1);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const header = req.headers['x-request-id'];
        const id = (Array.isArray(header) ? header[0] : header) ?? randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: {
        ignore: (req) => req.url === '/health',
      },
      // T6.6: не логируем заголовки (Authorization/Cookie/секреты) и IP клиента.
      serializers: {
        req: (req: { id?: unknown; method?: string; url?: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url?.split('?')[0],
        }),
        res: (res: { statusCode?: number }) => ({
          statusCode: res.statusCode,
        }),
      },
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  app.use(healthRouter);
  app.use('/api', authRouter);
  app.use('/api', meRouter);
  app.use('/api', qrRouter);
  app.use('/api', botsRouter);
  app.use('/api', webhooksRouter);
  app.use('/api', billingRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
