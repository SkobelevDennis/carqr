import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/qr.repository.js', () => ({
  findQrBySlug: vi.fn(),
  activateNewQr: vi.fn(),
  findOwnedQrBySlug: vi.fn(),
  listQrByUser: vi.fn(),
  updateOwnedQr: vi.fn(),
}));

import { createApp } from '../app.js';
import { signAuthToken } from '../lib/jwt.js';
import {
  activateNewQr,
  findQrBySlug,
  type QrLookupResult,
  type QrSummary,
} from '../repositories/qr.repository.js';

const app = createApp();
const mockedFindQr = vi.mocked(findQrBySlug);
const mockedActivate = vi.mocked(activateNewQr);

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const QR_ID = '33333333-3333-4333-8333-333333333333';
const ACTIVATED_AT = new Date('2026-12-16T12:00:00.000Z');
const CREATED_AT = new Date('2026-12-01T09:00:00.000Z');

function makeSummary(overrides: Partial<QrSummary> = {}): QrSummary {
  return {
    id: QR_ID,
    slug: 'activate1',
    status: 'ACTIVE',
    userId: USER_ID,
    photoEnabled: true,
    activatedAt: ACTIVATED_AT,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

function makeLookup(overrides: Partial<QrLookupResult> = {}): QrLookupResult {
  return { ...makeSummary(), subscriptionUntil: null, ...overrides };
}

let token: string;

beforeEach(async () => {
  vi.clearAllMocks();
  token = await signAuthToken(USER_ID);
});

describe('POST /api/qr/:slug/activate', () => {
  it('требует JWT: без токена возвращает 401 и не вызывает активацию', async () => {
    const res = await request(app).post('/api/qr/activate1/activate');

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
    expect(mockedActivate).not.toHaveBeenCalled();
  });

  it('отклоняет некорректный slug с 400 INVALID_SLUG', async () => {
    const res = await request(app)
      .post('/api/qr/bad.slug/activate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_SLUG');
    expect(mockedActivate).not.toHaveBeenCalled();
  });

  it('активирует NEW-код атомарно и возвращает данные таблички', async () => {
    mockedActivate.mockResolvedValue(makeSummary());

    const res = await request(app)
      .post('/api/qr/activate1/activate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      slug: 'activate1',
      status: 'ACTIVE',
      photo_enabled: true,
      activated_at: ACTIVATED_AT.toISOString(),
      created_at: CREATED_AT.toISOString(),
    });
    expect(mockedActivate).toHaveBeenCalledWith('activate1', USER_ID);
    expect(mockedFindQr).not.toHaveBeenCalled();
  });

  it('идемпотентна: повторная активация своего QR возвращает 200 без ошибок', async () => {
    mockedActivate.mockResolvedValue(null);
    mockedFindQr.mockResolvedValue(makeLookup());

    const res = await request(app)
      .post('/api/qr/activate1/activate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACTIVE');
    expect(res.body.slug).toBe('activate1');
  });

  it('чужой уже активированный QR → 409 QR_ALREADY_ACTIVATED', async () => {
    mockedActivate.mockResolvedValue(null);
    mockedFindQr.mockResolvedValue(makeLookup({ userId: OTHER_USER_ID }));

    const res = await request(app)
      .post('/api/qr/activate1/activate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('QR_ALREADY_ACTIVATED');
  });

  it('заблокированный QR → 403 QR_BLOCKED (даже если он свой)', async () => {
    mockedActivate.mockResolvedValue(null);
    mockedFindQr.mockResolvedValue(makeLookup({ status: 'BLOCKED', userId: USER_ID }));

    const res = await request(app)
      .post('/api/qr/activate1/activate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('QR_BLOCKED');
  });

  it('несуществующий QR → 404 QR_NOT_FOUND', async () => {
    mockedActivate.mockResolvedValue(null);
    mockedFindQr.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/qr/missing12/activate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('QR_NOT_FOUND');
  });
});
