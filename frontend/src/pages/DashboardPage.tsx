import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { fetchMyQr } from '../api/me';
import { AppLink } from '../components/AppLink';
import { DashboardHeader } from '../components/DashboardHeader';
import { MessengerConnect } from '../components/MessengerConnect';
import { QrStatusBadge } from '../components/QrStatusBadge';
import { SubscriptionCard } from '../components/SubscriptionCard';
import { useAuth } from '../hooks/useAuth';
import { navigate } from '../router';
import type { QrItem } from '../types/api';
import { describeApiError, isUnauthorizedError } from '../utils/errors';
import { formatDate } from '../utils/format';

/** T8.3–T8.6: личный кабинет владельца — подписка, мессенджеры и список табличек. */
export function DashboardPage() {
  const { token, logout } = useAuth();
  const [items, setItems] = useState<QrItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [activationCode, setActivationCode] = useState('');
  const [activationError, setActivationError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Личный кабинет — QR-табличка';
  }, []);

  const handleUnauthorized = useCallback(() => {
    logout();
    navigate('/login?next=%2Fdashboard', { replace: true });
  }, [logout]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    let active = true;

    fetchMyQr(token, controller.signal)
      .then((qrItems) => {
        if (!active) return;
        setItems(qrItems);
      })
      .catch((requestError: unknown) => {
        if (!active || controller.signal.aborted) return;
        if (isUnauthorizedError(requestError)) {
          handleUnauthorized();
          return;
        }
        setError(describeApiError(requestError, 'Не удалось загрузить список табличек.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [token, reloadKey, handleUnauthorized]);

  const reloadQrList = () => {
    setLoading(true);
    setError(null);
    setReloadKey((value) => value + 1);
  };

  const handleActivationSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const slug = activationCode.trim();
    if (!slug) {
      setActivationError('Введите код таблички.');
      return;
    }
    if (!/^[A-Za-z0-9]{1,16}$/.test(slug)) {
      setActivationError('Код состоит из латинских букв и цифр, не длиннее 16 символов.');
      return;
    }
    setActivationError(null);
    navigate(`/activate/${encodeURIComponent(slug)}`);
  };

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-md space-y-4">
        <DashboardHeader />

        <div className="px-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Личный кабинет</h1>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">
            Управляйте табличками, подпиской и мессенджерами в одном месте.
          </p>
        </div>

        <SubscriptionCard />
        <MessengerConnect />

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Мои таблички</h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Статус и дата активации каждой привязанной таблички.
              </p>
            </div>
            <button
              type="button"
              onClick={reloadQrList}
              disabled={loading}
              className="min-h-9 shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              {loading ? 'Загрузка…' : 'Обновить'}
            </button>
          </div>

          <form
            onSubmit={handleActivationSubmit}
            noValidate
            className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3"
          >
            <label htmlFor="activation-code" className="block text-xs font-medium text-slate-700">
              Активировать табличку по коду
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="activation-code"
                type="text"
                value={activationCode}
                onChange={(event) => {
                  setActivationCode(event.target.value);
                  if (activationError) setActivationError(null);
                }}
                placeholder="Например, ab12cd34"
                autoCapitalize="characters"
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
              />
              <button
                type="submit"
                className="min-h-11 shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                Далее
              </button>
            </div>
            {activationError && (
              <p className="mt-2 text-xs text-red-700" role="alert">
                {activationError}
              </p>
            )}
          </form>

          {error && (
            <div
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700"
              role="alert"
            >
              <p>{error}</p>
              <button
                type="button"
                onClick={reloadQrList}
                className="mt-2 min-h-9 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-700"
              >
                Попробовать снова
              </button>
            </div>
          )}

          {!error && loading && items.length === 0 && (
            <p
              className="mt-4 rounded-xl bg-slate-50 px-3 py-4 text-center text-sm text-slate-500"
              role="status"
            >
              Загрузка списка табличек…
            </p>
          )}

          {!error && !loading && items.length === 0 && (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-5 text-center text-sm leading-6 text-slate-500">
              У вас пока нет активированных табличек. Введите код таблички выше или отсканируйте
              QR-код на ней и подтвердите привязку к аккаунту.
            </p>
          )}

          {items.length > 0 && (
            <ul className="mt-4 space-y-3">
              {items.map((qr) => (
                <li key={qr.slug}>
                  <AppLink
                    to={`/dashboard/qr/${encodeURIComponent(qr.slug)}`}
                    aria-label={`Открыть табличку ${qr.slug}`}
                    className="block rounded-xl border border-slate-200 p-3 transition hover:border-blue-300 hover:bg-blue-50/40"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <code className="rounded bg-slate-100 px-2 py-1 text-sm font-semibold text-slate-900">
                        {qr.slug}
                      </code>
                      <QrStatusBadge status={qr.status} />
                    </div>
                    <dl className="mt-3 space-y-1 text-xs text-slate-600">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Активирована</dt>
                        <dd className="font-medium text-slate-800">
                          {qr.activated_at ? formatDate(qr.activated_at) : '—'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-slate-500">Приём фото</dt>
                        <dd className="font-medium text-slate-800">
                          {qr.photo_enabled ? 'Включён' : 'Выключен'}
                        </dd>
                      </div>
                    </dl>
                    <p className="mt-3 text-xs font-medium text-blue-700">
                      Открыть табличку и уведомления →
                    </p>
                  </AppLink>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
