import { beforeEach, describe, expect, it, vi } from 'vitest';

const { connectMock } = vi.hoisted(() => ({ connectMock: vi.fn() }));

vi.mock('../db/pool.js', () => ({
  pool: {
    query: vi.fn(),
    connect: connectMock,
  },
}));

import { applySuccessfulPayment } from '../repositories/payment.repository.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PAYMENT_ID = 'payment-row-1';
const SUBSCRIPTION_UNTIL = new Date('2027-12-21T10:00:00.000Z');

interface ScriptOptions {
  payment?: Record<string, unknown> | null;
  existingSubscription?: Date | null;
  updatedSubscription?: Date | null;
  failOnUsersUpdate?: boolean;
}

function createFakeClient(options: ScriptOptions) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [] };
    }
    if (sql.startsWith('SELECT') && sql.includes('FROM payments') && sql.includes('FOR UPDATE')) {
      return {
        rows:
          options.payment === undefined
            ? [
                {
                  id: PAYMENT_ID,
                  user_id: USER_ID,
                  provider: 'yookassa',
                  provider_payment_id: 'pay-1',
                  status: 'pending',
                  amount: '990.00',
                  currency: 'RUB',
                  paid_at: null,
                  created_at: new Date('2026-12-21T10:00:00.000Z'),
                },
              ]
            : options.payment === null
              ? []
              : [options.payment],
      };
    }
    if (sql.startsWith('SELECT subscription_until FROM users')) {
      return { rows: [{ subscription_until: options.existingSubscription ?? null }] };
    }
    if (sql.startsWith('UPDATE payments')) {
      return { rows: [] };
    }
    if (sql.startsWith('UPDATE users')) {
      if (options.failOnUsersUpdate) throw new Error('users update failed');
      return {
        rows: [
          {
            subscription_until:
              options.updatedSubscription === undefined
                ? SUBSCRIPTION_UNTIL
                : options.updatedSubscription,
          },
        ],
      };
    }
    throw new Error(`Неожиданный SQL: ${sql}`);
  });
  const release = vi.fn();
  return { client: { query, release }, calls, query, release };
}

let fake: ReturnType<typeof createFakeClient>;

function useScript(options: ScriptOptions = {}): void {
  fake = createFakeClient(options);
  connectMock.mockResolvedValueOnce(fake.client);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('applySuccessfulPayment (T5.2–T5.3)', () => {
  it('продлевает подписку ровно на год одной формулой и фиксирует успех платежа', async () => {
    useScript();

    const result = await applySuccessfulPayment({
      provider: 'yookassa',
      providerPaymentId: 'pay-1',
      amount: 990,
      currency: 'RUB',
    });

    expect(result).toEqual({
      status: 'applied',
      userId: USER_ID,
      subscriptionUntil: SUBSCRIPTION_UNTIL,
    });

    const sqls = fake.calls.map((call) => call.sql);
    expect(sqls[0]).toBe('BEGIN');
    expect(sqls).toContain('COMMIT');
    expect(sqls).not.toContain('ROLLBACK');

    const paymentUpdate = fake.calls.find((call) => call.sql.startsWith('UPDATE payments'));
    expect(paymentUpdate?.sql).toContain("status = 'succeeded'");
    expect(paymentUpdate?.sql).toContain('paid_at = NOW()');
    expect(paymentUpdate?.params).toEqual([PAYMENT_ID]);

    const userUpdate = fake.calls.find((call) => call.sql.startsWith('UPDATE users'));
    expect(userUpdate?.sql).toContain(
      "GREATEST(COALESCE(subscription_until, NOW()), NOW()) + INTERVAL '1 year'",
    );
    expect(userUpdate?.params).toEqual([USER_ID]);
    expect(fake.release).toHaveBeenCalledTimes(1);
  });

  it('повторный вебхук для уже успешного платежа ничего не продлевает', async () => {
    useScript({
      payment: {
        id: PAYMENT_ID,
        user_id: USER_ID,
        provider: 'yookassa',
        provider_payment_id: 'pay-1',
        status: 'succeeded',
        amount: '990.00',
        currency: 'RUB',
        paid_at: new Date('2026-12-21T10:00:00.000Z'),
        created_at: new Date('2026-12-21T09:59:00.000Z'),
      },
      existingSubscription: new Date('2027-12-21T10:00:00.000Z'),
    });

    const result = await applySuccessfulPayment({
      provider: 'yookassa',
      providerPaymentId: 'pay-1',
      amount: 990,
      currency: 'RUB',
    });

    expect(result).toEqual({
      status: 'already_processed',
      userId: USER_ID,
      subscriptionUntil: new Date('2027-12-21T10:00:00.000Z'),
    });
    const sqls = fake.calls.map((call) => call.sql);
    expect(sqls.some((sql) => sql.startsWith('UPDATE users'))).toBe(false);
    expect(sqls.some((sql) => sql.startsWith('UPDATE payments'))).toBe(false);
    expect(sqls).toContain('COMMIT');
  });

  it('при несовпадении суммы/валюты откатывает транзакцию без изменений', async () => {
    useScript();

    const result = await applySuccessfulPayment({
      provider: 'yookassa',
      providerPaymentId: 'pay-1',
      amount: 1,
      currency: 'RUB',
    });

    expect(result).toEqual({ status: 'amount_mismatch' });
    const sqls = fake.calls.map((call) => call.sql);
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
    expect(sqls.some((sql) => sql.startsWith('UPDATE'))).toBe(false);
  });

  it('неизвестный платёж → not_found с откатом', async () => {
    useScript({ payment: null });

    const result = await applySuccessfulPayment({
      provider: 'yookassa',
      providerPaymentId: 'unknown',
      amount: 990,
      currency: 'RUB',
    });

    expect(result).toEqual({ status: 'not_found' });
    expect(fake.calls.map((call) => call.sql)).toContain('ROLLBACK');
  });

  it('ошибка внутри транзакции откатывает её и освобождает соединение', async () => {
    useScript({ updatedSubscription: null });

    await expect(
      applySuccessfulPayment({
        provider: 'yookassa',
        providerPaymentId: 'pay-1',
        amount: 990,
        currency: 'RUB',
      }),
    ).rejects.toThrow('не найден');

    const sqls = fake.calls.map((call) => call.sql);
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
    expect(fake.release).toHaveBeenCalledTimes(1);
  });
});
