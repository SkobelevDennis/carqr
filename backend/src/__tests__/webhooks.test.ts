import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/bot-link.repository.js', () => ({
  createLinkToken: vi.fn(),
  consumeLinkToken: vi.fn(),
}));

vi.mock('../repositories/messenger-binding.repository.js', () => ({
  findPrimaryBindingForQr: vi.fn(),
  findUserIdByPlatformChat: vi.fn(),
}));

vi.mock('../repositories/messages.repository.js', () => ({
  listMessagesByQrId: vi.fn(),
  createMessageLog: vi.fn(),
  deleteMessageLog: vi.fn(),
  isSenderBlocked: vi.fn(),
  markSenderBlocked: vi.fn(),
}));

vi.mock('../services/adapters/index.js', () => ({
  sendMessengerMessage: vi.fn(),
  answerMessengerCallback: vi.fn(),
}));

import { createApp } from '../app.js';
import { consumeLinkToken } from '../repositories/bot-link.repository.js';
import { findUserIdByPlatformChat } from '../repositories/messenger-binding.repository.js';
import { markSenderBlocked } from '../repositories/messages.repository.js';
import { answerMessengerCallback, sendMessengerMessage } from '../services/adapters/index.js';
import { LINK_REJECTED_TEXT, WELCOME_TEXT } from '../services/webhook.service.js';

const app = createApp();
const mockedConsume = vi.mocked(consumeLinkToken);
const mockedFindOwner = vi.mocked(findUserIdByPlatformChat);
const mockedMarkBlocked = vi.mocked(markSenderBlocked);
const mockedSend = vi.mocked(sendMessengerMessage);
const mockedAnswer = vi.mocked(answerMessengerCallback);

const USER_ID = '11111111-1111-4111-8111-111111111111';
const LOG_ID = '33333333-3333-4333-8333-333333333333';
const LINK_TOKEN = 'lnk_0123456789abcdef0123456789abcdef';

const TG_SECRET = 'test-telegram-webhook-secret';
const VK_SECRET = 'test-vk-webhook-secret';
const MAX_SECRET = 'test-max-webhook-secret';

beforeEach(() => {
  vi.clearAllMocks();
  mockedConsume.mockResolvedValue({ status: 'ok', userId: USER_ID, bindingId: 'binding-1' });
  mockedFindOwner.mockResolvedValue(USER_ID);
  mockedMarkBlocked.mockResolvedValue(true);
  mockedSend.mockResolvedValue();
  mockedAnswer.mockResolvedValue();
});

// ---------------------------------------------------------------------------
// Telegram
// ---------------------------------------------------------------------------

