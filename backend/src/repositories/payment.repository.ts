import { pool } from '../db/pool.js';

export type PaymentStatus = 'pending' | 'succeeded' | 'canceled';

export interface PaymentRecord {
  id: string;
  userId: string;
  provider: string;
  providerPaymentId: string;
  status: PaymentStatus;
  amount: number;
  currency: string;
  paidAt: Date | null;
  createdAt: Date;
}

export interface CreatePaymentInput {
  userId: string;
  provider: string;
  providerPaymentId: string;
  status: PaymentStatus;
  amount: number;
  currency: string;
}

export interface ApplySuccessfulPaymentInput {
  provider: string;
  providerPaymentId: string;
  amount: number;
  currency: string;
}

export type ApplySuccessfulPaymentResult =
  | { status: 'applied'; userId: string; subscriptionUntil: Date }
  | { status: 'already_processed'; userId: string; subscriptionUntil: Date | null }
  | { status: 'not_found' }
  | { status: 'amount_mismatch' };

interface PaymentRow {
  id: string;
  user_id: string;
  provider: string;
  provider_payment_id: string;
  status: PaymentStatus;
  amount: string;
  currency: string;
  paid_at: Date | null;
  created_at: Date;
}

const PAYMENT_COLUMNS = `id, user_id, provider, provider_payment_id, status, amount, currency,
  paid_at, created_at`;

function mapPayment(row: PaymentRow): PaymentRecord {
  return {
    id: row.id,
    userId: row.user_id,
    provider: row.provider,
    providerPaymentId: row.provider_payment_id,
    status: row.status,
    amount: Number(row.amount),
    currency: row.currency,
    paidAt: row.paid_at,
    createdAt: row.created_at,
  };
}

/** T5.1: локальная копия созданного у провайдера платежа. */
export async function createPayment(input: CreatePaymentInput): Promise<PaymentRecord> {
  const { rows } = await pool.query<PaymentRow>(
    `INSERT INTO payments (user_id, provider, provider_payment_id, status, amount, currency)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${PAYMENT_COLUMNS}`,
    [
      input.userId,
      input.provider,
      input.providerPaymentId,
      input.status,
      input.amount,
      input.currency,
    ],
  );
  const row = rows[0];
  if (!row) throw new Error('INSERT INTO payments не вернул строку');
  return mapPayment(row);
}

export async function findPaymentByProviderId(
  provider: string,
  providerPaymentId: string,
): Promise<PaymentRecord | null> {
  const { rows } = await pool.query<PaymentRow>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE provider = $1 AND provider_payment_id = $2`,
    [provider, providerPaymentId],
  );
  const row = rows[0];
  return row ? mapPayment(row) : null;
}

/**
 * T5.2–T5.3: идемпотентная обработка успешного платежа.
 *
 * Строка платежа блокируется `FOR UPDATE`, поэтому два одновременных вебхука
 * с одним `provider_payment_id` обрабатываются последовательно: второй увидит
 * статус `succeeded` и не продлит подписку повторно. Продление выполняется
 * одним UPDATE с формулой из спецификации.
 */
export async function applySuccessfulPayment(
  input: ApplySuccessfulPaymentInput,
): Promise<ApplySuccessfulPaymentResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query<PaymentRow>(
      `SELECT ${PAYMENT_COLUMNS}
       FROM payments
       WHERE provider = $1 AND provider_payment_id = $2
       FOR UPDATE`,
      [input.provider, input.providerPaymentId],
    );
    const payment = rows[0];
    if (!payment) {
      await client.query('ROLLBACK');
      return { status: 'not_found' };
    }

    if (payment.status === 'succeeded') {
      const userRes = await client.query<{ subscription_until: Date | null }>(
        'SELECT subscription_until FROM users WHERE id = $1',
        [payment.user_id],
      );
      await client.query('COMMIT');
      return {
        status: 'already_processed',
        userId: payment.user_id,
        subscriptionUntil: userRes.rows[0]?.subscription_until ?? null,
      };
    }

    if (Number(payment.amount) !== input.amount || payment.currency !== input.currency) {
      await client.query('ROLLBACK');
      return { status: 'amount_mismatch' };
    }

    await client.query(
      `UPDATE payments
       SET status = 'succeeded', paid_at = NOW()
       WHERE id = $1`,
      [payment.id],
    );

    const userRes = await client.query<{ subscription_until: Date }>(
      `UPDATE users
       SET subscription_until = GREATEST(COALESCE(subscription_until, NOW()), NOW()) + INTERVAL '1 year'
       WHERE id = $1
       RETURNING subscription_until`,
      [payment.user_id],
    );
    const subscriptionUntil = userRes.rows[0]?.subscription_until;
    if (!subscriptionUntil) {
      throw new Error(`Пользователь платежа ${payment.id} не найден`);
    }

    await client.query('COMMIT');
    return { status: 'applied', userId: payment.user_id, subscriptionUntil };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
