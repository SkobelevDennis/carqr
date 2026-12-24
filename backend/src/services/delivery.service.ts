import { HttpError } from '../lib/http-error.js';
import { logger } from '../lib/logger.js';
import {
  findPrimaryBindingForQr,
  type MessengerPlatform,
} from '../repositories/messenger-binding.repository.js';
import { sendMessengerMessage } from './adapters/index.js';
import type { OutgoingPhoto } from './adapters/types.js';

export type { OutgoingPhoto };

export interface OutgoingMessage {
  qrCodeId: string;
  text: string;
  photo?: OutgoingPhoto;
  fingerprint?: string;
  senderIp: string;
  /** id записи messages_log — для inline-кнопки block_sender. */
  messageLogId?: string;
}

export interface DeliveryResult {
  deliveredTo: MessengerPlatform;
}

/**
 * T2.8 + T4.2–T4.4: доставка сообщения владельцу через адаптер его основной
 * привязки. Буфер фото передаётся в API мессенджера и не сохраняется на диск.
 */
export async function deliverMessage(message: OutgoingMessage): Promise<DeliveryResult> {
  const binding = await findPrimaryBindingForQr(message.qrCodeId);
  if (!binding) {
    throw new HttpError(
      409,
      'NO_MESSENGER_BINDING',
      'Владелец таблички ещё не подключил мессенджер для получения уведомлений',
    );
  }

  if (binding.platform === 'WHATSAPP') {
    throw new HttpError(502, 'DELIVERY_FAILED', 'Мессенджер WHATSAPP пока не поддерживается');
  }

  try {
    await sendMessengerMessage(binding.platform, binding.chatId, {
      text: message.text,
      ...(message.photo ? { photo: message.photo } : {}),
      ...(message.messageLogId ? { messageLogId: message.messageLogId } : {}),
    });
  } catch (err) {
    logger.error(
      {
        err,
        qrCodeId: message.qrCodeId,
        platform: binding.platform,
      },
      'Не удалось доставить сообщение в мессенджер',
    );
    throw new HttpError(
      502,
      'DELIVERY_FAILED',
      `Не удалось доставить сообщение через ${binding.platform}`,
    );
  }

  logger.info(
    {
      qrCodeId: message.qrCodeId,
      platform: binding.platform,
      hasPhoto: Boolean(message.photo),
      photoBytes: message.photo?.size,
      textLength: message.text.length,
      messageLogId: message.messageLogId,
    },
    'Сообщение доставлено в мессенджер',
  );

  return { deliveredTo: binding.platform };
}
