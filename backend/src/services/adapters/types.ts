export interface OutgoingPhoto {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalName: string;
}

export interface AdapterMessage {
  text: string;
  photo?: OutgoingPhoto;
  /** id записи messages_log для inline-кнопки block_sender (T4.7). */
  messageLogId?: string;
}

export type SupportedPlatform = 'TELEGRAM' | 'VK' | 'MAX';

/** Данные, необходимые платформе для ответа на нажатие inline-кнопки. */
export interface CallbackTarget {
  callbackId?: string;
  eventId?: string;
  userId?: string;
  peerId?: string;
}
