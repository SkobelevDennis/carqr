import { answerMaxCallback, sendMaxMessage } from './max.adapter.js';
import { answerTelegramCallback, sendTelegramMessage } from './telegram.adapter.js';
import type { AdapterMessage, CallbackTarget, SupportedPlatform } from './types.js';
import { answerVkCallback, sendVkMessage } from './vk.adapter.js';

/** Единая точка входа для доставки по всем поддерживаемым платформам. */
export async function sendMessengerMessage(
  platform: SupportedPlatform,
  chatId: string,
  message: AdapterMessage,
): Promise<void> {
  switch (platform) {
    case 'TELEGRAM':
      await sendTelegramMessage(chatId, message);
      return;
    case 'VK':
      await sendVkMessage(chatId, message);
      return;
    case 'MAX':
      await sendMaxMessage(chatId, message);
      return;
  }
}

/** Ответ на нажатие inline-кнопки (Telegram callback / VK событие / MAX callback). */
export async function answerMessengerCallback(
  platform: SupportedPlatform,
  target: CallbackTarget,
  text: string,
): Promise<void> {
  switch (platform) {
    case 'TELEGRAM':
      if (target.callbackId) {
        await answerTelegramCallback(target.callbackId, text);
      }
      return;
    case 'VK':
      await answerVkCallback(target, text);
      return;
    case 'MAX':
      if (target.callbackId) {
        await answerMaxCallback(target.callbackId, text);
      }
      return;
  }
}
