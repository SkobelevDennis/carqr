import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { HttpError } from '../lib/http-error.js';
import { verifyAuthToken } from '../lib/jwt.js';

function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

/**
 * T3.1: проверка JWT из заголовка Authorization: Bearer <token>.
 * Id пользователя кладётся в res.locals.userId.
 */
export const authRequired: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Требуется авторизация');
  }

  const userId = await verifyAuthToken(token);
  res.locals.userId = userId;
  next();
};

/** Достаёт id авторизованного пользователя, установленный authRequired. */
export function getAuthUserId(res: Response): string {
  const userId: unknown = res.locals.userId;
  if (typeof userId !== 'string' || userId.length === 0) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Требуется авторизация');
  }
  return userId;
}
