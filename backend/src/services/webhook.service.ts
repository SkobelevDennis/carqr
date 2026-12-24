import { logger } from '../lib/logger.js';
import { z } from 'zod';
import { consumeLinkToken, type LinkPlatform } from '../repositories/bot-link.repository.js';
import { findUserIdByPlatformChat } from '../repositories/messenger-binding.repository.js';
import { markSenderBlocked } from '../repositories/messages.repository.js';
import { answerMessengerCallback, sendMessengerMessage } from './adapters/index.js';
import type { CallbackTarget } from './adapters/types.js';

export const WELCOME_TEXT =
  'Готово! Чат привязан. Уведомления с ваших QR-табличек будут приходить сюда.';
export const LINK_REJECTED_TEXT =
  'Ссылка для привязки недействительна или истекла. Сгенерируйте новую в личном кабинете.';

const uuidSchema = z.string().uuid();

async function safeSendServiceMessage(
  platform: LinkPlatform,
  chatId: string,
  text: string,
): Promise<void> {
  try {
    await sendMessengerMessage(platform, chatId, { text });
  } catch (err) {
    logger.warn({ err, platform, chatId }, 'Не удалось отправить служебное сообщение в мессенджер');
  }
}

/** T4.5–T4.6: /start <token> — потребление токена, upsert привязки, приветствие. */
export async function handleStartBinding(
  platform: LinkPlatform,
  token: string,
  chat: { chatId: string; username: string | null },
): Promise<'bound' | 'invalid' | 'expired'> {
  const result = await consumeLinkToken(token, platform, chat);

  if (result.status === 'ok') {
    logger.info(
      { platform, chatId: chat.chatId, userId: result.userId },
      'Мессенджер привязан к аккаунту',
    );
    await safeSendServiceMessage(platform, chat.chatId, WELCOME_TEXT);
    return 'bound';
  }

  logger.info({ platform, chatId: chat.chatId, reason: result.status }, 'Токен привязки отклонён');
  await safeSendServiceMessage(platform, chat.chatId, LINK_REJECTED_TEXT);
  return result.status;
}

/**
 * T4.7: нажатие inline-кнопки block_sender:{message_log_id}.
 * Нажавший определяется по привязке (platform, chat_id); блокировка применяется,
 * только если запись messages_log принадлежит QR-коду этого пользователя.
 */
export async function handleBlockSenderCallback(
  platform: LinkPlatform,
  presserChatId: string,
  messageLogId: string,
): Promise<boolean> {
  if (!presserChatId || !uuidSchema.safeParse(messageLogId).success) {
    return false;
  }
  const userId = await findUserIdByPlatformChat(platform, presserChatId);
  if (!userId) {
    return false;
  }
  return markSenderBlocked(messageLogId, userId);
}

export async function answerBlockCallback(
  platform: LinkPlatform,
  target: CallbackTarget,
  blocked: boolean,
): Promise<void> {
  try {
    await answerMessengerCallback(
      platform,
      target,
      blocked ? 'Отправитель заблокирован' : 'Не удалось заблокировать отправителя',
    );
  } catch (err) {
    logger.warn({ err, platform }, 'Не удалось ответить на нажатие кнопки');
  }
}
