import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

/**
 * T9.2: готовит изолированную тестовую БД (carqr_test) и применяет миграции.
 * Если БД уже существует — миграции идемпотентно проверяются node-pg-migrate.
 */
export default async function globalSetup(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('Для интеграционных тестов не задан DATABASE_URL');
  }

  const url = new URL(databaseUrl);
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!databaseName || databaseName === 'postgres') {
    throw new Error('Интеграционные тесты требуют отдельную БД (не postgres)');
  }

  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      databaseName,
    ]);
    if ((exists.rowCount ?? 0) === 0) {
      await admin.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    }
  } finally {
    await admin.end();
  }

  const integrationDir = path.dirname(fileURLToPath(import.meta.url));
  const backendDir = path.resolve(integrationDir, '../../..');
  const migrateBin = path.join(backendDir, 'node_modules/node-pg-migrate/bin/node-pg-migrate.js');
  const migrationsDir = path.resolve(backendDir, '../db/migrations');

  execFileSync(process.execPath, [migrateBin, 'up', '-m', migrationsDir], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  });
}
