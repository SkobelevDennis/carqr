import { describe, expect, it } from 'vitest';
import { matchesImageSignature } from '../lib/image-signature.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const WEBP = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');

describe('matchesImageSignature (T9.4)', () => {
  it('распознаёт JPEG, PNG и WebP по magic bytes', () => {
    expect(matchesImageSignature(JPEG, 'image/jpeg')).toBe(true);
    expect(matchesImageSignature(PNG, 'image/png')).toBe(true);
    expect(matchesImageSignature(WEBP, 'image/webp')).toBe(true);
  });

  it('отклоняет несовпадение содержимого и заявленного MIME', () => {
    expect(matchesImageSignature(JPEG, 'image/png')).toBe(false);
    expect(matchesImageSignature(PNG, 'image/webp')).toBe(false);
    expect(matchesImageSignature(WEBP, 'image/jpeg')).toBe(false);
    expect(matchesImageSignature(Buffer.from('<script>alert(1)</script>'), 'image/jpeg')).toBe(
      false,
    );
  });

  it('отклоняет пустой/слишком короткий буфер и неизвестный тип', () => {
    expect(matchesImageSignature(Buffer.alloc(0), 'image/jpeg')).toBe(false);
    expect(matchesImageSignature(Buffer.from([0xff, 0xd8]), 'image/jpeg')).toBe(false);
    expect(matchesImageSignature(Buffer.from('GIF89a'), 'image/gif')).toBe(false);
  });
});
