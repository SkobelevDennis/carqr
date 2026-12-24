import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { answerMaxCallback, sendMaxMessage } from '../services/adapters/max.adapter.js';
import {
  answerTelegramCallback,
  sendTelegramMessage,
} from '../services/adapters/telegram.adapter.js';
import { answerVkCallback, sendVkMessage } from '../services/adapters/vk.adapter.js';

const photo = {
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
  mimetype: 'image/jpeg',
  size: 4,
  originalName: 'photo.jpg',
};

const LOG_ID = '99999999-9999-4999-8999-999999999999';

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Telegram adapter (T4.2)', () => {
  it('отправляет текст через sendMessage с inline-кнопкой block_sender', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, result: {} }));

    await sendTelegramMessage('12345', {
      text: 'Ваша машина мешает выезду',
      messageLogId: LOG_ID,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://telegram.test/bottest-telegram-token/sendMessage');
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.chat_id).toBe('12345');
    expect(body.text).toBe('Ваша машина мешает выезду');
    expect(body.reply_markup).toEqual({
      inline_keyboard: [
        [
          {
            text: 'Заблокировать отправителя',
            callback_data: `block_sender:${LOG_ID}`,
          },
        ],
      ],
    });
  });

  it('отправляет фото через sendPhoto multipart-формой с подписью', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, result: {} }));

    await sendTelegramMessage('12345', {
      text: 'Фото под дворником',
      photo,
      messageLogId: LOG_ID,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://telegram.test/bottest-telegram-token/sendPhoto');
    const form = init.body as FormData;
    expect(form.get('chat_id')).toBe('12345');
    expect(form.get('caption')).toBe('Фото под дворником');
    expect(form.get('reply_markup')).toContain(`block_sender:${LOG_ID}`);
    const uploaded = form.get('photo');
    expect(uploaded).toBeInstanceOf(Blob);
    expect((uploaded as Blob).size).toBe(photo.size);
  });

  it('ошибка Telegram API (ok:false) приводит к исключению', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ ok: false, description: 'Bad Request: chat not found' }, 400),
    );

    await expect(sendTelegramMessage('bad', { text: 'Привет' })).rejects.toThrow(/chat not found/);
  });

  it('отвечает на callback через answerCallbackQuery', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, result: true }));

    await answerTelegramCallback('cb-1', 'Отправитель заблокирован');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://telegram.test/bottest-telegram-token/answerCallbackQuery');
    expect(JSON.parse(String(init.body))).toEqual({
      callback_query_id: 'cb-1',
      text: 'Отправитель заблокирован',
    });
  });
});

