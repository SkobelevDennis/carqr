import { describe, expect, it } from 'vitest';
import { buildQrUrl, renderQrPdf, renderQrPngPages } from '../lib/qr-sheet.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('Печать партии QR (T9.5)', () => {
  it('строит URL вида https://domain.ru/q/{slug} и убирает лишний слэш', () => {
    expect(buildQrUrl('https://domain.ru', 'abc12345')).toBe('https://domain.ru/q/abc12345');
    expect(buildQrUrl('https://domain.ru/', 'abc12345')).toBe('https://domain.ru/q/abc12345');
  });

  it('генерирует валидный PDF-лист с QR-кодами', async () => {
    const pdf = await renderQrPdf(['abc12345', 'def67890'], 'https://domain.ru');

    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain('startxref');
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it('генерирует PNG-лист A4 (1240×1754) и разбивает на страницы по 12 QR', () => {
    const pagesOne = renderQrPngPages(['abc12345'], 'https://domain.ru');
    expect(pagesOne).toHaveLength(1);
    const png = pagesOne[0]!;
    expect(png.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    expect(png.readUInt32BE(16)).toBe(1240);
    expect(png.readUInt32BE(20)).toBe(1754);

    const thirteenSlugs = Array.from(
      { length: 13 },
      (_, index) => `slug${String(index).padStart(4, '0')}`,
    );
    const pagesMany = renderQrPngPages(thirteenSlugs, 'https://domain.ru');
    expect(pagesMany).toHaveLength(2);
    expect(pagesMany[1]!.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  });

  it('отклоняет пустой список QR-кодов', async () => {
    await expect(renderQrPdf([], 'https://domain.ru')).rejects.toThrow('Нет QR-кодов');
    expect(() => renderQrPngPages([], 'https://domain.ru')).toThrow('Нет QR-кодов');
  });
});
