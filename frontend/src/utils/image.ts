export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export function validatePhotoFile(file: File): string | null {
  if (!ALLOWED_PHOTO_TYPES.includes(file.type as (typeof ALLOWED_PHOTO_TYPES)[number])) {
    return 'Неподдерживаемый формат фото. Выберите JPEG, PNG или WebP.';
  }
  if (file.size === 0) {
    return 'Файл пустой. Выберите другое фото.';
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return 'Фото слишком большое: максимальный размер — 5 МБ.';
  }
  return null;
}
