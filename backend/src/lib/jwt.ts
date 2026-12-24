import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { parseDurationToSeconds } from './duration.js';
import { HttpError } from './http-error.js';

const JWT_ALGORITHM = 'HS256';
const secret = new TextEncoder().encode(env.JWT_SECRET);
const userIdSchema = z.string().uuid();

/** Выпускает JWT HS256 с subject = id пользователя и сроком жизни JWT_EXPIRES_IN. */
export async function signAuthToken(userId: string): Promise<string> {
  const expiresInSeconds = parseDurationToSeconds(env.JWT_EXPIRES_IN);
  const nowSeconds = Math.floor(Date.now() / 1000);

  return new SignJWT({})
    .setProtectedHeader({ alg: JWT_ALGORITHM, typ: 'JWT' })
    .setSubject(userId)
    .setIssuedAt(nowSeconds)
    .setExpirationTime(nowSeconds + expiresInSeconds)
    .sign(secret);
}

/** Проверяет подпись, срок действия и формат subject; возвращает id пользователя. */
export async function verifyAuthToken(token: string): Promise<string> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: [JWT_ALGORITHM] });
    const parsed = userIdSchema.safeParse(payload.sub);
    if (!parsed.success) {
      throw new Error('Некорректный subject токена');
    }
    return parsed.data;
  } catch {
    throw new HttpError(401, 'UNAUTHORIZED', 'Недействительный или истёкший токен');
  }
}
