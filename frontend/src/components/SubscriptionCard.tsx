import { useState } from 'react';

import { createSubscriptionPayment } from '../api/billing';
import { useAuth } from '../hooks/useAuth';
import { describeApiError } from '../utils/errors';
import { formatDate } from '../utils/format';

/** T8.6: блок годовой подписки в ЛК — статус, дата окончания и переход к оплате. */
export function SubscriptionCard() {
  const { token, user, refreshUser } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!user) return null;

  const active = user.subscription_active;

  const handlePay = async () => {
    if (!token || submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const payment = await createSubscriptionPayment(token);
      window.location.assign(payment.confirmation_url);
    } catch (requestError: unknown) {
      setError(describeApiError(requestError, 'Не удалось создать платёж. Попробуйте позже.'));
      setSubmitting(false);
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    setNotice(null);
    try {
      await refreshUser();
      setNotice('Статус подписки обновлён.');
    } catch (requestError: unknown) {
      setError(describeApiError(requestError, 'Не удалось обновить статус подписки.'));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Подписка</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Годовая подписка открывает приём фото в уведомлениях от сканирующих.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            active ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
          }`}
        >
          {active ? 'Активна' : 'Не активна'}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Статус</dt>
          <dd className="font-medium text-slate-800">
            {active ? 'Фото разрешены' : 'Только текст'}
          </dd>
        </div>
        {user.subscription_until && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Действует до</dt>
            <dd className="font-medium text-slate-800">{formatDate(user.subscription_until)}</dd>
          </div>
        )}
      </dl>

      {error && (
        <p
          className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700"
          role="alert"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-800"
          role="status"
        >
          {notice}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => void handlePay()}
          disabled={submitting}
          className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:bg-blue-300"
        >
          {submitting && (
            <span
              className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
              aria-hidden="true"
            />
          )}
          {submitting ? 'Переход к оплате…' : active ? 'Продлить подписку' : 'Оплатить подписку'}
        </button>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
        >
          {refreshing ? 'Обновляем…' : 'Обновить статус'}
        </button>
      </div>
      <p className="mt-2 text-[11px] leading-4 text-slate-500">
        Оплата проходит на защищённой странице ЮKassa. После оплаты статус обновится автоматически.
      </p>
    </section>
  );
}
