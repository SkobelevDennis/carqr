import { randomInt } from 'node:crypto';
import { env } from '../../config/env.js';
import type { AdapterMessage, CallbackTarget, OutgoingPhoto } from './types.js';

const VK_API_VERSION = '5.199';

function apiUrl(method: string): string {
  return `${env.VK_API_BASE.replace(/\/+$/, '')}/${method}`;
}

function ensureConfigured(): void {
  if (!env.VK_GROUP_TOKEN) {
    throw new Error('VK_GROUP_TOKEN не задан');
  }
}

function extractVkError(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const error = (data as Record<string, unknown>).error;
  if (!error || typeof error !== 'object') return null;
  const message = (error as Record<string, unknown>).error_msg;
  return typeof message === 'string' ? message : 'Неизвестная ошибка VK API';
}

async function vkApi<T>(method: string, params: Record<string, string | number>): Promise<T> {
  ensureConfigured();
  const body = new URLSearchParams();
  body.set('access_token', env.VK_GROUP_TOKEN);
  body.set('v', VK_API_VERSION);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) body.set(key, String(value));
  }

  const res = await fetch(apiUrl(method), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  const apiError = extractVkError(data);
  if (!res.ok || apiError) {
    throw new Error(`VK API: ${apiError || `HTTP ${res.status}`}`);
  }

  return (data as { response: T } | null)?.response as T;
}

async function uploadPhoto(peerId: string, photo: OutgoingPhoto): Promise<string> {
  const serverInfo = await vkApi<{ upload_url?: string }>('photos.getMessagesUploadServer', {
    peer_id: peerId,
  });
  if (!serverInfo?.upload_url) {
    throw new Error('VK API: не получен upload_url для фото');
  }

  const form = new FormData();
  form.append(
    'photo',
    new Blob([Uint8Array.from(photo.buffer)], { type: photo.mimetype }),
    photo.originalName || 'photo',
  );
  const uploadRes = await fetch(serverInfo.upload_url, { method: 'POST', body: form });
  if (!uploadRes.ok) {
    throw new Error(`VK upload: HTTP ${uploadRes.status}`);
  }

  const uploaded = (await uploadRes.json().catch(() => null)) as {
    server?: number;
    photo?: string;
    hash?: string;
  } | null;
  if (
    uploaded?.server === undefined ||
    typeof uploaded.photo !== 'string' ||
    typeof uploaded.hash !== 'string'
  ) {
    throw new Error('VK upload: некорректный ответ загрузки фото');
  }

  const saved = await vkApi<Array<{ id: number; owner_id: number }>>('photos.saveMessagesPhoto', {
    server: uploaded.server,
    photo: uploaded.photo,
    hash: uploaded.hash,
  });
  const attachment = saved?.[0];
  if (!attachment) {
    throw new Error('VK API: не удалось сохранить фото');
  }

  return `photo${attachment.owner_id}_${attachment.id}`;
}

/** T4.3: отправка текста и фото (через загрузку во VK) в сообщения сообщества. */
export async function sendVkMessage(chatId: string, message: AdapterMessage): Promise<void> {
  ensureConfigured();

  const params: Record<string, string | number> = {
    peer_id: chatId,
    message: message.text,
    random_id: randomInt(1, 2_147_483_647),
  };

  if (message.photo) {
    params.attachment = await uploadPhoto(chatId, message.photo);
  }

  if (message.messageLogId) {
    params.keyboard = JSON.stringify({
      inline: true,
      buttons: [
        [
          {
            action: {
              type: 'callback',
              label: 'Заблокировать отправителя',
              payload: `block_sender:${message.messageLogId}`,
            },
          },
        ],
      ],
    });
  }

  await vkApi('messages.send', params);
}

/** Ответ на нажатие callback-кнопки VK (snackbar). */
export async function answerVkCallback(target: CallbackTarget, text: string): Promise<void> {
  if (!target.eventId || !target.userId || !target.peerId) {
    return;
  }
  await vkApi('messages.sendMessageEventAnswer', {
    event_id: target.eventId,
    user_id: target.userId,
    peer_id: target.peerId,
    event_data: JSON.stringify({ type: 'show_snackbar', text }),
  });
}
