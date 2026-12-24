import multer from 'multer';
import type { RequestHandler } from 'express';
import { HttpError } from '../lib/http-error.js';
import { matchesImageSignature } from '../lib/image-signature.js';

export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const allowedMimeTypes = new Set<string>(ALLOWED_PHOTO_MIME_TYPES);

/**
 * T2.7 — приём фото строго в память: файл никогда не попадает на диск/S3,
 * после отправки буфер становится доступен сборщику мусора.
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PHOTO_SIZE_BYTES,
    files: 1,
    fields: 5,
    fieldSize: 16 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      cb(
        new HttpError(
          400,
          'UNSUPPORTED_FILE_TYPE',
          `Недопустимый тип файла: ${file.mimetype}. Разрешены: ${ALLOWED_PHOTO_MIME_TYPES.join(', ')}`,
        ),
      );
      return;
    }
    cb(null, true);
  },
});

const singlePhoto = upload.single('photo');

export const uploadPhoto: RequestHandler = (req, res, next) => {
  singlePhoto(req, res, (err: unknown) => {
    if (!err) {
      // T9.4: MIME-тип из multipart можно подделать — сверяем сигнатуру файла.
      if (req.file && !matchesImageSignature(req.file.buffer, req.file.mimetype)) {
        next(
          new HttpError(
            400,
            'UNSUPPORTED_FILE_TYPE',
            'Содержимое фото не соответствует заявленному формату (ожидается JPEG, PNG или WebP)',
          ),
        );
        return;
      }
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new HttpError(
            400,
            'FILE_TOO_LARGE',
            `Размер фото не должен превышать ${MAX_PHOTO_SIZE_BYTES / (1024 * 1024)} МБ`,
          ),
        );
        return;
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        next(
          new HttpError(400, 'UNEXPECTED_FILE', 'Неожиданное файловое поле: используйте "photo"'),
        );
        return;
      }
      next(new HttpError(400, 'UPLOAD_ERROR', err.message));
      return;
    }

    next(err);
  });
};
