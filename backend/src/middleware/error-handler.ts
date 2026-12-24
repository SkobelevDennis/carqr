import type { ErrorRequestHandler } from 'express';
import { isProduction } from '../config/env.js';
import { HttpError } from '../lib/http-error.js';
import { logger } from '../lib/logger.js';

interface BodyParserError {
  type?: string;
  status?: number;
}

/**
 * Централизованный обработчик ошибок.
 * Все ошибки отдаются в едином JSON-формате { error, message }.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof HttpError) {
    if (err.headers) {
      for (const [name, value] of Object.entries(err.headers)) {
        res.setHeader(name, value);
      }
    }
    res.status(err.statusCode).json({ error: err.code, message: err.message });
    return;
  }

  const parserError = err as BodyParserError;
  if (parserError?.type === 'entity.parse.failed' || parserError?.status === 400) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'Некорректный формат запроса' });
    return;
  }

  logger.error({ err, reqId: req.id }, 'Необработанная ошибка');
  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: isProduction
      ? 'Внутренняя ошибка сервера'
      : err instanceof Error
        ? err.message
        : 'Неизвестная ошибка',
  });
};
