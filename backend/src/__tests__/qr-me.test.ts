import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/qr.repository.js', () => ({
  findQrBySlug: vi.fn(),
  activateNewQr: vi.fn(),
  findOwnedQrBySlug: vi.fn(),
  listQrByUser: vi.fn(),
  updateOwnedQr: vi.fn(),
}));

vi.mock('../repositories/messages.repository.js', () => ({
  listMessagesByQrId: vi.fn(),
  createMessageLog: vi.fn(),
  deleteMessageLog: vi.fn(),
  isSenderBlocked: vi.fn(),
  markSenderBlocked: vi.fn(),
  blockMessageSender: vi.fn(),
}));

vi.mock('../repositories/messenger-binding.repository.js', () => ({
  listBindingsByUser: vi.fn(),
  findPrimaryBindingForQr: vi.fn(),
  findPrimaryBindingForUser: vi.fn(),
  findUserIdByPlatformChat: vi.fn(),
}));

import { createApp } from '../app.js';
import { signAuthToken } from '../lib/jwt.js';
import { listBindingsByUser } from '../repositories/messenger-binding.repository.js';
import {
  blockMessageSender,
  listMessagesByQrId,
  type MessageRecord,
} from '../repositories/messages.repository.js';
import {
  findOwnedQrBySlug,
  listQrByUser,
  updateOwnedQr,
  type QrSummary,
} from '../repositories/qr.repository.js';

const app = createApp();
const mockedListQr = vi.mocked(listQrByUser);
const mockedFindOwned = vi.mocked(findOwnedQrBySlug);
const mockedUpdate = vi.mocked(updateOwnedQr);
const mockedListMessages = vi.mocked(listMessagesByQrId);
const mockedBlockMessage = vi.mocked(blockMessageSender);
const mockedListBindings = vi.mocked(listBindingsByUser);

const USER_ID = '11111111-1111-4111-8111-111111111111';
const QR_ID = '33333333-3333-4333-8333-333333333333';
const ACTIVATED_AT = new Date('2026-12-16T12:00:00.000Z');
const CREATED_AT = new Date('2026-12-01T09:00:00.000Z');
const MSG_CREATED_AT = new Date('2026-12-16T12:30:00.000Z');

function makeQr(overrides: Partial<QrSummary> = {}): QrSummary {
  return {
    id: QR_ID,
    slug: 'active01',
    status: 'ACTIVE',
    userId: USER_ID,
    photoEnabled: true,
    activatedAt: ACTIVATED_AT,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<MessageRecord> = {}): MessageRecord {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    qrCodeId: QR_ID,
    senderIp: '203.0.113.10',
    senderFingerprint: 'fp-123',
    hasPhoto: true,
    isBlockedSender: false,
    createdAt: MSG_CREATED_AT,
    ...overrides,
  };
}

let token: string;

beforeEach(async () => {
  vi.clearAllMocks();
  token = await signAuthToken(USER_ID);
});

function auth(req: request.Test): request.Test {
  return req.set('Authorization', `Bearer ${token}`);
}

describe('JWT-защита приватных роутов ЛК', () => {
  it('без токена все /api/me/* возвращают 401 UNAUTHORIZED', async () => {
    const responses = await Promise.all([
      request(app).get('/api/me/qr'),
      request(app).get('/api/me/bindings'),
      request(app).get('/api/me/qr/active01/messages'),
      request(app).post('/api/me/qr/active01/messages/44444444-4444-4444-8444-444444444444/block'),
      request(app).patch('/api/me/qr/active01').send({ photo_enabled: false }),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('UNAUTHORIZED');
    }
    expect(mockedListQr).not.toHaveBeenCalled();
    expect(mockedUpdate).not.toHaveBeenCalled();
    expect(mockedListMessages).not.toHaveBeenCalled();
    expect(mockedListBindings).not.toHaveBeenCalled();
    expect(mockedBlockMessage).not.toHaveBeenCalled();
  });
});

describe('GET /api/me/bindings', () => {
  it('возвращает привязанные мессенджеры пользователя', async () => {
    mockedListBindings.mockResolvedValue([
      {
        platform: 'TELEGRAM',
        username: 'owner_tg',
        isPrimary: true,
        createdAt: CREATED_AT,
      },
    ]);

    const res = await auth(request(app).get('/api/me/bindings'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          platform: 'TELEGRAM',
          username: 'owner_tg',
          is_primary: true,
          created_at: CREATED_AT.toISOString(),
        },
      ],
    });
    expect(res.body.items[0]).not.toHaveProperty('chat_id');
    expect(mockedListBindings).toHaveBeenCalledWith(USER_ID);
  });

  it('возвращает пустой список, если мессенджеры не привязаны', async () => {
    mockedListBindings.mockResolvedValue([]);

    const res = await auth(request(app).get('/api/me/bindings'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [] });
  });
});

