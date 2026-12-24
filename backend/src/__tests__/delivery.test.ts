import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/messenger-binding.repository.js', () => ({
  findPrimaryBindingForQr: vi.fn(),
  findUserIdByPlatformChat: vi.fn(),
}));

vi.mock('../services/adapters/index.js', () => ({
  sendMessengerMessage: vi.fn(),
  answerMessengerCallback: vi.fn(),
}));

import { findPrimaryBindingForQr } from '../repositories/messenger-binding.repository.js';
import { sendMessengerMessage } from '../services/adapters/index.js';
import { deliverMessage } from '../services/delivery.service.js';

const mockedFindBinding = vi.mocked(findPrimaryBindingForQr);
const mockedSend = vi.mocked(sendMessengerMessage);

const QR_ID = '11111111-1111-4111-8111-111111111111';
const LOG_ID = '99999999-9999-4999-8999-999999999999';

const baseMessage = {
  qrCodeId: QR_ID,
  text: 'Ваша машина мешает выезду',
  fingerprint: 'fp-1',
  senderIp: '203.0.113.10',
  messageLogId: LOG_ID,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedSend.mockResolvedValue();
});

describe('deliverMessage (T4.2–T4.4)', () => {
  it('отправляет сообщение через адаптер основной привязки и возвращает deliveredTo', async () => {
    mockedFindBinding.mockResolvedValue({
      platform: 'TELEGRAM',
      chatId: '12345',
      username: 'owner',
    });

    const photo = {
      buffer: Buffer.from([1, 2, 3]),
      mimetype: 'image/jpeg',
      size: 3,
      originalName: 'photo.jpg',
    };
    const result = await deliverMessage({ ...baseMessage, photo });

    expect(result).toEqual({ deliveredTo: 'TELEGRAM' });
    expect(mockedSend).toHaveBeenCalledWith('TELEGRAM', '12345', {
      text: baseMessage.text,
      photo,
      messageLogId: LOG_ID,
    });
  });

  it('поддерживает VK и MAX', async () => {
    for (const platform of ['VK', 'MAX'] as const) {
      mockedFindBinding.mockResolvedValueOnce({ platform, chatId: '777', username: null });
      await expect(deliverMessage(baseMessage)).resolves.toEqual({ deliveredTo: platform });
      expect(mockedSend).toHaveBeenLastCalledWith(platform, '777', {
        text: baseMessage.text,
        messageLogId: LOG_ID,
      });
    }
  });

  it('без привязки возвращает 409 NO_MESSENGER_BINDING', async () => {
    mockedFindBinding.mockResolvedValue(null);

    await expect(deliverMessage(baseMessage)).rejects.toMatchObject({
      statusCode: 409,
      code: 'NO_MESSENGER_BINDING',
    });
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it('ошибка адаптера превращается в 502 DELIVERY_FAILED', async () => {
    mockedFindBinding.mockResolvedValue({
      platform: 'MAX',
      chatId: '777',
      username: null,
    });
    mockedSend.mockRejectedValueOnce(new Error('MAX API: 500'));

    await expect(deliverMessage(baseMessage)).rejects.toMatchObject({
      statusCode: 502,
      code: 'DELIVERY_FAILED',
    });
  });

  it('WHATSAPP пока не поддерживается и возвращает 502 DELIVERY_FAILED', async () => {
    mockedFindBinding.mockResolvedValue({
      platform: 'WHATSAPP',
      chatId: '777',
      username: null,
    });

    await expect(deliverMessage(baseMessage)).rejects.toMatchObject({
      statusCode: 502,
      code: 'DELIVERY_FAILED',
    });
    expect(mockedSend).not.toHaveBeenCalled();
  });
});
