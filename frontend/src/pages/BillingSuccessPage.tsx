import { useEffect, useState } from 'react';

import { AppLink } from '../components/AppLink';
import { DashboardHeader } from '../components/DashboardHeader';
import { useAuth } from '../hooks/useAuth';
import { describeApiError } from '../utils/errors';
import { formatDate } from '../utils/format';

/** T8.6: возврат после оплаты — обновляет статус подписки из /api/auth/me. */
export function BillingSuccessPage() {
  const { user, refreshUser } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Оплата подписки — QR-табличка';
  }, []);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      await refreshUser();
    } catch (requestError: unknown) {
      setError(describeApiError(requestError, 'Не удалось обновить статус подписки.'));
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    refreshUser().catch(() => undefined);
  }, [refreshUser]);

  const active = user?.subscription_active ?? false;

  useEffect(() => {
    if (active) return;
    const poll = window.setInterval(() => {
      refreshUser().catch(() => undefined);
    }, 4000);
    const timeout = window.setTimeout(() => window.clearInterval(poll), 60000);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(timeout);
    };
  }, [active, refreshUser]);

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-md space-y-4">
        <DashboardHeader backTo="/dashboard" backLabel="В личный кабинет" />

        <section
          className={`rounded-2xl border bg-white p-5 text-center shadow-sm ${
            active ? 'border-emerald-200' : 'border-slate-200'
          }`}
          role="status"
          aria-live="polite"
        >
          <div
            className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full text-2xl ${
              active ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-50 text-blue-700'
            }`}
          >
            <span aria-hidden="true">{active ? '✓' : '⏳'}</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {active ? 'Подписка активна' : 'Ожидаем подтверждение оплаты'}
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {active
              ? `Годовой доступ к приёму фото открыт до ${formatDate(user?.subscription_until ?? null)}.`
              : 'Если вы уже завершили оплату, статус обновится автоматически в течение минуты. Страница проверяет его каждые несколько секунд.'}
          </p>

          {error && (
            <p
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700"
              role="alert"
            >
              {error}
            </p>
          )}

          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              className="min-h-11 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            >
              {refreshing ? 'Обновляем…' : 'Обновить статус'}
            </button>
            <AppLink
              to="/dashboard"
              className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              В личный кабинет
            </AppLink>
          </div>
        </section>
      </div>
    </main>
  );
}