describe('POST /api/me/qr/:slug/messages/:id/block', () => {
  const MESSAGE_ID = '44444444-4444-4444-8444-444444444444';

  it('блокирует отправителя и возвращает обновлённую запись', async () => {
    mockedFindOwned.mockResolvedValue(makeQr());
    mockedBlockMessage.mockResolvedValue(makeMessage({ isBlockedSender: true }));

    const res = await auth(request(app).post(`/api/me/qr/active01/messages/${MESSAGE_ID}/block`));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: MESSAGE_ID,
      sender_ip: '203.0.113.10',
      sender_fingerprint: 'fp-123',
      has_photo: true,
      is_blocked_sender: true,
      created_at: MSG_CREATED_AT.toISOString(),
    });
    expect(mockedFindOwned).toHaveBeenCalledWith('active01', USER_ID);
    expect(mockedBlockMessage).toHaveBeenCalledWith(MESSAGE_ID, QR_ID, USER_ID);
  });

  it('для чужого/несуществующего QR возвращает 404 QR_NOT_FOUND', async () => {
    mockedFindOwned.mockResolvedValue(null);

    const res = await auth(request(app).post(`/api/me/qr/foreign1/messages/${MESSAGE_ID}/block`));

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('QR_NOT_FOUND');
    expect(mockedBlockMessage).not.toHaveBeenCalled();
  });

  it('для отсутствующего в этом QR сообщения возвращает 404 MESSAGE_NOT_FOUND', async () => {
    mockedFindOwned.mockResolvedValue(makeQr());
    mockedBlockMessage.mockResolvedValue(null);

    const res = await auth(request(app).post(`/api/me/qr/active01/messages/${MESSAGE_ID}/block`));

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('MESSAGE_NOT_FOUND');
  });

  it('отклоняет некорректный id сообщения и slug с 400', async () => {
    const badId = await auth(request(app).post('/api/me/qr/active01/messages/not-a-uuid/block'));
    expect(badId.status).toBe(400);
    expect(badId.body.error).toBe('VALIDATION_ERROR');
    expect(badId.body.message).toMatch(/^id: /);

    const badSlug = await auth(
      request(app).post(`/api/me/qr/bad.slug/messages/${MESSAGE_ID}/block`),
    );
    expect(badSlug.status).toBe(400);
    expect(badSlug.body.error).toBe('INVALID_SLUG');

    expect(mockedFindOwned).not.toHaveBeenCalled();
    expect(mockedBlockMessage).not.toHaveBeenCalled();
  });
});

describe('GET /api/me/qr', () => {
  it('возвращает список QR-кодов пользователя', async () => {
    mockedListQr.mockResolvedValue([
      makeQr(),
      makeQr({
        id: '55555555-5555-4555-8555-555555555555',
        slug: 'blocked1',
        status: 'BLOCKED',
        photoEnabled: false,
      }),
    ]);

    const res = await auth(request(app).get('/api/me/qr'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          slug: 'active01',
          status: 'ACTIVE',
          photo_enabled: true,
          activated_at: ACTIVATED_AT.toISOString(),
          created_at: CREATED_AT.toISOString(),
        },
        {
          slug: 'blocked1',
          status: 'BLOCKED',
          photo_enabled: false,
          activated_at: ACTIVATED_AT.toISOString(),
          created_at: CREATED_AT.toISOString(),
        },
      ],
    });
    expect(mockedListQr).toHaveBeenCalledWith(USER_ID);
  });

  it('возвращает пустой список, если QR-кодов нет', async () => {
    mockedListQr.mockResolvedValue([]);

    const res = await auth(request(app).get('/api/me/qr'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [] });
  });
});

