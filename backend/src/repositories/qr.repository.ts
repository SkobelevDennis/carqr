import { pool } from '../db/pool.js';

export type QrStatus = 'NEW' | 'ACTIVE' | 'BLOCKED';

/** Основные поля QR-кода для ЛК и ответов владельцу. */
export interface QrSummary {
  id: string;
  slug: string;
  status: QrStatus;
  userId: string | null;
  photoEnabled: boolean;
  activatedAt: Date | null;
  createdAt: Date;
}

/** QR-код вместе с подпиской владельца (LEFT JOIN: у NEW владельца ещё нет). */
export interface QrLookupResult extends QrSummary {
  subscriptionUntil: Date | null;
}

export interface UpdateQrPatch {
  status?: 'ACTIVE' | 'BLOCKED';
  photoEnabled?: boolean;
}

interface QrLookupRow {
  id: string;
  slug: string;
  status: QrStatus;
  user_id: string | null;
  subscription_until: Date | null;
  photo_enabled: boolean;
  activated_at: Date | null;
  created_at: Date;
}

interface QrSummaryRow {
  id: string;
  slug: string;
  status: QrStatus;
  user_id: string | null;
  photo_enabled: boolean;
  activated_at: Date | null;
  created_at: Date;
}

const SUMMARY_COLUMNS = 'id, slug, status, user_id, photo_enabled, activated_at, created_at';

function mapSummary(row: QrSummaryRow): QrSummary {
  return {
    id: row.id,
    slug: row.slug,
    status: row.status,
    userId: row.user_id,
    photoEnabled: row.photo_enabled,
    activatedAt: row.activated_at,
    createdAt: row.created_at,
  };
}

export async function findQrBySlug(slug: string): Promise<QrLookupResult | null> {
  const { rows } = await pool.query<QrLookupRow>(
    `SELECT q.id, q.slug, q.status, q.user_id, q.photo_enabled, q.activated_at,
            q.created_at, u.subscription_until
     FROM qr_codes q
     LEFT JOIN users u ON u.id = q.user_id
     WHERE q.slug = $1`,
    [slug],
  );

  const row = rows[0];
  if (!row) return null;

  return { ...mapSummary(row), subscriptionUntil: row.subscription_until };
}

/**
 * T3.2: атомарный переход NEW → ACTIVE.
 * Возвращает обновлённую строку либо null, если QR уже не в статусе NEW
 * (активирован другим, заблокирован или не существует).
 */
export async function activateNewQr(slug: string, userId: string): Promise<QrSummary | null> {
  const { rows } = await pool.query<QrSummaryRow>(
    `UPDATE qr_codes
     SET status = 'ACTIVE', user_id = $2, activated_at = NOW()
     WHERE slug = $1 AND status = 'NEW'
     RETURNING ${SUMMARY_COLUMNS}`,
    [slug, userId],
  );

  const row = rows[0];
  return row ? mapSummary(row) : null;
}

/** QR-код, принадлежащий пользователю (иначе null — не раскрываем чужой). */
export async function findOwnedQrBySlug(slug: string, userId: string): Promise<QrSummary | null> {
  const { rows } = await pool.query<QrSummaryRow>(
    `SELECT ${SUMMARY_COLUMNS} FROM qr_codes WHERE slug = $1 AND user_id = $2`,
    [slug, userId],
  );
  const row = rows[0];
  return row ? mapSummary(row) : null;
}

/** Список QR-кодов пользователя для личного кабинета (новые сверху). */
export async function listQrByUser(userId: string): Promise<QrSummary[]> {
  const { rows } = await pool.query<QrSummaryRow>(
    `SELECT ${SUMMARY_COLUMNS}
     FROM qr_codes
     WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [userId],
  );
  return rows.map(mapSummary);
}

/** T3.6: обновление статуса/приёма фото только для собственного QR-кода. */
export async function updateOwnedQr(
  slug: string,
  userId: string,
  patch: UpdateQrPatch,
): Promise<QrSummary | null> {
  const { rows } = await pool.query<QrSummaryRow>(
    `UPDATE qr_codes
     SET status = COALESCE($3::qr_status, status),
         photo_enabled = COALESCE($4::boolean, photo_enabled)
     WHERE slug = $1 AND user_id = $2
     RETURNING ${SUMMARY_COLUMNS}`,
    [slug, userId, patch.status ?? null, patch.photoEnabled ?? null],
  );
  const row = rows[0];
  return row ? mapSummary(row) : null;
}
