import PDFDocument from 'pdfkit';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';

export const PDF_PAGE_SIZE = 'A4';
const PDF_COLS = 3;
const PDF_ROWS = 4;
const PDF_MARGIN = 28;
const PDF_GAP = 10;

const PNG_PAGE_WIDTH = 1240;
const PNG_PAGE_HEIGHT = 1754;
const PNG_COLS = 3;
const PNG_ROWS = 4;
const PNG_MARGIN = 40;
const PNG_GAP = 16;

const PER_PAGE = PDF_COLS * PDF_ROWS;

/** T9.5: публичный URL таблички для печати. */
export function buildQrUrl(baseUrl: string, slug: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/q/${slug}`;
}

function chunkPages<T>(items: T[], perPage: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) {
    pages.push(items.slice(i, i + perPage));
  }
  return pages;
}

/**
 * T9.5: PDF-лист с QR-кодами (A4, сетка 3×4, 12 табличек на страницу).
 * Под каждым QR печатается URL вида https://domain.ru/q/{slug}.
 */
export async function renderQrPdf(slugs: string[], baseUrl: string): Promise<Buffer> {
  if (slugs.length === 0) throw new Error('Нет QR-кодов для печати');

  const qrImages = await Promise.all(
    slugs.map((slug) =>
      QRCode.toBuffer(buildQrUrl(baseUrl, slug), {
        type: 'png',
        width: 512,
        margin: 1,
        errorCorrectionLevel: 'M',
      }),
    ),
  );

  const doc = new PDFDocument({ size: PDF_PAGE_SIZE, margin: 0, autoFirstPage: false });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  // A4: 595.28 × 841.89 pt.
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const cellWidth = (pageWidth - PDF_MARGIN * 2 - PDF_GAP * (PDF_COLS - 1)) / PDF_COLS;
  const cellHeight = (pageHeight - PDF_MARGIN * 2 - PDF_GAP * (PDF_ROWS - 1)) / PDF_ROWS;
  const qrSize = Math.min(cellWidth - 24, cellHeight - 54);

  for (let pageIndex = 0; pageIndex < Math.ceil(slugs.length / PER_PAGE); pageIndex += 1) {
    doc.addPage();
    const start = pageIndex * PER_PAGE;
    for (let slot = 0; slot < PER_PAGE; slot += 1) {
      const index = start + slot;
      const slug = slugs[index];
      const qrImage = qrImages[index];
      if (!slug || !qrImage) continue;

      const col = slot % PDF_COLS;
      const row = Math.floor(slot / PDF_COLS);
      const cellX = PDF_MARGIN + col * (cellWidth + PDF_GAP);
      const cellY = PDF_MARGIN + row * (cellHeight + PDF_GAP);

      doc.rect(cellX, cellY, cellWidth, cellHeight).lineWidth(0.4).strokeColor('#c9d2dc').stroke();

      const qrX = cellX + (cellWidth - qrSize) / 2;
      const qrY = cellY + 10;
      doc.image(qrImage, qrX, qrY, { width: qrSize, height: qrSize });

      const url = buildQrUrl(baseUrl, slug);
      let fontSize = 10.5;
      doc.font('Helvetica');
      for (;;) {
        doc.fontSize(fontSize);
        if (fontSize <= 5.5 || doc.widthOfString(url) <= cellWidth - 14) break;
        fontSize -= 0.5;
      }
      doc
        .fontSize(fontSize)
        .fillColor('#111827')
        .text(url, cellX + 7, qrY + qrSize + 7, {
          width: cellWidth - 14,
          align: 'center',
          lineBreak: false,
        });
    }
  }

  doc.end();
  return finished;
}

// ---------------------------------------------------------------------------
// PNG-лист: рисуем QR по матрице и печатаем URL встроенным 5×7 шрифтом.
// ---------------------------------------------------------------------------

const FONT_5X7: Record<string, string> = {
  ' ': '00000/00000/00000/00000/00000/00000/00000',
  ':': '00000/00100/00100/00000/00100/00100/00000',
  '/': '00001/00010/00010/00100/01000/01000/10000',
  '.': '00000/00000/00000/00000/00000/00110/00110',
  '-': '00000/00000/00000/11111/00000/00000/00000',
  _: '00000/00000/00000/00000/00000/00000/11111',
  '?': '01110/10001/00001/00010/00100/00000/00100',
  '=': '00000/00000/11111/00000/11111/00000/00000',
  '&': '01100/10010/10100/01000/10101/10010/01101',
  '0': '01110/10001/10011/10101/11001/10001/01110',
  '1': '00100/01100/00100/00100/00100/00100/01110',
  '2': '01110/10001/00001/00010/00100/01000/11111',
  '3': '11110/00001/00001/01110/00001/00001/11110',
  '4': '00010/00110/01010/10010/11111/00010/00010',
  '5': '11111/10000/11110/00001/00001/10001/01110',
  '6': '00110/01000/10000/11110/10001/10001/01110',
  '7': '11111/00001/00010/00100/01000/01000/01000',
  '8': '01110/10001/10001/01110/10001/10001/01110',
  '9': '01110/10001/10001/01111/00001/00010/01100',
  a: '00000/00000/01110/00001/01111/10001/01111',
  b: '10000/10000/10110/11001/10001/10001/11110',
  c: '00000/00000/01110/10000/10000/10001/01110',
  d: '00001/00001/01101/10011/10001/10001/01111',
  e: '00000/00000/01110/10001/11111/10000/01110',
  f: '00110/01001/01000/11100/01000/01000/01000',
  g: '00000/01111/10001/10001/01111/00001/01110',
  h: '10000/10000/10110/11001/10001/10001/10001',
  i: '00100/00000/01100/00100/00100/00100/01110',
  j: '00010/00000/00110/00010/00010/10010/01100',
  k: '10000/10000/10010/10100/11000/10100/10010',
  l: '01100/00100/00100/00100/00100/00100/01110',
  m: '00000/00000/11010/10101/10101/10101/10101',
  n: '00000/00000/10110/11001/10001/10001/10001',
  o: '00000/00000/01110/10001/10001/10001/01110',
  p: '00000/00000/11110/10001/10001/11110/10000',
  q: '00000/00000/01101/10011/10001/01111/00001',
  r: '00000/00000/10110/11001/10000/10000/10000',
  s: '00000/00000/01111/10000/01110/00001/11110',
  t: '01000/01000/11100/01000/01000/01001/00110',
  u: '00000/00000/10001/10001/10001/10011/01101',
  v: '00000/00000/10001/10001/10001/01010/00100',
  w: '00000/00000/10001/10101/10101/10101/01010',
  x: '00000/00000/10001/01010/00100/01010/10001',
  y: '00000/00000/10001/10001/10001/01111/00001',
  z: '00000/00000/11111/00010/00100/01000/11111',
  A: '01110/10001/10001/11111/10001/10001/10001',
  B: '11110/10001/10001/11110/10001/10001/11110',
  C: '01110/10001/10000/10000/10000/10001/01110',
  D: '11110/10001/10001/10001/10001/10001/11110',
  E: '11111/10000/10000/11110/10000/10000/11111',
  F: '11111/10000/10000/11110/10000/10000/10000',
  G: '01110/10001/10000/10111/10001/10001/01110',
  H: '10001/10001/10001/11111/10001/10001/10001',
  I: '01110/00100/00100/00100/00100/00100/01110',
  J: '00111/00010/00010/00010/00010/10010/01100',
  K: '10001/10010/10100/11000/10100/10010/10001',
  L: '10000/10000/10000/10000/10000/10000/11111',
  M: '10001/11011/10101/10101/10001/10001/10001',
  N: '10001/11001/10101/10011/10001/10001/10001',
  O: '01110/10001/10001/10001/10001/10001/01110',
  P: '11110/10001/10001/11110/10000/10000/10000',
  Q: '01110/10001/10001/10001/10101/10010/01101',
  R: '11110/10001/10001/11110/10100/10010/10001',
  S: '01111/10000/10000/01110/00001/00001/11110',
  T: '11111/00100/00100/00100/00100/00100/00100',
  U: '10001/10001/10001/10001/10001/10001/01110',
  V: '10001/10001/10001/10001/10001/01010/00100',
  W: '10001/10001/10001/10101/10101/11011/10001',
  X: '10001/10001/01010/00100/01010/10001/10001',
  Y: '10001/10001/01010/00100/00100/00100/00100',
  Z: '11111/00001/00010/00100/01000/10000/11111',
};

function fillRect(
  png: PNG,
  x: number,
  y: number,
  width: number,
  height: number,
  rgb: readonly [number, number, number],
): void {
  for (let py = Math.max(0, y); py < Math.min(png.height, y + height); py += 1) {
    for (let px = Math.max(0, x); px < Math.min(png.width, x + width); px += 1) {
      const index = (py * png.width + px) * 4;
      png.data[index] = rgb[0];
      png.data[index + 1] = rgb[1];
      png.data[index + 2] = rgb[2];
      png.data[index + 3] = 255;
    }
  }
}

function drawText(png: PNG, text: string, x: number, y: number, scale: number): void {
  let cursorX = x;
  for (const char of text) {
    const pattern = FONT_5X7[char] ?? FONT_5X7['?']!;
    const rows = pattern.split('/');
    rows.forEach((row, rowIndex) => {
      for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
        if (row[colIndex] === '1') {
          fillRect(
            png,
            cursorX + colIndex * scale,
            y + rowIndex * scale,
            scale,
            scale,
            [17, 24, 39],
          );
        }
      }
    });
    cursorX += 6 * scale;
  }
}

/**
 * T9.5: PNG-листы (A4 @150dpi, 1240×1754, сетка 3×4).
 * Возвращает по одному буферу PNG на страницу.
 */
export function renderQrPngPages(slugs: string[], baseUrl: string): Buffer[] {
  if (slugs.length === 0) throw new Error('Нет QR-кодов для печати');

  const cellWidth = (PNG_PAGE_WIDTH - PNG_MARGIN * 2 - PNG_GAP * (PNG_COLS - 1)) / PNG_COLS;
  const cellHeight = (PNG_PAGE_HEIGHT - PNG_MARGIN * 2 - PNG_GAP * (PNG_ROWS - 1)) / PNG_ROWS;

  return chunkPages(slugs, PER_PAGE).map((pageSlugs) => {
    const png = new PNG({ width: PNG_PAGE_WIDTH, height: PNG_PAGE_HEIGHT });
    fillRect(png, 0, 0, PNG_PAGE_WIDTH, PNG_PAGE_HEIGHT, [255, 255, 255]);

    pageSlugs.forEach((slug, slot) => {
      const col = slot % PNG_COLS;
      const row = Math.floor(slot / PNG_COLS);
      const cellX = Math.round(PNG_MARGIN + col * (cellWidth + PNG_GAP));
      const cellY = Math.round(PNG_MARGIN + row * (cellHeight + PNG_GAP));
      const cw = Math.round(cellWidth);
      const ch = Math.round(cellHeight);

      // Рамка карточки.
      const border: readonly [number, number, number] = [201, 210, 220];
      fillRect(png, cellX, cellY, cw, 1, border);
      fillRect(png, cellX, cellY + ch - 1, cw, 1, border);
      fillRect(png, cellX, cellY, 1, ch, border);
      fillRect(png, cellX + cw - 1, cellY, 1, ch, border);

      const url = buildQrUrl(baseUrl, slug);
      const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
      const size = qr.modules.size;
      const data = qr.modules.data;
      const quiet = 4;
      const target = Math.min(cw - 40, ch - 86);
      const modulePx = Math.max(1, Math.floor(target / (size + quiet * 2)));
      const qrPixels = modulePx * (size + quiet * 2);
      const qrX = cellX + Math.floor((cw - qrPixels) / 2);
      const qrY = cellY + 16;

      for (let moduleRow = 0; moduleRow < size; moduleRow += 1) {
        for (let moduleCol = 0; moduleCol < size; moduleCol += 1) {
          if (data[moduleRow * size + moduleCol]) {
            fillRect(
              png,
              qrX + (moduleCol + quiet) * modulePx,
              qrY + (moduleRow + quiet) * modulePx,
              modulePx,
              modulePx,
              [0, 0, 0],
            );
          }
        }
      }

      const scale = Math.max(1, Math.min(4, Math.floor((cw - 20) / (url.length * 6))));
      const textWidth = url.length * 6 * scale;
      const textX = cellX + Math.max(4, Math.floor((cw - textWidth) / 2));
      const textY = qrY + qrPixels + 16;
      drawText(png, url, textX, textY, scale);
    });

    return PNG.sync.write(png);
  });
}
