import { describe, expect, it } from 'vitest';
import { ALLOWED_PHOTO_TYPES, MAX_PHOTO_BYTES, validatePhotoFile } from './image';

function makeFile(type: string, size: number): File {
  const bytes = new Uint8Array(size);
  return new File([bytes], 'photo.bin', { type });
}

describe('validatePhotoFile (T9.1)', () => {
  it('разрешает JPEG, PNG и WebP допустимого размера', () => {
    for (const type of ALLOWED_PHOTO_TYPES) {
      expect(validatePhotoFile(makeFile(type, 1024))).toBeNull();
    }
  });

  it('отклоняет неподдерживаемый формат', () => {
    expect(validatePhotoFile(makeFile('image/gif', 1024))).toBe(
      'Неподдерживаемый формат фото. Выберите JPEG, PNG или WebP.',
    );
    expect(validatePhotoFile(makeFile('text/plain', 1024))).not.toBeNull();
  });

  it('отклоняет пустой файл', () => {
    expect(validatePhotoFile(makeFile('image/jpeg', 0))).toBe('Файл пустой. Выберите другое фото.');
  });

  it('отклоняет файл больше 5 МБ и принимает ровно 5 МБ', () => {
    expect(MAX_PHOTO_BYTES).toBe(5 * 1024 * 1024);
    expect(validatePhotoFile(makeFile('image/jpeg', MAX_PHOTO_BYTES + 1))).toBe(
      'Фото слишком большое: максимальный размер — 5 МБ.',
    );
    expect(validatePhotoFile(makeFile('image/jpeg', MAX_PHOTO_BYTES))).toBeNull();
  });
});
