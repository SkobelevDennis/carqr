import { Router } from 'express';
import { env } from '../config/env.js';
import { HttpError } from '../lib/http-error.js';
import { logger } from '../lib/logger.js';
import { extractStartToken, isRecord, parseBlockSenderPayload } from '../lib/webhook-payload.js';
import { verifyWebhookSecret } from '../lib/webhook-secret.js';
import {
  answerBlockCallback,
  handleBlockSenderCallback,
  handleStartBinding,
} from '../services/webhook.service.js';

export const webhooksRouter: Router = Router();

function asString(value: unknown): string | null {
  if (typeof value === 'string') return value.length > 0 ? value : null;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function recordField(record: Record<string, unknown> | null, key: string) {
  const value = record?.[key];
  return isRecord(value) ? value : null;
}

function ensureWebhookSecret(provided: string | null | undefined, expected: string): void {
  if (!verifyWebhookSecret(provided, expected)) {
    throw new HttpError(403, 'INVALID_WEBHOOK_SECRET', 'Неверный или отсутствующий секрет вебхука');
  }
}

// ---------------------------------------------------------------------------
// T4.5: Telegram Bot API webhook
// ---------------------------------------------------------------------------

webhooksRouter.post('/webhooks/telegram', async (req, res) => {
  ensureWebhookSecret(
    headerValue(req.headers['x-telegram-bot-api-secret-token']),
    env.TELEGRAM_WEBHOOK_SECRET,
  );

  if (!isRecord(req.body)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Ожидается JSON-объект обновления Telegram');
  }

  const message = recordField(req.body, 'message');
  if (message) {
    const token = extractStartToken(message.text);
    if (token) {
      const chat = recordField(message, 'chat');
      const from = recordField(message, 'from');
      const chatId = asString(chat?.id) ?? asString(from?.id);
      if (chatId) {
        await handleStartBinding('TELEGRAM', token, {
          chatId,
          username: asString(chat?.username) ?? asString(from?.username),
        });
      }
    }
  }

  const callback = recordField(req.body, 'callback_query');
  if (callback) {
    const payload = parseBlockSenderPayload(callback.data);
    if (payload.recognized) {
      const callbackMessage = recordField(callback, 'message');
      const callbackChat = recordField(callbackMessage, 'chat');
      const callbackFrom = recordField(callback, 'from');
      const presserChatId = asString(callbackChat?.id) ?? asString(callbackFrom?.id) ?? '';
      const blocked = payload.messageLogId
        ? await handleBlockSenderCallback('TELEGRAM', presserChatId, payload.messageLogId)
        : false;
      const callbackId = asString(callback.id);
      if (callbackId) {
        await answerBlockCallback('TELEGRAM', { callbackId }, blocked);
      }
    }
  }

  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// T4.6: VK Callback API webhook
// ---------------------------------------------------------------------------

webhooksRouter.post('/webhooks/vk', async (req, res) => {
  if (!isRecord(req.body)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Ожидается JSON-объект события VK');
  }

  ensureWebhookSecret(asString(req.body.secret), env.VK_WEBHOOK_SECRET);

  const type = asString(req.body.type);
  if (type === 'confirmation') {
    res.type('text/plain').send(env.VK_CONFIRMATION_CODE);
    return;
  }

  const object = recordField(req.body, 'object') ?? {};

  if (type === 'message_new') {
    // VK Callback API v5.199: object.message; старый формат: поля прямо в object.
    const message = recordField(object, 'message') ?? object;
    const token = extractStartToken(message.text);
    if (token) {
      const chatId =
        asString(message.peer_id) ?? asString(message.from_id) ?? asString(message.user_id);
      if (chatId) {
        await handleStartBinding('VK', token, {
          chatId,
          username: asString(message.username),
        });
      }
    }
  } else if (type === 'message_event') {
    const payload = parseBlockSenderPayload(object.payload);
    if (payload.recognized) {
      const presserChatId = asString(object.peer_id) ?? asString(object.user_id) ?? '';
      const blocked = payload.messageLogId
        ? await handleBlockSenderCallback('VK', presserChatId, payload.messageLogId)
        : false;
      const userId = asString(object.user_id);
      const peerId = asString(object.peer_id) ?? userId;
      const eventId = asString(object.event_id);
      if (eventId && userId && peerId) {
        await answerBlockCallback('VK', { eventId, userId, peerId }, blocked);
      }
    }
  }

  res.type('text/plain').send('ok');
});

// ---------------------------------------------------------------------------
// T4.6: MAX Bot API webhook
// ---------------------------------------------------------------------------

webhooksRouter.post('/webhooks/max', async (req, res) => {
  if (!isRecord(req.body)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Ожидается JSON-объект обновления MAX');
  }

  const providedSecret =
    headerValue(req.headers['x-max-bot-api-secret-token']) ??
    headerValue(req.headers['x-webhook-secret']) ??
    asString(req.body.secret);
  ensureWebhookSecret(providedSecret, env.MAX_WEBHOOK_SECRET);

  const updateType = asString(req.body.update_type);

  if (updateType === 'message_created') {
    const message = recordField(req.body, 'message');
    const body = recordField(message, 'body');
    const token = extractStartToken(body?.text);
    if (token) {
      const recipient = recordField(message, 'recipient');
      const sender = recordField(message, 'sender');
      const chatId =
        asString(recipient?.chat_id) ?? asString(recipient?.user_id) ?? asString(sender?.user_id);
      if (chatId) {
        await handleStartBinding('MAX', token, {
          chatId,
          username: asString(sender?.username),
        });
      }
    }
  } else if (updateType === 'bot_started') {
    // Deep link MAX может приходить в payload как `lnk_*` или `/start lnk_*`.
    const rawPayload = asString(req.body.payload);
    const message = recordField(req.body, 'message');
    const messageBody = recordField(message, 'body');
    const rawCandidate = rawPayload ?? asString(messageBody?.text);
    let token = extractStartToken(rawCandidate);
    if (!token && rawCandidate && !/\s/.test(rawCandidate.trim())) {
      const candidate = rawCandidate.trim();
      if (candidate.length > 0 && candidate.length <= 64) token = candidate;
    }
    if (token) {
      const user = recordField(req.body, 'user');
      const recipient = recordField(message, 'recipient');
      const sender = recordField(message, 'sender');
      const chatId =
        asString(req.body.chat_id) ??
        asString(recipient?.chat_id) ??
        asString(recipient?.user_id) ??
        asString(user?.user_id) ??
        asString(req.body.user_id) ??
        asString(sender?.user_id);
      if (chatId) {
        await handleStartBinding('MAX', token, {
          chatId,
          username: asString(user?.username) ?? asString(sender?.username),
        });
      }
    }
  } else if (updateType === 'message_callback') {
    const callback = recordField(req.body, 'callback');
    const payload = parseBlockSenderPayload(callback?.payload ?? callback?.data);
    if (payload.recognized) {
      const message = recordField(req.body, 'message');
      const recipient = recordField(message, 'recipient');
      const sender = recordField(message, 'sender');
      const user = recordField(callback, 'user');
      const presserChatId =
        asString(recipient?.chat_id) ??
        asString(recipient?.user_id) ??
        asString(user?.user_id) ??
        asString(sender?.user_id) ??
        '';
      const blocked = payload.messageLogId
        ? await handleBlockSenderCallback('MAX', presserChatId, payload.messageLogId)
        : false;
      const callbackId = asString(callback?.callback_id) ?? asString(callback?.id);
      if (callbackId) {
        await answerBlockCallback('MAX', { callbackId }, blocked);
      }
    }
  } else {
    logger.debug({ updateType }, 'MAX webhook: неизвестный тип обновления, пропущено');
  }

  res.json({ ok: true });
});
