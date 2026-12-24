import { pool } from '../db/pool.js';

export interface MessageRecord {
  id: string;
  qrCodeId: string;
  senderIp: string;
  senderFingerprint: string | null;
  hasPhoto: boolean;
  isBlockedSender: boolean;
  createdAt: Date;
}

interface MessageRow {
  id: string;
  qr_code_id: string;
  sender_ip: string;
  sender_fingerprint: string | null;
  has_photo: boolean;
  is_blocked_sender: boolean;
  created_at: Date;
}

export interface MessagesPage {
  items: MessageRecord[];
  total: number;
}

export interface CreateMessageLogInput {
  qrCodeId: string;
  senderIp: string;
  senderFingerprint: string | null;
  hasPhoto: boolean;
}

const MESSAGE_COLUMNS = `id, qr_code_id, host(sender_ip) AS sender_ip, sender_fingerprint,
  has_photo, is_blocked_sender, created_at`;

function mapMessage(row: MessageRow): MessageRecord {
  return {
    id: row.id,
    qrCodeId: row.qr_code_id,
    senderIp: row.sender_ip,
    senderFingerprint: row.sender_fingerprint,
    hasPhoto: row.has_photo,
    isBlockedSender: row.is_blocked_sender,
    createdAt: row.created_at,
  };
}

/** История уведомлений по QR-коду: новые сверху, с общим количеством для пагинации. */
export async function listMessagesByQrId(
  qrCodeId: string,
  limit: number,
  offset: number,
): Promise<MessagesPage> {
  const [rowsRes, countRes] = await Promise.all([
    pool.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS}
       FROM messages_log
       WHERE qr_code_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [qrCodeId, limit, offset],
    ),
    pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM messages_log WHERE qr_code_id = $1',
      [qrCodeId],
    ),
  ]);

  return {
    items: rowsRes.rows.map(mapMessage),
    total: Number(countRes.rows[0]?.count ?? 0),
  };
}

/**
 * Запись события доставки в messages_log (id нужен для inline-кнопки block_sender).
 * При ошибке доставки запись удаляется вызывающим кодом.
 */
export async function createMessageLog(input: CreateMessageLogInput): Promise<MessageRecord> {
  const { rows } = await pool.query<MessageRow>(
    `INSERT INTO messages_log (qr_code_id, sender_ip, sender_fingerprint, has_photo)
     VALUES ($1, $2::inet, $3, $4)
     RETURNING ${MESSAGE_COLUMNS}`,
    [input.qrCodeId, input.senderIp, input.senderFingerprint, input.hasPhoto],
  );
  const row = rows[0];
  if (!row) throw new Error('INSERT INTO messages_log не вернул строку');
  return mapMessage(row);
}

export async function deleteMessageLog(id: string): Promise<void> {
  await pool.query('DELETE FROM messages_log WHERE id = $1', [id]);
}

/**
 * T6.4 (используется с этапа 4): заблокирован ли отправитель для данного QR
 * по IP или fingerprint.
 */
export async function isSenderBlocked(
  qrCodeId: string,
  senderIp: string,
  senderFingerprint: string | null,
): Promise<boolean> {
  const { rows } = await pool.query<{ blocked: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM messages_log
       WHERE qr_code_id = $1
         AND is_blocked_sender = TRUE
         AND (
           sender_ip = $2::inet
           OR ($3::varchar IS NOT NULL AND sender_fingerprint = $3::varchar)
         )
     ) AS blocked`,
    [qrCodeId, senderIp, senderFingerprint],
  );
  return rows[0]?.blocked === true;
}

/**
 * T4.7: пометить отправителя заблокированным, только если запись лога
 * относится к QR-коду владельца userId.
 */
export async function markSenderBlocked(
  messageLogId: string,
  ownerUserId: string,
): Promise<boolean> {
  const result = await pool.query(
    `UPDATE messages_log ml
     SET is_blocked_sender = TRUE
     FROM qr_codes q
     WHERE ml.id = $1
       AND q.id = ml.qr_code_id
       AND q.user_id = $2`,
    [messageLogId, ownerUserId],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * T8.5: блокировка отправителя из личного кабинета.
 * Запись должна принадлежать QR-коду slug владельца userId; возвращает обновлённую запись.
 */
export async function blockMessageSender(
  messageLogId: string,
  qrCodeId: string,
  ownerUserId: string,
): Promise<MessageRecord | null> {
  const { rows } = await pool.query<MessageRow>(
    `UPDATE messages_log ml
     SET is_blocked_sender = TRUE
     FROM qr_codes q
     WHERE ml.id = $1
       AND ml.qr_code_id = $2
       AND q.id = ml.qr_code_id
       AND q.user_id = $3
     RETURNING ml.id, ml.qr_code_id, host(ml.sender_ip) AS sender_ip, ml.sender_fingerprint,
       ml.has_photo, ml.is_blocked_sender, ml.created_at`,
    [messageLogId, qrCodeId, ownerUserId],
  );
  const row = rows[0];
  return row ? mapMessage(row) : null;
}
