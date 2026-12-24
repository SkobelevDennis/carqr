import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDatabase } from './db/pool.js';
import { closeRedis } from './db/redis.js';
import { logger } from './lib/logger.js';

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Бэкенд запущен');
});

let shuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Завершение работы...');

  const forceExit = setTimeout(() => {
    logger.error('Принудительное завершение: не удалось закрыть ресурсы за 10 секунд');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close((closeErr) => {
    if (closeErr) logger.error({ err: closeErr }, 'Ошибка закрытия HTTP-сервера');

    void (async () => {
      try {
        await closeRedis();
        await closeDatabase();
      } catch (err) {
        logger.error({ err }, 'Ошибка закрытия ресурсов');
      } finally {
        clearTimeout(forceExit);
        process.exit(closeErr ? 1 : 0);
      }
    })();
  });
  server.closeIdleConnections();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