describe('GET /api/me/qr/:slug/messages', () => {
  it('возвращает историю сообщений с пагинацией по умолчанию (limit=20, offset=0)', async () => {
    mockedFindOwned.mockResolvedValue(makeQr());
    mockedListMessages.mockResolvedValue({ items: [makeMessage()], total: 1 });

    const res = await auth(request(app).get('/api/me/qr/active01/messages'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          sender_ip: '203.0.113.10',
          sender_fingerprint: 'fp-123',
          has_photo: true,
          is_blocked_sender: false,
          created_at: MSG_CREATED_AT.toISOString(),
        },
      ],
      limit: 20,
      offset: 0,
      total: 1,
    });
    expect(mockedFindOwned).toHaveBeenCalledWith('active01', USER_ID);
    expect(mockedListMessages).toHaveBeenCalledWith(QR_ID, 20, 0);
  });

  it('передаёт limit и offset из query', async () => {
    mockedFindOwned.mockResolvedValue(makeQr());
    mockedListMessages.mockResolvedValue({ items: [], total: 42 });

    const res = await auth(request(app).get('/api/me/qr/active01/messages?limit=10&offset=30'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], limit: 10, offset: 30, total: 42 });
    expect(mockedListMessages).toHaveBeenCalledWith(QR_ID, 10, 30);
  });

  it('отклоняет некорректные limit/offset с 400 VALIDATION_ERROR до обращения к БД', async () => {
    for (const query of ['limit=0', 'limit=101', 'offset=-1', 'limit=abc', 'offset=1.5']) {
      const res = await auth(request(app).get(`/api/me/qr/active01/messages?${query}`));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('VALIDATION_ERROR');
      expect(res.body.message).toMatch(/^(limit|offset): /);
    }
    expect(mockedFindOwned).not.toHaveBeenCalled();
  });

  it('для чужого/несуществующего QR возвращает 404 QR_NOT_FOUND и не читает сообщения', async () => {
    mockedFindOwned.mockResolvedValue(null);

    const res = await auth(request(app).get('/api/me/qr/foreign1/messages'));

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('QR_NOT_FOUND');
    expect(mockedListMessages).not.toHaveBeenCalled();
  });

  it('для некорректного slug возвращает 400 INVALID_SLUG', async () => {
    const res = await auth(request(app).get('/api/me/qr/bad.slug/messages'));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_SLUG');
    expect(mockedFindOwned).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/me/qr/:slug', () => {
  it('выключает приём фото (photo_enabled=false)', async () => {
    mockedUpdate.mockResolvedValue(makeQr({ photoEnabled: false }));

    const res = await auth(
      request(app).patch('/api/me/qr/active01').send({ photo_enabled: false }),
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      slug: 'active01',
      status: 'ACTIVE',
      photo_enabled: false,
      activated_at: ACTIVATED_AT.toISOString(),
      created_at: CREATED_AT.toISOString(),
    });
    expect(mockedUpdate).toHaveBeenCalledWith('active01', USER_ID, { photoEnabled: false });
  });

  it('блокирует QR (status=BLOCKED) и снова разблокирует (status=ACTIVE)', async () => {
    mockedUpdate.mockResolvedValueOnce(makeQr({ status: 'BLOCKED' }));

    const blocked = await auth(
      request(app).patch('/api/me/qr/active01').send({ status: 'BLOCKED' }),
    );
    expect(blocked.status).toBe(200);
    expect(blocked.body.status).toBe('BLOCKED');
    expect(mockedUpdate).toHaveBeenLastCalledWith('active01', USER_ID, { status: 'BLOCKED' });

    mockedUpdate.mockResolvedValueOnce(makeQr({ status: 'ACTIVE' }));
    const active = await auth(request(app).patch('/api/me/qr/active01').send({ status: 'ACTIVE' }));
    expect(active.status).toBe(200);
    expect(active.body.status).toBe('ACTIVE');
  });

  it('поддерживает обновление обоих полей одновременно', async () => {
    mockedUpdate.mockResolvedValue(makeQr({ status: 'BLOCKED', photoEnabled: false }));

    const res = await auth(
      request(app).patch('/api/me/qr/active01').send({ status: 'BLOCKED', photo_enabled: false }),
    );

    expect(res.status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalledWith('active01', USER_ID, {
      status: 'BLOCKED',
      photoEnabled: false,
    });
  });

  it('отклоняет пустое тело, лишние поля и недопустимый статус с 400 VALIDATION_ERROR', async () => {
    const payloads = [
      {},
      { photo_enabled: true, unknown: 1 },
      { status: 'NEW' },
      { photo_enabled: 'false' },
    ];

    for (const payload of payloads) {
      const res = await auth(request(app).patch('/api/me/qr/active01').send(payload));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('VALIDATION_ERROR');
    }
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('для чужого/несуществующего QR возвращает 404 QR_NOT_FOUND', async () => {
    mockedUpdate.mockResolvedValue(null);

    const res = await auth(
      request(app).patch('/api/me/qr/foreign1').send({ photo_enabled: false }),
    );

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('QR_NOT_FOUND');
  });

  it('для некорректного slug возвращает 400 INVALID_SLUG', async () => {
    const res = await auth(
      request(app).patch('/api/me/qr/bad.slug').send({ photo_enabled: false }),
    );

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_SLUG');
    expect(mockedUpdate).not.toHaveBeenCalled();
  });
});