describe('VK adapter (T4.3)', () => {
  it('отправляет текст через messages.send с keyboard', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ response: 1 }));

    await sendVkMessage('2000000001', {
      text: 'Ваша машина мешает выезду',
      messageLogId: LOG_ID,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://vk.test/method/messages.send');
    expect(init.method).toBe('POST');
    const body = init.body as URLSearchParams;
    expect(body.get('access_token')).toBe('test-vk-token');
    expect(body.get('v')).toBe('5.199');
    expect(body.get('peer_id')).toBe('2000000001');
    expect(body.get('message')).toBe('Ваша машина мешает выезду');
    expect(body.get('random_id')).toBeTruthy();
    const keyboard = JSON.parse(String(body.get('keyboard'))) as {
      buttons: Array<Array<{ action: { payload: string } }>>;
    };
    expect(keyboard.buttons[0]?.[0]?.action.payload).toBe(`block_sender:${LOG_ID}`);
  });

  it('загружает фото и отправляет вложение через messages.send', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ response: { upload_url: 'http://upload.vk.test/upload' } }),
      )
      .mockResolvedValueOnce(jsonResponse({ server: 123, photo: 'photo-str', hash: 'hash-str' }))
      .mockResolvedValueOnce(jsonResponse({ response: [{ id: 456, owner_id: -789 }] }))
      .mockResolvedValueOnce(jsonResponse({ response: 2 }));

    await sendVkMessage('2000000001', { text: 'Фото', photo });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://vk.test/method/photos.getMessagesUploadServer',
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://upload.vk.test/upload');
    expect(fetchMock.mock.calls[2]?.[0]).toBe('http://vk.test/method/photos.saveMessagesPhoto');
    expect(fetchMock.mock.calls[3]?.[0]).toBe('http://vk.test/method/messages.send');

    const uploadForm = (fetchMock.mock.calls[1]?.[1] as RequestInit).body as FormData;
    expect(uploadForm.get('photo')).toBeInstanceOf(Blob);

    const saveBody = (fetchMock.mock.calls[2]?.[1] as RequestInit).body as URLSearchParams;
    expect(saveBody.get('server')).toBe('123');
    expect(saveBody.get('photo')).toBe('photo-str');
    expect(saveBody.get('hash')).toBe('hash-str');

    const sendBody = (fetchMock.mock.calls[3]?.[1] as RequestInit).body as URLSearchParams;
    expect(sendBody.get('attachment')).toBe('photo-789_456');
  });

  it('ошибка VK API (error.error_msg) приводит к исключению', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { error_msg: 'Invalid access_token', error_code: 5 } }),
    );

    await expect(sendVkMessage('1', { text: 'Привет' })).rejects.toThrow(/Invalid access_token/);
  });

  it('отвечает на message_event через sendMessageEventAnswer', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ response: 1 }));

    await answerVkCallback(
      { eventId: 'ev-1', userId: '555', peerId: '2000000001' },
      'Отправитель заблокирован',
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://vk.test/method/messages.sendMessageEventAnswer');
    const body = init.body as URLSearchParams;
    expect(body.get('event_id')).toBe('ev-1');
    expect(body.get('user_id')).toBe('555');
    expect(body.get('peer_id')).toBe('2000000001');
    expect(JSON.parse(String(body.get('event_data')))).toEqual({
      type: 'show_snackbar',
      text: 'Отправитель заблокирован',
    });
  });
});

describe('MAX adapter (T4.4)', () => {
  it('отправляет текст через /messages с keyboard', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: { body: { mid: 'm1' } } }));

    await sendMaxMessage('12345', {
      text: 'Ваша машина мешает выезду',
      messageLogId: LOG_ID,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://max.test/messages?access_token=test-max-token&chat_id=12345');
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.text).toBe('Ваша машина мешает выезду');
    expect(body.keyboard).toEqual({
      inline: true,
      buttons: [
        [
          {
            type: 'callback',
            text: 'Заблокировать отправителя',
            payload: `block_sender:${LOG_ID}`,
          },
        ],
      ],
    });
  });

  it('загружает фото через /uploads и отправляет вложение', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ url: 'http://upload.max.test/file' }))
      .mockResolvedValueOnce(jsonResponse({ token: 'file-token' }))
      .mockResolvedValueOnce(jsonResponse({ message: {} }));

    await sendMaxMessage('12345', { text: 'Фото', photo });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://max.test/uploads?access_token=test-max-token&type=image',
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://upload.max.test/file');
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      'http://max.test/messages?access_token=test-max-token&chat_id=12345',
    );

    const uploadForm = (fetchMock.mock.calls[1]?.[1] as RequestInit).body as FormData;
    expect(uploadForm.get('file')).toBeInstanceOf(Blob);

    const messageBody = JSON.parse(
      String((fetchMock.mock.calls[2]?.[1] as RequestInit).body),
    ) as Record<string, unknown>;
    expect(messageBody.attachments).toEqual([{ type: 'image', payload: { token: 'file-token' } }]);
  });

  it('ошибка MAX API приводит к исключению', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'chat not found' }, 400));

    await expect(sendMaxMessage('bad', { text: 'Привет' })).rejects.toThrow(/chat not found/);
  });

  it('отвечает на callback через /answers', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: true }));

    await answerMaxCallback('cb 1', 'Отправитель заблокирован');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://max.test/answers?callback_id=cb%201&access_token=test-max-token');
    expect(JSON.parse(String(init.body))).toEqual({ notification: 'Отправитель заблокирован' });
  });
});
