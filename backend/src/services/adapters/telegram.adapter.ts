import { env } from '../../config/env.js';
import type { AdapterMessage } from './types.js';

function apiUrl(method: string): string {
  const base = env.TELEGRAM_API_BASE.replace(/\/+$/, '');
  return `${base}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`;
}

function ensureConfigured(): void {
  if (!env.TELEGRAM_BOT_TOKEN) {
    throw new Error('TELEGRAM_BOT_TOKEN не задан');
  }
}

async function assertTelegramOk(res: Response): Promise<void> {
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  if (!res.ok || record?.ok === false) {
    const description = typeof record?.description === 'string' ? record.description : '';
    throw new Error(`Telegram API: ${description || `HTTP ${res.status}`}`);
  }
}

function buildInlineKeyboard(messageLogId?: string) {
  if (!messageLogId) return undefined;
  return {
    inline_keyboard: [
      [
        {
          text: 'Заблокировать отправителя',
          callback_data: `block_sender:${messageLogId}`,
        },
      ],
    ],
  };
}

/** T4.2: отправка текста или фото (с подписью) через Telegram Bot API. */
export async function sendTelegramMessage(chatId: string, message: AdapterMessage): Promise<void> {
  ensureConfigured();
  const keyboard = buildInlineKeyboard(message.messageLogId);

  if (message.photo) {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', message.text);
    form.append(
      'photo',
      new Blob([Uint8Array.from(message.photo.buffer)], { type: message.photo.mimetype }),
      message.photo.originalName || 'photo',
    );
    if (keyboard) {
      form.append('reply_markup', JSON.stringify(keyboard));
    }

    const res = await fetch(apiUrl('sendPhoto'), { method: 'POST', body: form });
    await assertTelegramOk(res);
    return;
  }

  const res = await fetch(apiUrl('sendMessage'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: message.text,
      ...(keyboard ? { reply_markup: keyboard } : {}),
    }),
  });
  await assertTelegramOk(res);
}

/** Ответ на нажатие inline-кнопки (Telegram требует answerCallbackQuery). */
export async function answerTelegramCallback(callbackQueryId: string, text: string): Promise<void> {
  ensureConfigured();
  const res = await fetch(apiUrl('answerCallbackQuery'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
  });
  await assertTelegramOk(res);
}
