import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/qr.repository.js', () => ({
  findQrBySlug: vi.fn(),
  activateNewQr: vi.fn(),
  findOwnedQrBySlug: vi.fn(),
  listQrByUser: vi.fn(),
  updateOwnedQr: vi.fn(),
}));

vi.mock('../services/delivery.service.js', () => ({
  deliverMessage: vi.fn(),
}));

vi.mock('../repositories/messages.repository.js', () => ({
  listMessagesByQrId: vi.fn(),
  createMessageLog: vi.fn(),
  deleteMessageLog: vi.fn(),
  isSenderBlocked: vi.fn(),
  markSenderBlocked: vi.fn(),
}));

vi.mock('../services/captcha.service.js', () => ({
  verifyCaptchaToken: vi.fn(),
}));

vi.mock('../services/rate-limit.service.js', () => ({
  checkMessageRateLimits: vi.fn(),
  IP_RATE_LIMIT: { limit: 3, windowSeconds: 60 },
  SLUG_RATE_LIMIT: { limit: 5, windowSeconds: 3600 },
}));

import { createApp } from '../app.js';
import { QUICK_MESSAGES } from '../config/quick-messages.js';
import { HttpError } from '../lib/http-error.js';
import {
  createMessageLog,
  deleteMessageLog,
  isSenderBlocked,
  type MessageRecord,
} from '../repositories/messages.repository.js';
import { findQrBySlug, type QrLookupResult } from '../repositories/qr.repository.js';
import { verifyCaptchaToken } from '../services/captcha.service.js';
import { deliverMessage } from '../services/delivery.service.js';
import { checkMessageRateLimits } from '../services/rate-limit.service.js';

const app = createApp();
const mockedFindQr = vi.mocked(findQrBySlug);
const mockedDeliver = vi.mocked(deliverMessage);
const mockedIsBlocked = vi.mocked(isSenderBlocked);
const mockedCreateLog = vi.mocked(createMessageLog);
const mockedDeleteLog = vi.mocked(deleteMessageLog);
const mockedVerifyCaptcha = vi.mocked(verifyCaptchaToken);
const mockedRateLimits = vi.mocked(checkMessageRateLimits);

const DAY_MS = 24 * 60 * 60 * 1000;
const FUTURE = new Date(Date.now() + DAY_MS);
const PAST = new Date(Date.now() - DAY_MS);
const QR_ID = '11111111-1111-4111-8111-111111111111';
const MESSAGE_LOG_ID = '99999999-9999-4999-8999-999999999999';

function makeLog(overrides: Partial<MessageRecord> = {}): MessageRecord {
  return {
    id: MESSAGE_LOG_ID,
    qrCodeId: QR_ID,
    senderIp: '127.0.0.1',
    senderFingerprint: null,
    hasPhoto: false,
    isBlockedSender: false,
    createdAt: new Date('2026-12-21T10:00:00.000Z'),
    ...overrides,
  };
}