describe('POST /api/webhooks/telegram', () => {
  it('без корректного секрета возвращает 403 INVALID_WEBHOOK_SECRET', async () => {
    const missing = await request(app)
      .post('/api/webhooks/telegram')
      .send({ message: { text: `/start ${LINK_TOKEN}`, chat: { id: 1 } } });
    expect(missing.status).toBe(403);
    expect(missing.body.error).toBe('INVALID_WEBHOOK_SECRET');

    const wrong = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'wrong')
      .send({ message: { text: `/start ${LINK_TOKEN}`, chat: { id: 1 } } });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error).toBe('INVALID_WEBHOOK_SECRET');
    expect(mockedConsume).not.toHaveBeenCalled();
  });

  it('/start <token> привязывает чат, отправляет приветствие и возвращает 200 { ok: true }', async () => {
    const res = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
      .send({
        update_id: 1,
        message: {
          text: `/start ${LINK_TOKEN}`,
          chat: { id: 123456789, username: 'driver_owner' },
          from: { id: 123456789, username: 'fallback_name' },
        },
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(mockedConsume).toHaveBeenCalledWith(LINK_TOKEN, 'TELEGRAM', {
      chatId: '123456789',
      username: 'driver_owner',
    });
    expect(mockedSend).toHaveBeenCalledWith('TELEGRAM', '123456789', { text: WELCOME_TEXT });
  });

  it('поддерживает /start@bot <token>', async () => {
    const res = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
      .send({
        message: { text: `/start@test_bot ${LINK_TOKEN}`, chat: { id: '42' } },
      });

    expect(res.status).toBe(200);
    expect(mockedConsume).toHaveBeenCalledWith(LINK_TOKEN, 'TELEGRAM', {
      chatId: '42',
      username: null,
    });
  });

  it('истёкший/неизвестный токен отклоняется с текстом-подсказкой', async () => {
    mockedConsume.mockResolvedValueOnce({ status: 'expired' });

    const res = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
      .send({ message: { text: `/start ${LINK_TOKEN}`, chat: { id: 99 } } });

    expect(res.status).toBe(200);
    expect(mockedSend).toHaveBeenCalledWith('TELEGRAM', '99', { text: LINK_REJECTED_TEXT });
  });

  it('игнорирует обычные сообщения без /start', async () => {
    const res = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
      .send({ message: { text: 'Привет', chat: { id: 77 } } });

    expect(res.status).toBe(200);
    expect(mockedConsume).not.toHaveBeenCalled();
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it('нажатие block_sender:{id} блокирует отправителя для владельца QR', async () => {
    const res = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
      .send({
        callback_query: {
          id: 'cb-1',
          data: `block_sender:${LOG_ID}`,
          from: { id: 777 },
          message: { chat: { id: 777 } },
        },
      });

    expect(res.status).toBe(200);
    expect(mockedFindOwner).toHaveBeenCalledWith('TELEGRAM', '777');
    expect(mockedMarkBlocked).toHaveBeenCalledWith(LOG_ID, USER_ID);
    expect(mockedAnswer).toHaveBeenCalledWith(
      'TELEGRAM',
      { callbackId: 'cb-1' },
      'Отправитель заблокирован',
    );
  });

  it('если запись не принадлежит нажавшему — отвечает отказом, не блокируя', async () => {
    mockedMarkBlocked.mockResolvedValueOnce(false);

    const res = await request(app)
      .post('/api/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
      .send({
        callback_query: {
          id: 'cb-2',
          data: `block_sender:${LOG_ID}`,
          from: { id: 888 },
          message: { chat: { id: 888 } },
        },
      });

    expect(res.status).toBe(200);
    expect(mockedAnswer).toHaveBeenCalledWith(
      'TELEGRAM',
      { callbackId: 'cb-2' },
      'Не удалось заблокировать отправителя',
    );
  });

  it('игнорирует неизвестные callback-кнопки и битый UUID', async () => {
    for (const data of ['other_action', 'block_sender:not-a-uuid']) {
      await request(app)
        .post('/api/webhooks/telegram')
        .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
        .send({ callback_query: { id: 'cb-3', data, message: { chat: { id: 1 } } } });
    }

    expect(mockedMarkBlocked).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// VK
// ---------------------------------------------------------------------------

describe('POST /api/webhooks/vk', () => {
  it('без корректного secret в теле возвращает 403 INVALID_WEBHOOK_SECRET', async () => {
    const missing = await request(app).post('/api/webhooks/vk').send({ type: 'confirmation' });
    expect(missing.status).toBe(403);
    expect(missing.body.error).toBe('INVALID_WEBHOOK_SECRET');

    const wrong = await request(app)
      .post('/api/webhooks/vk')
      .send({ type: 'confirmation', secret: 'wrong' });
    expect(wrong.status).toBe(403);
  });

  it('на confirmation возвращает код подтверждения простым текстом', async () => {
    const res = await request(app)
      .post('/api/webhooks/vk')
      .send({ type: 'confirmation', secret: VK_SECRET });

    expect(res.status).toBe(200);
    expect(res.text).toBe('test-confirmation-code');
  });

  it('message_new (новый формат object.message) с /start привязывает peer_id', async () => {
    const res = await request(app)
      .post('/api/webhooks/vk')
      .send({
        type: 'message_new',
        secret: VK_SECRET,
        object: {
          message: {
            text: `/start ${LINK_TOKEN}`,
            peer_id: 2000000001,
            from_id: 555,
          },
        },
      });

    expect(res.status).toBe(200);
    expect(res.text).toBe('ok');
    expect(mockedConsume).toHaveBeenCalledWith(LINK_TOKEN, 'VK', {
      chatId: '2000000001',
      username: null,
    });
    expect(mockedSend).toHaveBeenCalledWith('VK', '2000000001', { text: WELCOME_TEXT });
  });

  it('message_new в старом формате (поля прямо в object) тоже поддерживается', async () => {
    const res = await request(app)
      .post('/api/webhooks/vk')
      .send({
        type: 'message_new',
        secret: VK_SECRET,
        object: { text: `/start ${LINK_TOKEN}`, from_id: 556, peer_id: 556 },
      });

    expect(res.status).toBe(200);
    expect(mockedConsume).toHaveBeenCalledWith(LINK_TOKEN, 'VK', {
      chatId: '556',
      username: null,
    });
  });

  it('message_event с payload block_sender:{id} блокирует и отвечает через callback', async () => {
    const res = await request(app)
      .post('/api/webhooks/vk')
      .send({
        type: 'message_event',
        secret: VK_SECRET,
        object: {
          user_id: 555,
          peer_id: 2000000001,
          event_id: 'ev-1',
          payload: `block_sender:${LOG_ID}`,
        },
      });

    expect(res.status).toBe(200);
    expect(mockedFindOwner).toHaveBeenCalledWith('VK', '2000000001');
    expect(mockedMarkBlocked).toHaveBeenCalledWith(LOG_ID, USER_ID);
    expect(mockedAnswer).toHaveBeenCalledWith(
      'VK',
      { eventId: 'ev-1', userId: '555', peerId: '2000000001' },
      'Отправитель заблокирован',
    );
  });

  it('message_event с JSON payload { command, message_log_id } тоже работает', async () => {
    const res = await request(app)
      .post('/api/webhooks/vk')
      .send({
        type: 'message_event',
        secret: VK_SECRET,
        object: {
          user_id: 555,
          peer_id: 555,
          event_id: 'ev-2',
          payload: { command: 'block_sender', message_log_id: LOG_ID },
        },
      });

    expect(res.status).toBe(200);
    expect(mockedMarkBlocked).toHaveBeenCalledWith(LOG_ID, USER_ID);
  });
});

// ---------------------------------------------------------------------------
// MAX
// ---------------------------------------------------------------------------

describe('POST /api/webhooks/max', () => {
  it('без корректного секрета возвращает 403 INVALID_WEBHOOK_SECRET', async () => {
    const res = await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', 'wrong')
      .send({ update_type: 'message_created' });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('INVALID_WEBHOOK_SECRET');
  });

  it('message_created с /start <token> привязывает чат и шлёт приветствие', async () => {
    const res = await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', MAX_SECRET)
      .send({
        update_type: 'message_created',
        message: {
          sender: { user_id: 321, username: 'max_owner' },
          recipient: { chat_id: 987654 },
          body: { text: `/start ${LINK_TOKEN}` },
        },
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(mockedConsume).toHaveBeenCalledWith(LINK_TOKEN, 'MAX', {
      chatId: '987654',
      username: 'max_owner',
    });
    expect(mockedSend).toHaveBeenCalledWith('MAX', '987654', { text: WELCOME_TEXT });
  });

  it('bot_started с deep-link payload lnk_* привязывает чат', async () => {
    const res = await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', MAX_SECRET)
      .send({
        update_type: 'bot_started',
        chat_id: 444,
        user: { user_id: 444, username: 'max_user' },
        payload: LINK_TOKEN,
      });

    expect(res.status).toBe(200);
    expect(mockedConsume).toHaveBeenCalledWith(LINK_TOKEN, 'MAX', {
      chatId: '444',
      username: 'max_user',
    });
  });

  it('message_callback с block_sender:{id} блокирует и отвечает на callback', async () => {
    const res = await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', MAX_SECRET)
      .send({
        update_type: 'message_callback',
        callback: {
          callback_id: 'max-cb-1',
          payload: `block_sender:${LOG_ID}`,
          user: { user_id: 444 },
        },
        message: { recipient: { chat_id: 444 }, sender: { user_id: 444 } },
      });

    expect(res.status).toBe(200);
    expect(mockedFindOwner).toHaveBeenCalledWith('MAX', '444');
    expect(mockedMarkBlocked).toHaveBeenCalledWith(LOG_ID, USER_ID);
    expect(mockedAnswer).toHaveBeenCalledWith(
      'MAX',
      { callbackId: 'max-cb-1' },
      'Отправитель заблокирован',
    );
  });

  it('неизвестный тип обновления подтверждается 200 без действий', async () => {
    const res = await request(app)
      .post('/api/webhooks/max')
      .set('X-Max-Bot-Api-Secret-Token', MAX_SECRET)
      .send({ update_type: 'bot_added' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(mockedConsume).not.toHaveBeenCalled();
  });
});
