import { HttpError } from '../lib/http-error.js';
import { signAuthToken } from '../lib/jwt.js';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from '../lib/password.js';
import {
  createUser,
  findUserByEmail,
  findUserById,
  findUserByPhone,
  type UserPublic,
  type UserWithPassword,
} from '../repositories/user.repository.js';

export interface AuthResult {
  token: string;
  user: UserPublic;
}

interface PgUniqueViolation {
  code: string;
  constraint?: string;
}

function isUniqueViolation(err: unknown): err is PgUniqueViolation {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

function toPublicUser(user: UserWithPassword): UserPublic {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    subscriptionUntil: user.subscriptionUntil,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export interface RegisterParams {
  email?: string | undefined;
  phone?: string | undefined;
  password: string;
}

/** T3.1: регистрация по email и/или телефону + пароль; выдаёт JWT. */
export async function registerUser(params: RegisterParams): Promise<AuthResult> {
  const email = params.email ?? null;
  const phone = params.phone ?? null;

  if (email !== null && (await findUserByEmail(email))) {
    throw new HttpError(409, 'EMAIL_TAKEN', 'Пользователь с таким email уже зарегистрирован');
  }
  if (phone !== null && (await findUserByPhone(phone))) {
    throw new HttpError(409, 'PHONE_TAKEN', 'Пользователь с таким телефоном уже зарегистрирован');
  }

  const passwordHash = await hashPassword(params.password);

  let user: UserPublic;
  try {
    user = await createUser({ email, phone, passwordHash });
  } catch (err) {
    // Гонка двух одновременных регистраций: страхуемся уникальными ограничениями БД.
    if (isUniqueViolation(err)) {
      if (err.constraint === 'users_phone_key') {
        throw new HttpError(
          409,
          'PHONE_TAKEN',
          'Пользователь с таким телефоном уже зарегистрирован',
        );
      }
      throw new HttpError(409, 'EMAIL_TAKEN', 'Пользователь с таким email уже зарегистрирован');
    }
    throw err;
  }

  return { token: await signAuthToken(user.id), user };
}

export interface LoginParams {
  identifier: string;
  password: string;
}

/** T3.1: вход по email (если identifier содержит @) или телефону. */
export async function loginUser(params: LoginParams): Promise<AuthResult> {
  const isEmail = params.identifier.includes('@');
  const identifier = isEmail ? params.identifier.toLowerCase() : params.identifier;
  const user = isEmail ? await findUserByEmail(identifier) : await findUserByPhone(identifier);

  // Всегда выполняем bcrypt-сравнение (dummy-hash для неизвестного пользователя),
  // чтобы время ответа не зависело от существования аккаунта.
  const passwordHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const passwordMatches = await verifyPassword(params.password, passwordHash);

  if (!user || !user.passwordHash || !passwordMatches) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Неверный email/телефон или пароль');
  }

  return { token: await signAuthToken(user.id), user: toPublicUser(user) };
}

/** Текущий пользователь по id из проверенного JWT. */
export async function getCurrentUser(userId: string): Promise<UserPublic> {
  const user = await findUserById(userId);
  if (!user) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Пользователь не найден');
  }
  return user;
}
