import { compare, hash } from 'bcryptjs';

export const BCRYPT_ROUNDS = 10;

/**
 * Хеш фиктивного пароля для тайминг-защиты логина:
 * при неизвестном пользователе всё равно выполняем bcrypt-сравнение,
 * чтобы время ответа не выдавало существование аккаунта.
 */
export const DUMMY_PASSWORD_HASH = '$2b$10$xUfxGxfDvf0PUxkltaMhV.VkmOUzdXVHQGD5R3HTjLcf579GBs6ey';

export function hashPassword(password: string): Promise<string> {
  return hash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return compare(password, passwordHash);
}
