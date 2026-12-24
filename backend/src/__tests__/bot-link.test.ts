import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/bot-link.repository.js', () => ({
  createLinkToken: vi.fn(),
  consumeLinkToken: vi.fn(),
}));

import { createApp } from '../app.js';
import { signAuthToken } from '../lib/jwt.js';
import { createLinkToken } from '../repositories/bot-link.repository.js';

const app = createApp();
const mockedCreateLinkToken = vi.mocked(createLinkToken);

const USER_ID = '11111111-1111-4111-8111-111111111111';
let token: string;

beforeEach(async () => {
  vi.clearAllMocks();
  mockedCreateLinkToken.mockResolvedValue();
  token = await signAuthToken(USER_ID);
});

function auth(req: request.Test): request.Test {
  return req.set('Authorization', `Bearer ${token}`);
}

describe('POST /api/bots/link-token', () => {
  it('без JWT возвращает 401 UNAUTHORIZED и не создаёт токен', async () => {
    const res = await request(app).post('/api/bots/link-token').send({ platform: 'TELEGRAM' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
    expect(mockedCreateLinkToken).not.toHaveBeenCalled();
  });

  it.each([
    ['TELEGRAM', 'https://t.me/test_bot?start=', 'test_bot'],
    ['VK', 'https://vk.me/test_vk_community?ref=', 'test_vk_community'],
    ['MAX', 'https://max.ru/test_max_bot?start=', 'test_max_bot'],
  ] as const)(
    'для %s возвращает deep_link и expires_in=600, сохраняет lnk_* токен на 10 минут',
    async (platform, linkPrefix, username) => {
      const res = await auth(request(app).post('/api/bots/link-token').send({ platform }));

      expect(res.status).toBe(200);
      expect(res.body.expires_in).toBe(600);
      expect(res.body.deep_link).toMatch(new RegExp(`^${linkPrefix.replace(/[.?]/g, '\\$&')}`));
      expect(res.body.deep_link).toContain(username);

      const link = new URL(res.body.deep_link.replace('vk.me/', 'vk.me/'));
      const issuedToken =
        platform === 'VK' ? link.searchParams.get('ref') : link.searchParams.get('start');
      expect(issuedToken).toMatch(/^lnk_[0-9a-f]{32}$/);
      expect(mockedCreateLinkToken).toHaveBeenCalledWith({
        token: issuedToken,
        userId: USER_ID,
        platform,
        expiresInSeconds: 600,
      });
    },
  );

  it('генерирует разные токены для последовательных запросов', async () => {
    const first = await auth(
      request(app).post('/api/bots/link-token').send({ platform: 'TELEGRAM' }),
    );
    const second = await auth(
      request(app).post('/api/bots/link-token').send({ platform: 'TELEGRAM' }),
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.deep_link).not.toBe(second.body.deep_link);
    expect(mockedCreateLinkToken).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ platform: 'WHATSAPP' }, 'platform'],
    [{}, 'platform'],
    [{ platform: 'TELEGRAM', extra: true }, 'extra'],
    [{ platform: 'telegram' }, 'platform'],
  ])('отклоняет некорректное тело %j с 400 VALIDATION_ERROR', async (body, field) => {
    const res = await auth(request(app).post('/api/bots/link-token').send(body));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.message).toContain(field);
    expect(mockedCreateLinkToken).not.toHaveBeenCalled();
  });
});
