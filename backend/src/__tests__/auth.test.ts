import { SignJWT } from 'jose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/user.repository.js', () => ({
  findUserByEmail: vi.fn(),
  findUserByPhone: vi.fn(),
  findUserById: vi.fn(),
  createUser: vi.fn(),
}));

import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { verifyPassword } from '../lib/password.js';
import {
  createUser,
  findUserByEmail,
  findUserById,
  findUserByPhone,
  type UserPublic,
  type UserWithPassword,
} from '../repositories/user.repository.js';

const app = createApp();
const mockedFindByEmail = vi.mocked(findUserByEmail);
const mockedFindByPhone = vi.mocked(findUserByPhone);
const mockedFindById = vi.mocked(findUserById);
const mockedCreateUser = vi.mocked(createUser);

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CREATED_AT = new Date('2026-12-16T10:00:00.000Z');
const UPDATED_AT = new Date('2026-12-16T10:00:00.000Z');

function makeUser(overrides: Partial<UserPublic> = {}): UserPublic {
  return {
    id: USER_ID,
    email: 'user@example.com',
    phone: null,
    subscriptionUntil: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

function makeUserWithPassword(
  passwordHash: string | null,
  overrides: Partial<UserPublic> = {},
): UserWithPassword {
  return { ...makeUser(overrides), passwordHash };
}

function makeExpiredToken(userId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt(now - 100)
    .setExpirationTime(now - 10)
    .sign(new TextEncoder().encode(env.JWT_SECRET));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/auth/register', () => {
  it('регистрирует по email: 201, нормализует email, хеширует пароль и выдаёт JWT', async () => {
    mockedFindByEmail.mockResolvedValue(null);
    mockedCreateUser.mockImplementation(async (input) =>
      makeUser({
        email: input.email,
        phone: input.phone,
        createdAt: CREATED_AT,
        updatedAt: UPDATED_AT,
      }),
    );
    mockedFindById.mockResolvedValue(makeUser());

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: '  User@Example.COM ', password: 'secret-password-1' });

    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toEqual({
      id: USER_ID,
      email: 'user@example.com',
      phone: null,
      subscription_until: null,
      subscription_active: false,
      created_at: CREATED_AT.toISOString(),
      updated_at: UPDATED_AT.toISOString(),
    });
    expect(res.body.user).not.toHaveProperty('password_hash');

    expect(mockedFindByEmail).toHaveBeenCalledWith('user@example.com');
    expect(mockedFindByPhone).not.toHaveBeenCalled();

    const createdInput = mockedCreateUser.mock.calls[0]?.[0];
    expect(createdInput?.email).toBe('user@example.com');
    expect(createdInput?.phone).toBeNull();
    expect(createdInput?.passwordHash).not.toBe('secret-password-1');
    await expect(
      verifyPassword('secret-password-1', createdInput?.passwordHash ?? ''),
    ).resolves.toBe(true);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${res.body.token as string}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('user@example.com');
  });

  it('регистрирует по телефону без email', async () => {
    mockedFindByPhone.mockResolvedValue(null);
    mockedCreateUser.mockImplementation(async (input) =>
      makeUser({ email: null, phone: input.phone }),
    );

    const res = await request(app)
      .post('/api/auth/register')
      .send({ phone: '+79991234567', password: 'secret-password-1' });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBeNull();
    expect(res.body.user.phone).toBe('+79991234567');
    expect(mockedFindByEmail).not.toHaveBeenCalled();
    expect(mockedFindByPhone).toHaveBeenCalledWith('+79991234567');
  });

  it('отклоняет занятый email с 409 EMAIL_TAKEN', async () => {
    mockedFindByEmail.mockResolvedValue(makeUserWithPassword('hash'));

    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'user@example.com', password: 'secret-password-1' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('EMAIL_TAKEN');
    expect(mockedCreateUser).not.toHaveBeenCalled();
  });

  it('отклоняет занятый телефон с 409 PHONE_TAKEN', async () => {
    mockedFindByPhone.mockResolvedValue(makeUserWithPassword('hash'));

    const res = await request(app)
      .post('/api/auth/register')
      .send({ phone: '+79991234567', password: 'secret-password-1' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('PHONE_TAKEN');
    expect(mockedCreateUser).not.toHaveBeenCalled();
  });

  it('превращает гонку уникальности из БД в 409 EMAIL_TAKEN / PHONE_TAKEN', async () => {
    mockedFindByEmail.mockResolvedValue(null);
    mockedCreateUser.mockRejectedValueOnce({ code: '23505', constraint: 'users_email_key' });

    const emailRes = await request(app)
      .post('/api/auth/register')
      .send({ email: 'user@example.com', password: 'secret-password-1' });
    expect(emailRes.status).toBe(409);
    expect(emailRes.body.error).toBe('EMAIL_TAKEN');

    mockedFindByPhone.mockResolvedValue(null);
    mockedCreateUser.mockRejectedValueOnce({ code: '23505', constraint: 'users_phone_key' });

    const phoneRes = await request(app)
      .post('/api/auth/register')
      .send({ phone: '+79991234567', password: 'secret-password-1' });
    expect(phoneRes.status).toBe(409);
    expect(phoneRes.body.error).toBe('PHONE_TAKEN');
  });

  it('возвращает 400 VALIDATION_ERROR при пустом/некорректном payload', async () => {
    const invalidPayloads = [
      {},
      { email: 'not-an-email', password: 'secret-password-1' },
      { email: 'user@example.com', password: 'short' },
      { email: 'user@example.com', password: 'secret-password-1', extra: true },
      { phone: '123', password: 'secret-password-1' },
    ];

    for (const payload of invalidPayloads) {
      const res = await request(app).post('/api/auth/register').send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('VALIDATION_ERROR');
    }
    expect(mockedCreateUser).not.toHaveBeenCalled();
  });
});

describe('POST /api/auth/login', () => {
  it('входит по email (case-insensitive) и возвращает JWT и пользователя', async () => {
    const { hashPassword } = await import('../lib/password.js');
    const hash = await hashPassword('secret-password-1');
    mockedFindByEmail.mockResolvedValue(makeUserWithPassword(hash));

    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: '  User@Example.COM ', password: 'secret-password-1' });

    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.id).toBe(USER_ID);
    expect(res.body.user).not.toHaveProperty('password_hash');
    expect(mockedFindByEmail).toHaveBeenCalledWith('user@example.com');
    expect(mockedFindByPhone).not.toHaveBeenCalled();
  });

  it('входит по телефону', async () => {
    const { hashPassword } = await import('../lib/password.js');
    const hash = await hashPassword('secret-password-1');
    mockedFindByPhone.mockResolvedValue(
      makeUserWithPassword(hash, { email: null, phone: '+79991234567' }),
    );

    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: '+79991234567', password: 'secret-password-1' });

    expect(res.status).toBe(200);
    expect(res.body.user.phone).toBe('+79991234567');
    expect(mockedFindByPhone).toHaveBeenCalledWith('+79991234567');
    expect(mockedFindByEmail).not.toHaveBeenCalled();
  });

  it('при неверном пароле возвращает 401 INVALID_CREDENTIALS', async () => {
    const { hashPassword } = await import('../lib/password.js');
    const hash = await hashPassword('right-password');
    mockedFindByEmail.mockResolvedValue(makeUserWithPassword(hash));

    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'user@example.com', password: 'wrong-password' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_CREDENTIALS');
  });

  it('при неизвестном пользователе возвращает 401 INVALID_CREDENTIALS', async () => {
    mockedFindByEmail.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'nobody@example.com', password: 'secret-password-1' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_CREDENTIALS');
  });

  it('не пускает пользователя без пароля (password_hash = NULL)', async () => {
    mockedFindByEmail.mockResolvedValue(makeUserWithPassword(null));

    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'user@example.com', password: 'secret-password-1' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_CREDENTIALS');
  });

  it('возвращает 400 VALIDATION_ERROR без identifier/password', async () => {
    const res = await request(app).post('/api/auth/login').send({ identifier: 'user@example.com' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/auth/me', () => {
  it('без токена возвращает 401 UNAUTHORIZED', async () => {
    const res = await request(app).get('/api/auth/me');

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  it('с некорректной схемой Authorization возвращает 401', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', 'Basic abc');

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  it('с битым или просроченным токеном возвращает 401', async () => {
    const broken = await request(app).get('/api/auth/me').set('Authorization', 'Bearer not.a.jwt');
    expect(broken.status).toBe(401);

    const expiredToken = await makeExpiredToken(USER_ID);
    const expired = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expired.status).toBe(401);
    expect(expired.body.error).toBe('UNAUTHORIZED');
  });

  it('возвращает профиль по валидному токену', async () => {
    const { signAuthToken } = await import('../lib/jwt.js');
    const token = await signAuthToken(USER_ID);
    mockedFindById.mockResolvedValue(
      makeUser({
        subscriptionUntil: new Date('2027-01-01T00:00:00.000Z'),
      }),
    );

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      id: USER_ID,
      email: 'user@example.com',
      subscription_until: '2027-01-01T00:00:00.000Z',
      subscription_active: true,
    });
  });

  it('возвращает 401, если пользователь из токена удалён', async () => {
    const { signAuthToken } = await import('../lib/jwt.js');
    const token = await signAuthToken(USER_ID);
    mockedFindById.mockResolvedValue(null);

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });
});
