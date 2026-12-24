export const COMPRESS_MAX_SIDE = 1280;
export const COMPRESS_QUALITY = 0.8;

/**
 * T7.4: сжатие изображения на клиенте через HTML5 Canvas.
 * Уменьшает фото до maxSide по большей стороне и конвертирует в JPEG.
 */
export async function compressImage(
  file: File,
  maxSide = COMPRESS_MAX_SIDE,
  quality = COMPRESS_QUALITY,
): Promise<File> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    let settled = false;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    image.onload = () => {
      try {
        const sourceWidth = image.naturalWidth || image.width || 0;
        const sourceHeight = image.naturalHeight || image.height || 0;
        if (sourceWidth <= 0 || sourceHeight <= 0) {
          fail(new Error('Некорректный размер изображения'));
          return;
        }

        const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext('2d');
        if (!context) {
          fail(new Error('Canvas недоступен'));
          return;
        }

        // Прозрачные PNG/WebP конвертируем в JPEG на белом фоне, а не на чёрном.
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (settled) return;
            if (!blob) {
              fail(new Error('Не удалось сжать изображение'));
              return;
            }
            settled = true;
            cleanup();
            resolve(
              new File([blob], 'photo.jpg', {
                type: 'image/jpeg',
                lastModified: Date.now(),
              }),
            );
          },
          'image/jpeg',
          quality,
        );
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Не удалось обработать изображение'));
      }
    };

    image.onerror = () => {
      fail(new Error('Не удалось прочитать изображение'));
    };

    image.src = objectUrl;
  });
}
