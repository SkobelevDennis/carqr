import { useCallback, useEffect, useRef, useState } from 'react';

import { compressImage } from '../utils/compressImage';
import { MAX_PHOTO_BYTES, validatePhotoFile } from '../utils/image';

export interface UsePhotoAttachmentResult {
  photo: File | null;
  previewUrl: string | null;
  compressing: boolean;
  error: string | null;
  selectFile: (file: File | undefined) => Promise<void>;
  removePhoto: () => void;
  clearError: () => void;
}

/**
 * T7.6: выбор, проверка, сжатие и превью фото.
 * Предыдущее фото сохраняется при ошибке обработки нового файла.
 */
export function usePhotoAttachment(enabled: boolean): UsePhotoAttachmentResult {
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const operationRef = useRef(0);

  useEffect(() => {
    if (!previewUrl) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      operationRef.current += 1;
    };
  }, []);

  const selectFile = useCallback(
    async (file: File | undefined) => {
      if (!file || !enabled) return;

      const validationError = validatePhotoFile(file);
      if (validationError) {
        setError(validationError);
        return;
      }

      setError(null);
      setCompressing(true);
      const operationId = operationRef.current + 1;
      operationRef.current = operationId;

      try {
        const compressed = await compressImage(file);
        if (operationId !== operationRef.current) return;

        if (compressed.size > MAX_PHOTO_BYTES) {
          setError('После сжатия фото всё ещё больше 5 МБ. Выберите другое фото.');
          return;
        }

        setPhoto(compressed);
        setPreviewUrl(URL.createObjectURL(compressed));
      } catch {
        if (operationId === operationRef.current) {
          setError('Не удалось обработать изображение. Попробуйте другое фото.');
        }
      } finally {
        if (operationId === operationRef.current) {
          setCompressing(false);
        }
      }
    },
    [enabled],
  );

  const removePhoto = useCallback(() => {
    operationRef.current += 1;
    setPhoto(null);
    setPreviewUrl(null);
    setCompressing(false);
    setError(null);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    photo: enabled ? photo : null,
    previewUrl: enabled ? previewUrl : null,
    compressing: enabled && compressing,
    error: enabled ? error : null,
    selectFile,
    removePhoto,
    clearError,
  };
}
