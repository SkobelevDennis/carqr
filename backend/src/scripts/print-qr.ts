import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { closeDatabase, pool } from '../db/pool.js';
import { renderQrPdf, renderQrPngPages } from '../lib/qr-sheet.js';

/**
 * T9.5 — печать партии QR-кодов: PDF/PNG-лист с URL https://domain.ru/q/{slug}.
 *
 * Использование:
 *   npm run qr:print -- --batch ozon_batch_01 --base-url https://domain.ru --out ./qr-print
 */

interface PrintOptions {
  batch: string;
  baseUrl: string;
  outDir: string;
  format: 'pdf' | 'png' | 'both';
}

function printHelp(): void {
  console.log(`Генерация PDF/PNG-листов с QR-кодами партии.

Использование: npm run qr:print -- [опции]

Опции:
  --batch <ID>        Идентификатор партии (batch_id), по умолчанию ozon_batch_01
  --base-url <URL>    Базовый URL для ссылок (по умолчанию https://domain.ru)
  --out <DIR>         Каталог для файлов (по умолчанию ./qr-print)
  --format <FORMAT>   pdf | png | both (по умолчанию both)
  -h, --help          Показать эту справку

Пример:
  npm run qr:print -- --batch ozon_batch_01 --base-url https://domain.ru --out ./qr-print`);
}

function fail(message: string): never {
  console.error(`[qr:print] ${message}`);
  process.exit(1);
}

function parseBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    fail(`--base-url должен быть корректным URL, получено: "${raw}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    fail('--base-url должен начинаться с https:// или http://');
  }
  return raw.replace(/\/+$/, '');
}

function parseFormat(raw: string): PrintOptions['format'] {
  if (raw === 'pdf' || raw === 'png' || raw === 'both') return raw;
  fail(`--format должен быть pdf, png или both, получено: "${raw}"`);
}

function parseArgs(argv: string[]): PrintOptions | null {
  const options: PrintOptions = {
    batch: 'ozon_batch_01',
    baseUrl: 'https://domain.ru',
    outDir: './qr-print',
    format: 'both',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === '--help' || arg === '-h') return null;

    const takeValue = (name: string): string => {
      const value = argv[i + 1];
      if (value === undefined) fail(`Не указано значение для ${name}`);
      i += 1;
      return value;
    };

    if (arg === '--batch') {
      options.batch = takeValue('--batch');
    } else if (arg.startsWith('--batch=')) {
      options.batch = arg.slice('--batch='.length);
    } else if (arg === '--base-url') {
      options.baseUrl = parseBaseUrl(takeValue('--base-url'));
    } else if (arg.startsWith('--base-url=')) {
      options.baseUrl = parseBaseUrl(arg.slice('--base-url='.length));
    } else if (arg === '--out') {
      options.outDir = takeValue('--out');
    } else if (arg.startsWith('--out=')) {
      options.outDir = arg.slice('--out='.length);
    } else if (arg === '--format') {
      options.format = parseFormat(takeValue('--format'));
    } else if (arg.startsWith('--format=')) {
      options.format = parseFormat(arg.slice('--format='.length));
    } else {
      fail(`Неизвестный аргумент: "${arg}". Используйте --help.`);
    }
  }

  if (!/^[A-Za-z0-9_-]{1,64}$/.test(options.batch)) {
    fail('--batch: допустимы латиница, цифры, "_" и "-", длина до 64 символов');
  }
  if (options.outDir.trim().length === 0) {
    fail('--out не должен быть пустым');
  }
  return options;
}

function safeFileName(batch: string): string {
  return batch.replace(/[^A-Za-z0-9_-]/g, '_');
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options === null) {
    printHelp();
  } else {
    try {
      const { rows } = await pool.query<{ slug: string }>(
        'SELECT slug FROM qr_codes WHERE batch_id = $1 ORDER BY slug',
        [options.batch],
      );
      if (rows.length === 0) {
        console.error(
          `[qr:print] В партии "${options.batch}" нет QR-кодов. Проверьте --batch или выполните db:seed.`,
        );
        process.exitCode = 1;
      } else {
        const slugs = rows.map((row) => row.slug);
        const outDir = path.resolve(options.outDir);
        await mkdir(outDir, { recursive: true });
        const baseName = safeFileName(options.batch);
        const written: string[] = [];

        if (options.format === 'pdf' || options.format === 'both') {
          const pdf = await renderQrPdf(slugs, options.baseUrl);
          const pdfPath = path.join(outDir, `${baseName}.pdf`);
          await writeFile(pdfPath, pdf);
          written.push(pdfPath);
        }

        if (options.format === 'png' || options.format === 'both') {
          const pages = renderQrPngPages(slugs, options.baseUrl);
          for (let i = 0; i < pages.length; i += 1) {
            const suffix = pages.length > 1 ? `-${i + 1}` : '';
            const pngPath = path.join(outDir, `${baseName}${suffix}.png`);
            await writeFile(pngPath, pages[i]!);
            written.push(pngPath);
          }
        }

        console.log(`[qr:print] Партия: ${options.batch}, QR-кодов: ${slugs.length}`);
        console.log(`[qr:print] Базовый URL: ${options.baseUrl}/q/{slug}`);
        for (const file of written) console.log(`[qr:print] Создан файл: ${file}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('qr_codes') && message.includes('не существует')) {
        console.error('[qr:print] Таблица qr_codes не найдена. Сначала примените миграции.');
      } else {
        console.error('[qr:print] Ошибка:', message);
      }
      process.exitCode = 1;
    }
  }
} finally {
  await closeDatabase();
}
