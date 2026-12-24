import { randomInt } from 'node:crypto';
import { closeDatabase, pool } from '../db/pool.js';

/**
 * T1.8 — генерация партии QR-кодов в статусе NEW.
 *
 * Использование:
 *   npm run db:seed
 *   npm run db:seed -- --count 50 --batch ozon_batch_02
 *
 * Slug: 8 символов из алфавита без визуально похожих символов (0/O, 1/l/i).
 */

const SLUG_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const SLUG_LENGTH = 8;
const DEFAULT_COUNT = 100;
const DEFAULT_BATCH = 'ozon_batch_01';
const MAX_COUNT = 10_000;

interface SeedOptions {
  count: number;
  batch: string;
}

function printHelp(): void {
  console.log(`Генерация партии QR-кодов (status=NEW).

Использование: npm run db:seed -- [опции]

Опции:
  --count <N>     Количество QR-кодов (1..${MAX_COUNT}), по умолчанию ${DEFAULT_COUNT}
  --batch <ID>    Идентификатор партии (латиница, цифры, "_", "-"; до 64 символов),
                  по умолчанию ${DEFAULT_BATCH}
  -h, --help      Показать эту справку

Пример:
  npm run db:seed -- --count 100 --batch ozon_batch_01`);
}

function fail(message: string): never {
  console.error(`[db:seed] ${message}`);
  process.exit(1);
}

function parseCount(raw: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_COUNT) {
    fail(`--count должен быть целым числом от 1 до ${MAX_COUNT}, получено: "${raw}"`);
  }
  return value;
}

function parseBatch(raw: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(raw)) {
    fail(`--batch: допустимы латиница, цифры, "_" и "-", длина до 64 символов, получено: "${raw}"`);
  }
  return raw;
}

/** Возвращает null, если запрошена справка. */
function parseArgs(argv: string[]): SeedOptions | null {
  const options: SeedOptions = { count: DEFAULT_COUNT, batch: DEFAULT_BATCH };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;

    if (arg === '--help' || arg === '-h') return null;

    if (arg === '--count' || arg === '--batch') {
      const value = argv[i + 1];
      if (value === undefined) fail(`Не указано значение для ${arg}`);
      if (arg === '--count') options.count = parseCount(value);
      else options.batch = parseBatch(value);
      i += 1;
      continue;
    }

    if (arg.startsWith('--count=')) {
      options.count = parseCount(arg.slice('--count='.length));
      continue;
    }

    if (arg.startsWith('--batch=')) {
      options.batch = parseBatch(arg.slice('--batch='.length));
      continue;
    }

    fail(`Неизвестный аргумент: "${arg}". Используйте --help.`);
  }

  return options;
}

function generateSlug(): string {
  let slug = '';
  for (let i = 0; i < SLUG_LENGTH; i += 1) {
    slug += SLUG_ALPHABET[randomInt(SLUG_ALPHABET.length)];
  }
  return slug;
}

async function seedQrCodes(options: SeedOptions): Promise<string[]> {
  const client = await pool.connect();
  const slugs: string[] = [];
  const maxAttempts = options.count * 20;
  let attempts = 0;

  try {
    await client.query('BEGIN');

    while (slugs.length < options.count) {
      attempts += 1;
      if (attempts > maxAttempts) {
        throw new Error('Превышено число попыток генерации уникальных slug');
      }

      const result = await client.query<{ slug: string }>(
        `INSERT INTO qr_codes (slug, status, batch_id)
         VALUES ($1, 'NEW', $2)
         ON CONFLICT (slug) DO NOTHING
         RETURNING slug`,
        [generateSlug(), options.batch],
      );

      const row = result.rows[0];
      if (row) slugs.push(row.slug);
    }

    await client.query('COMMIT');
    return slugs;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

function isMissingTableError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '42P01'
  );
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options === null) {
    printHelp();
  } else {
    try {
      const slugs = await seedQrCodes(options);
      console.log(
        `[db:seed] Создано QR-кодов: ${slugs.length} (batch_id=${options.batch}, status=NEW)`,
      );
      console.log(
        `[db:seed] Примеры slug: ${slugs.slice(0, 5).join(', ')}${slugs.length > 5 ? ', …' : ''}`,
      );
    } catch (err) {
      if (isMissingTableError(err)) {
        console.error(
          '[db:seed] Таблица qr_codes не найдена. Сначала примените миграции: npm run db:migrate',
        );
      } else {
        console.error('[db:seed] Ошибка:', err instanceof Error ? err.message : err);
      }
      process.exitCode = 1;
    }
  }
} finally {
  await closeDatabase();
}
