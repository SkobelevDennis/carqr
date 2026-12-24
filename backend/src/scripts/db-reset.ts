import path from 'node:path';
import { runner } from 'node-pg-migrate';
import { env } from '../config/env.js';
import { closeDatabase, pool } from '../db/pool.js';

/**
 * Полный сброс схемы public и повторное применение миграций (только для dev/test).
 *
 * Использование:
 *   npm run db:reset
 *   npm run db:reset -- --force   # разрешить при NODE_ENV=production (крайне осторожно!)
 */

const MIGRATIONS_DIR = path.resolve(process.cwd(), '../db/migrations');
const MIGRATIONS_TABLE = 'pgmigrations';

function printHelp(): void {
  console.log(`Сброс схемы public и применение миграций заново.

Использование: npm run db:reset -- [--force]

  --force   Разрешить выполнение при NODE_ENV=production (удаляет все данные!)`);
}

async function resetSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('CREATE SCHEMA public');
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);

  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return;
  }

  const force = argv.includes('--force');
  const unknown = argv.filter((arg) => arg !== '--force');
  if (unknown.length > 0) {
    console.error(`[db:reset] Неизвестный аргумент: "${unknown[0]}". Используйте --help.`);
    process.exitCode = 1;
    return;
  }

  if (env.NODE_ENV === 'production' && !force) {
    console.error(
      '[db:reset] Отказ: NODE_ENV=production удалит все данные. Для принудительного запуска добавьте --force.',
    );
    process.exitCode = 1;
    return;
  }

  console.log('[db:reset] Удаление схемы public и применение миграций заново...');
  await resetSchema();

  const applied = await runner({
    databaseUrl: env.DATABASE_URL,
    dir: MIGRATIONS_DIR,
    direction: 'up',
    migrationsTable: MIGRATIONS_TABLE,
    count: Infinity,
    log: (msg) => console.log(`[db:reset] ${msg}`),
  });

  console.log(`[db:reset] Готово. Применено миграций: ${applied.length}.`);
}

try {
  await main();
} catch (err) {
  console.error('[db:reset] Ошибка:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
