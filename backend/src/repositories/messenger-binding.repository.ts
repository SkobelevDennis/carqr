import { pool } from '../db/pool.js';

export type MessengerPlatform = 'TELEGRAM' | 'VK' | 'MAX' | 'WHATSAPP';

export interface PrimaryBinding {
  platform: MessengerPlatform;
  chatId: string;
  username: string | null;
}

interface BindingRow {
  platform: MessengerPlatform;
  chat_id: string;
  username: string | null;
}

/** Привязка мессенджера для отображения статуса в личном кабинете (без chat_id). */
export interface BindingSummary {
  platform: MessengerPlatform;
  username: string | null;
  isPrimary: boolean;
  createdAt: Date;
}

interface BindingSummaryRow {
  platform: MessengerPlatform;
  username: string | null;
  is_primary: boolean;
  created_at: Date;
}

/**
 * Основная привязка владельца QR-кода: приоритет is_primary = true,
 * при равенстве — самая ранняя привязка.
 */
export async function findPrimaryBindingForQr(qrCodeId: string): Promise<PrimaryBinding | null> {
  const { rows } = await pool.query<BindingRow>(
    `SELECT mb.platform, mb.chat_id, mb.username
     FROM qr_codes q
     JOIN messenger_bindings mb ON mb.user_id = q.user_id
     WHERE q.id = $1
     ORDER BY mb.is_primary DESC, mb.created_at ASC
     LIMIT 1`,
    [qrCodeId],
  );

  const row = rows[0];
  if (!row) return null;

  return { platform: row.platform, chatId: row.chat_id, username: row.username };
}

/** T8.4: список привязанных мессенджеров пользователя для ЛК. */
export async function listBindingsByUser(userId: string): Promise<BindingSummary[]> {
  const { rows } = await pool.query<BindingSummaryRow>(
    `SELECT platform, username, is_primary, created_at
     FROM messenger_bindings
     WHERE user_id = $1
     ORDER BY platform ASC, created_at ASC`,
    [userId],
  );

  return rows.map((row) => ({
    platform: row.platform,
    username: row.username,
    isPrimary: row.is_primary,
    createdAt: row.created_at,
  }));
}

/** T5.5: основная привязка пользователя (для уведомления об оплате). */
export async function findPrimaryBindingForUser(userId: string): Promise<PrimaryBinding | null> {
  const { rows } = await pool.query<BindingRow>(
    `SELECT platform, chat_id, username
     FROM messenger_bindings
     WHERE user_id = $1
     ORDER BY is_primary DESC, created_at ASC
     LIMIT 1`,
    [userId],
  );

  const row = rows[0];
  if (!row) return null;

  return { platform: row.platform, chatId: row.chat_id, username: row.username };
}

/** Владелец привязки по платформе и chat_id (для проверки автора нажатия кнопки). */
export async function findUserIdByPlatformChat(
  platform: MessengerPlatform,
  chatId: string,
): Promise<string | null> {
  const { rows } = await pool.query<{ user_id: string }>(
    `SELECT user_id
     FROM messenger_bindings
     WHERE platform = $1 AND chat_id = $2
     ORDER BY created_at ASC
     LIMIT 1`,
    [platform, chatId],
  );
  return rows[0]?.user_id ?? null;
}
