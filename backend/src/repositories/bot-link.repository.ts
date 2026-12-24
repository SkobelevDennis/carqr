import { pool } from '../db/pool.js';

export type LinkPlatform = 'TELEGRAM' | 'VK' | 'MAX';

export interface CreateLinkTokenInput {
  token: string;
  userId: string;
  platform: LinkPlatform;
  expiresInSeconds: number;
}

export interface BindingChat {
  chatId: string;
  username: string | null;
}

export type ConsumeLinkTokenResult =
  | { status: 'ok'; userId: string; bindingId: string }
  | { status: 'invalid' }
  | { status: 'expired' };

/** T4.1: сохраняет одноразовый токен привязки со сроком жизни. */
export async function createLinkToken(input: CreateLinkTokenInput): Promise<void> {
  await pool.query(
    `INSERT INTO bot_link_tokens (token, user_id, platform, expires_at)
     VALUES ($1, $2, $3, NOW() + make_interval(secs => $4::double precision))`,
    [input.token, input.userId, input.platform, input.expiresInSeconds],
  );
}

/**
 * T4.5–T4.6: атомарно потребляет токен привязки и делает upsert messenger_bindings.
 * Токен платформы, не совпавшей с вебхуком, не расходуется.
 * Истёкший токен удаляется и возвращается статус expired.
 */
export async function consumeLinkToken(
  token: string,
  platform: LinkPlatform,
  chat: BindingChat,
): Promise<ConsumeLinkTokenResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const tokenRes = await client.query<{
      user_id: string;
      platform: LinkPlatform;
      expires_at: Date;
    }>(
      `SELECT user_id, platform, expires_at
       FROM bot_link_tokens
       WHERE token = $1
       FOR UPDATE`,
      [token],
    );
    const row = tokenRes.rows[0];
    if (!row || row.platform !== platform) {
      await client.query('COMMIT');
      return { status: 'invalid' };
    }

    if (row.expires_at.getTime() <= Date.now()) {
      await client.query('DELETE FROM bot_link_tokens WHERE token = $1', [token]);
      await client.query('COMMIT');
      return { status: 'expired' };
    }

    await client.query('DELETE FROM bot_link_tokens WHERE token = $1', [token]);

    const bindingRes = await client.query<{ id: string }>(
      `INSERT INTO messenger_bindings (user_id, platform, chat_id, username)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, platform)
       DO UPDATE SET chat_id = EXCLUDED.chat_id, username = EXCLUDED.username
       RETURNING id`,
      [row.user_id, platform, chat.chatId, chat.username],
    );

    await client.query('COMMIT');
    return {
      status: 'ok',
      userId: row.user_id,
      bindingId: bindingRes.rows[0]?.id ?? '',
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
