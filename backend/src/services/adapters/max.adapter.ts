import { env } from '../../config/env.js';
import type { AdapterMessage } from './types.js';

function apiUrl(path: string): string {
  return `${env.MAX_API_BASE.replace(/\/+$/, '')}${path}`;
}

function tokenQuery(): string {
  return `access_token=${encodeURIComponent(env.MAX_BOT_TOKEN)}`;
}

function ensureConfigured(): void {
  if (!env.MAX_BOT_TOKEN) {
    throw new Error('MAX_BOT_TOKEN не задан');
  }
}

async function readMaxJson(res: Response): Promise<Record<string, unknown> | null> {
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const detail =
      data &&
      typeof data === 'object' &&
      typeof (data as Record<string, unknown>).error === 'string'
        ? String((data as Record<string, unknown>).error)
        : '';
    throw new Error(`MAX API: ${detail || `HTTP ${res.status}`}`);
  }
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
}

async function uploadPhoto(photo: NonNullable<AdapterMessage['photo']>): Promise<string> {
  const initRes = await fetch(`${apiUrl('/uploads')}?${tokenQuery()}&type=image`, {
    method: 'POST',
  });
  const init = await readMaxJson(initRes);
  const uploadUrl = typeof init?.url === 'string' ? init.url : null;
  if (!uploadUrl) {
    throw new Error('MAX API: не получен URL загрузки фото');
  }

  const form = new FormData();
  form.append(
    'file',
    new Blob([Uint8Array.from(photo.buffer)], { type: photo.mimetype }),
    photo.originalName || 'photo',
  );
  const uploadRes = await fetch(uploadUrl, { method: 'POST', body: form });
  const uploaded = await readMaxJson(uploadRes);
  const token = typeof uploaded?.token === 'string' ? uploaded.token : null;
  if (!token) {
    throw new Error('MAX API: некорректный ответ загрузки фото');
  }
  return token;
}

/** T4.4: отправка текста и фото (через /uploads) через MAX Bot API. */
export async function sendMaxMessage(chatId: string, message: AdapterMessage): Promise<void> {
  ensureConfigured();

  const body: Record<string, unknown> = { text: message.text };

  if (message.photo) {
    const attachmentToken = await uploadPhoto(message.photo);
    body.attachments = [{ type: 'image', payload: { token: attachmentToken } }];
  }

  if (message.messageLogId) {
    body.keyboard = {
      inline: true,
      buttons: [
        [
          {
            type: 'callback',
            text: 'Заблокировать отправителя',
            payload: `block_sender:${message.messageLogId}`,
          },
        ],
      ],
    };
  }

  const res = await fetch(
    `${apiUrl('/messages')}?${tokenQuery()}&chat_id=${encodeURIComponent(chatId)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  await readMaxJson(res);
}

/** Ответ на нажатие callback-кнопки MAX. */
export async function answerMaxCallback(callbackId: string, text: string): Promise<void> {
  ensureConfigured();
  const res = await fetch(
    `${apiUrl('/answers')}?callback_id=${encodeURIComponent(callbackId)}&${tokenQuery()}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notification: text }),
    },
  );
  await readMaxJson(res);
}