function makeQr(overrides: Partial<QrLookupResult> = {}): QrLookupResult {
  return {
    id: QR_ID,
    slug: 'active01',
    status: 'ACTIVE',
    userId: '22222222-2222-4222-8222-222222222222',
    subscriptionUntil: FUTURE,
    photoEnabled: true,
    activatedAt: new Date('2026-01-01T00:00:00.000Z'),
    createdAt: new Date('2025-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

const NEW_QR = makeQr({ status: 'NEW', userId: null, subscriptionUntil: null, activatedAt: null });
const BLOCKED_QR = makeQr({ status: 'BLOCKED' });
const ACTIVE_QR = makeQr();

beforeEach(() => {
  vi.clearAllMocks();
  mockedIsBlocked.mockResolvedValue(false);
  mockedCreateLog.mockResolvedValue(makeLog());
  mockedDeleteLog.mockResolvedValue();
  mockedDeliver.mockResolvedValue({ deliveredTo: 'TELEGRAM' });
  mockedVerifyCaptcha.mockResolvedValue(true);
  mockedRateLimits.mockResolvedValue();
});

describe('GET /api/qr/:slug', () => {
  it('отклоняет некорректный slug с 400 INVALID_SLUG и не ходит в БД', async () => {
    const res = await request(app).get('/api/qr/bad.slug');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_SLUG');
    expect(mockedFindQr).not.toHaveBeenCalled();
  });

  it('возвращает 404 QR_NOT_FOUND, если QR-код не найден', async () => {
    mockedFindQr.mockResolvedValue(null);

    const res = await request(app).get('/api/qr/missing1');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('QR_NOT_FOUND');
  });

  it('для статуса NEW возвращает { status: "NEW" }', async () => {
    mockedFindQr.mockResolvedValue(NEW_QR);

    const res = await request(app).get('/api/qr/newcode1');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'NEW' });
  });

  it('для статуса BLOCKED возвращает 403 QR_BLOCKED', async () => {
    mockedFindQr.mockResolvedValue(BLOCKED_QR);

    const res = await request(app).get('/api/qr/blocked1');

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('QR_BLOCKED');
  });

  it('для ACTIVE с активной подпиской отдаёт can_attach_photo=true и quick_messages по спецификации', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await request(app).get('/api/qr/active01');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ACTIVE',
      slug: 'active01',
      can_attach_photo: true,
      quick_messages: [
        'Ваша машина мешает выезду',
        'Работает эвакуатор!',
        'У вас открыто окно / фары',
        'Машину задели на парковке',
      ],
    });
    expect(res.body.quick_messages).toEqual(QUICK_MESSAGES);
  });

  it('для ACTIVE с истёкшей подпиской отдаёт can_attach_photo=false', async () => {
    mockedFindQr.mockResolvedValue(makeQr({ subscriptionUntil: PAST }));

    const res = await request(app).get('/api/qr/active01');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACTIVE');
    expect(res.body.can_attach_photo).toBe(false);
    expect(res.body.quick_messages).toEqual(QUICK_MESSAGES);
  });

  it('для ACTIVE без подписки (subscription_until = NULL) отдаёт can_attach_photo=false', async () => {
    mockedFindQr.mockResolvedValue(makeQr({ subscriptionUntil: null }));

    const res = await request(app).get('/api/qr/active01');

    expect(res.status).toBe(200);
    expect(res.body.can_attach_photo).toBe(false);
  });

  it('для ACTIVE с выключенным владельцем приёмом фото отдаёт can_attach_photo=false', async () => {
    mockedFindQr.mockResolvedValue(makeQr({ photoEnabled: false }));

    const res = await request(app).get('/api/qr/active01');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACTIVE');
    expect(res.body.can_attach_photo).toBe(false);
  });
});

describe('POST /api/qr/:slug/message', () => {
  const messageUrl = '/api/qr/active01/message';
  const photoBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const webpBytes = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');

  /** Запрос с валидным captcha_token; отдельные тесты шлют его вручную. */
  function postMessage(url: string = messageUrl): request.Test {
    return request(app).post(url).field('captcha_token', 'valid-captcha-token');
  }

  it('требует непустой text: без text возвращает 400 VALIDATION_ERROR', async () => {
    const res = await postMessage();

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.message).toContain('text');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('отклоняет text длиннее 500 символов', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await postMessage().field('text', 'а'.repeat(501));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('принимает text ровно 500 символов', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await postMessage().field('text', 'а'.repeat(500));

    expect(res.status).toBe(200);
    expect(mockedDeliver).toHaveBeenCalledTimes(1);
  });

  it('обрезает пробелы по краям, передаёт fingerprint и возвращает 200 { success, delivered_to }', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await postMessage()
      .field('text', '  Ваша машина мешает выезду  ')
      .field('fingerprint', 'fp-abc-123');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, delivered_to: 'TELEGRAM' });
    expect(mockedDeliver).toHaveBeenCalledTimes(1);
    expect(mockedDeliver).toHaveBeenCalledWith(
      expect.objectContaining({
        qrCodeId: QR_ID,
        text: 'Ваша машина мешает выезду',
        fingerprint: 'fp-abc-123',
        photo: undefined,
      }),
    );
  });

  it('передаёт фото буфером в памяти и не сохраняет его на диск', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await postMessage()
      .field('text', 'Фото под дворником')
      .attach('photo', photoBytes, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, delivered_to: 'TELEGRAM' });

    const delivered = mockedDeliver.mock.calls[0]?.[0];
    expect(delivered?.photo).toBeDefined();
    expect(delivered?.photo?.mimetype).toBe('image/jpeg');
    expect(delivered?.photo?.size).toBe(photoBytes.length);
    expect(delivered?.photo?.buffer.equals(photoBytes)).toBe(true);
    // У фото нет пути на диске: multer.memoryStorage хранит только буфер.
    expect(delivered?.photo).not.toHaveProperty('path');
    expect(delivered?.photo).not.toHaveProperty('destination');
    expect(mockedCreateLog).toHaveBeenCalledWith(
      expect.objectContaining({
        qrCodeId: QR_ID,
        hasPhoto: true,
        senderFingerprint: null,
      }),
    );
    expect(delivered?.messageLogId).toBe(MESSAGE_LOG_ID);
  });

  it('принимает image/png и image/webp с корректной сигнатурой', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const samples = [
      { contentType: 'image/png', bytes: pngBytes },
      { contentType: 'image/webp', bytes: webpBytes },
    ] as const;

    for (const { contentType, bytes } of samples) {
      vi.clearAllMocks();
      mockedFindQr.mockResolvedValue(ACTIVE_QR);
      mockedDeliver.mockResolvedValue({ deliveredTo: 'TELEGRAM' });

      const res = await postMessage()
        .field('text', 'Фото')
        .attach('photo', bytes, { filename: 'photo', contentType });

      expect(res.status).toBe(200);
      expect(mockedDeliver.mock.calls[0]?.[0]?.photo?.mimetype).toBe(contentType);
    }
  });

  it('отклоняет поддельный MIME: байты не соответствуют сигнатуре изображения (T9.4)', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await postMessage()
      .field('text', 'Фото')
      .attach('photo', Buffer.from('<script>alert(1)</script>'), {
        filename: 'fake.jpg',
        contentType: 'image/jpeg',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('UNSUPPORTED_FILE_TYPE');
    expect(res.body.message).toContain('не соответствует');
    expect(mockedDeliver).not.toHaveBeenCalled();
    expect(mockedCreateLog).not.toHaveBeenCalled();
  });

  it('отклоняет неподдерживаемый тип файла с 400 UNSUPPORTED_FILE_TYPE', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await postMessage()
      .field('text', 'Фото')
      .attach('photo', photoBytes, { filename: 'anim.gif', contentType: 'image/gif' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('UNSUPPORTED_FILE_TYPE');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('отклоняет файл больше 5 МБ с 400 FILE_TOO_LARGE', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await postMessage()
      .field('text', 'Фото')
      .attach('photo', Buffer.alloc(5 * 1024 * 1024 + 1), {
        filename: 'big.jpg',
        contentType: 'image/jpeg',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('FILE_TOO_LARGE');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('отклоняет файл в неожиданном поле с 400 UNEXPECTED_FILE', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await postMessage()
      .field('text', 'Фото')
      .attach('image', photoBytes, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('UNEXPECTED_FILE');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('без активной подписки отклоняет фото с 403 SUBSCRIPTION_REQUIRED', async () => {
    mockedFindQr.mockResolvedValue(makeQr({ subscriptionUntil: PAST }));

    const res = await postMessage()
      .field('text', 'Фото')
      .attach('photo', photoBytes, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SUBSCRIPTION_REQUIRED');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('при выключенном владельцем приёме фото отклоняет фото с 403 PHOTO_DISABLED', async () => {
    mockedFindQr.mockResolvedValue(makeQr({ photoEnabled: false }));

    const res = await postMessage()
      .field('text', 'Фото')
      .attach('photo', photoBytes, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('PHOTO_DISABLED');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('при выключенном приёме фото пропускает текстовое сообщение без фото', async () => {
    mockedFindQr.mockResolvedValue(makeQr({ photoEnabled: false }));

    const res = await postMessage().field('text', 'Только текст');

    expect(res.status).toBe(200);
    expect(mockedDeliver).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Только текст', photo: undefined }),
    );
  });

  it('без подписки (NULL) пропускает текстовое сообщение без фото', async () => {
    mockedFindQr.mockResolvedValue(makeQr({ subscriptionUntil: null }));

    const res = await postMessage().field('text', 'Просто текст');

    expect(res.status).toBe(200);
    expect(mockedDeliver).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Просто текст', photo: undefined }),
    );
  });

  it('отклоняет сообщение для неактивированного QR с 409 QR_NOT_ACTIVE', async () => {
    mockedFindQr.mockResolvedValue(NEW_QR);

    const res = await postMessage('/api/qr/newcode1/message').field('text', 'Привет');

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('QR_NOT_ACTIVE');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('отклоняет сообщение для заблокированного QR с 403 QR_BLOCKED', async () => {
    mockedFindQr.mockResolvedValue(BLOCKED_QR);

    const res = await postMessage('/api/qr/blocked1/message').field('text', 'Привет');

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('QR_BLOCKED');
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('возвращает 404 QR_NOT_FOUND для несуществующего QR', async () => {
    mockedFindQr.mockResolvedValue(null);

    const res = await postMessage('/api/qr/missing1/message').field('text', 'Привет');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('QR_NOT_FOUND');
  });

  it('если у владельца нет привязки мессенджера — 409 NO_MESSENGER_BINDING', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);
    mockedDeliver.mockRejectedValueOnce(
      new HttpError(409, 'NO_MESSENGER_BINDING', 'Владелец таблички не подключил мессенджер'),
    );

    const res = await postMessage().field('text', 'Привет');

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('NO_MESSENGER_BINDING');
    expect(mockedCreateLog).toHaveBeenCalledTimes(1);
    expect(mockedDeleteLog).toHaveBeenCalledWith(MESSAGE_LOG_ID);
  });

  it('T4.7: заблокированный владельцем отправитель получает 403 SENDER_BLOCKED', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);
    mockedIsBlocked.mockResolvedValue(true);

    const res = await postMessage().field('text', 'Привет').field('fingerprint', 'fp-blocked');

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SENDER_BLOCKED');
    expect(mockedIsBlocked).toHaveBeenCalledWith(QR_ID, expect.any(String), 'fp-blocked');
    expect(mockedCreateLog).not.toHaveBeenCalled();
    expect(mockedDeliver).not.toHaveBeenCalled();
  });
});

describe('T6: SmartCaptcha и лимиты POST /api/qr/:slug/message', () => {
  const messageUrl = '/api/qr/active01/message';
  const photoBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

  function validRequest(): request.Test {
    return request(app).post(messageUrl).field('captcha_token', 'valid-captcha-token');
  }

  it('T6.1: без captcha_token возвращает 400 CAPTCHA_FAILED и не идёт дальше', async () => {
    const res = await request(app).post(messageUrl).field('text', 'Привет');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CAPTCHA_FAILED');
    expect(mockedVerifyCaptcha).not.toHaveBeenCalled();
    expect(mockedRateLimits).not.toHaveBeenCalled();
    expect(mockedFindQr).not.toHaveBeenCalled();
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('T6.1: пустой/пробельный captcha_token → 400 CAPTCHA_FAILED', async () => {
    const res = await request(app)
      .post(messageUrl)
      .field('text', 'Привет')
      .field('captcha_token', '   ');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CAPTCHA_FAILED');
    expect(mockedVerifyCaptcha).not.toHaveBeenCalled();
  });

  it('T6.1: невалидные text вместе с отсутствующим captcha_token → общая 400 VALIDATION_ERROR', async () => {
    const res = await request(app).post(messageUrl).field('text', 'а'.repeat(501));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(mockedVerifyCaptcha).not.toHaveBeenCalled();
  });

  it('T6.1: неверный токен SmartCaptcha → 400 CAPTCHA_FAILED без расхода лимитов', async () => {
    mockedVerifyCaptcha.mockResolvedValueOnce(false);

    const res = await validRequest().field('text', 'Привет');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CAPTCHA_FAILED');
    expect(mockedVerifyCaptcha).toHaveBeenCalledWith('valid-captcha-token', expect.any(String));
    expect(mockedRateLimits).not.toHaveBeenCalled();
    expect(mockedFindQr).not.toHaveBeenCalled();
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('T6.1: недоступность SmartCaptcha → 502 CAPTCHA_PROVIDER_ERROR', async () => {
    mockedVerifyCaptcha.mockRejectedValueOnce(
      new HttpError(502, 'CAPTCHA_PROVIDER_ERROR', 'Сервис проверки капчи недоступен'),
    );

    const res = await validRequest().field('text', 'Привет');

    expect(res.status).toBe(502);
    expect(res.body.error).toBe('CAPTCHA_PROVIDER_ERROR');
    expect(mockedRateLimits).not.toHaveBeenCalled();
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('T6.2/T6.3: превышение лимита → 429 RATE_LIMITED с Retry-After и без доставки', async () => {
    mockedRateLimits.mockRejectedValueOnce(
      new HttpError(429, 'RATE_LIMITED', 'Слишком много сообщений с одного IP', {
        'Retry-After': '42',
      }),
    );

    const res = await validRequest().field('text', 'Привет');

    expect(res.status).toBe(429);
    expect(res.body.error).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBe('42');
    expect(mockedFindQr).not.toHaveBeenCalled();
    expect(mockedCreateLog).not.toHaveBeenCalled();
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it('успешный запрос проходит captcha, лимиты и пишет messages_log без PII в ответе', async () => {
    mockedFindQr.mockResolvedValue(ACTIVE_QR);

    const res = await validRequest()
      .field('text', 'Ваша машина мешает выезду')
      .field('fingerprint', 'fp-1');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, delivered_to: 'TELEGRAM' });
    expect(mockedVerifyCaptcha).toHaveBeenCalledWith('valid-captcha-token', expect.any(String));
    expect(mockedRateLimits).toHaveBeenCalledWith(expect.any(String), 'active01');
    expect(mockedVerifyCaptcha.mock.invocationCallOrder[0]).toBeLessThan(
      mockedRateLimits.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mockedCreateLog).toHaveBeenCalledWith({
      qrCodeId: QR_ID,
      senderIp: expect.any(String),
      senderFingerprint: 'fp-1',
      hasPhoto: false,
    });
    expect(mockedDeliver).toHaveBeenCalledWith(
      expect.objectContaining({ messageLogId: MESSAGE_LOG_ID }),
    );
  });

  it('T6.5: без активной подписки фото по-прежнему 403 SUBSCRIPTION_REQUIRED', async () => {
    mockedFindQr.mockResolvedValue(makeQr({ subscriptionUntil: PAST }));

    const res = await validRequest()
      .field('text', 'Фото')
      .attach('photo', photoBytes, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SUBSCRIPTION_REQUIRED');
    expect(mockedCreateLog).not.toHaveBeenCalled();
    expect(mockedDeliver).not.toHaveBeenCalled();
  });
});
