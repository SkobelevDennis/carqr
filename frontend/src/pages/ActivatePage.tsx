import { useEffect, useState } from 'react';

import { activateQr, ApiError, fetchQrMeta } from '../api/qr';
import { AppLink } from '../components/AppLink';
import { useAuth } from '../hooks/useAuth';
import { describeApiError, isUnauthorizedError } from '../utils/errors';
import { formatDateTime, formatUserContact } from '../utils/format';
import type { QrItem } from '../types/api';
import { navigate } from '../router';

interface ActivatePageProps {
  slug: string;
}

type MetaState =
  { kind: 'loading' } | { kind: 'new' } | { kind: 'active' } | { kind: 'error'; message: string };

function describeMetaError(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'QR_BLOCKED':
        return 'Эта табличка заблокирована владельцем и недоступна для активации.';
      case 'QR_NOT_FOUND':
        return 'QR-код не найден. Проверьте ссылку или код таблички.';
      case 'INVALID_SLUG':
        return 'Код таблички выглядит некорректным. Проверьте ссылку или QR-код.';
      default:
        return error.message;
    }
  }
  return 'Не удалось загрузить данные таблички. Проверьте подключение и попробуйте ещё раз.';
}

/**
 * T7.1 + T8.2: экран активации таблички NEW.
 * Без входа предлагает войти/зарегистрироваться, после входа подтверждает привязку к аккаунту.
 */
export function ActivatePage({ slug }: ActivatePageProps) {
  const { token, user, loading: authLoading, logout } = useAuth();
  const [metaState, setMetaState] = useState<MetaState>({ kind: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [activating, setActivating] = useState(false);
  const [activated, setActivated] = useState<QrItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Активация таблички — QR-табличка';
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchQrMeta(slug, controller.signal)
      .then((meta) => {
        if (!active) return;
        setMetaState({ kind: meta.status === 'NEW' ? 'new' : 'active' });
      })
      .catch((requestError: unknown) => {
        if (!active || controller.signal.aborted) return;
        setMetaState({ kind: 'error', message: describeMetaError(requestError) });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [slug, reloadKey]);

  const retry = () => {
    setMetaState({ kind: 'loading' });
    setError(null);
    setReloadKey((value) => value + 1);
  };

  const nextPath = `/activate/${encodeURIComponent(slug)}`;
  const loginHref = `/login?next=${encodeURIComponent(nextPath)}`;
  const registerHref = `/register?next=${encodeURIComponent(nextPath)}`;

  const handleActivate = async () => {
    if (!token || activating) return;
    setActivating(true);
    setError(null);
    try {
      const qr = await activateQr(slug, token);
      setActivated(qr);
    } catch (requestError: unknown) {
      if (isUnauthorizedError(requestError)) {
        logout();
        navigate(loginHref, { replace: true });
        return;
      }
      setError(
        describeApiError(requestError, 'Не удалось активировать табличку. Попробуйте ещё раз.'),
      );
    } finally {
      setActivating(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-8">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-2xl text-blue-700">
          <span aria-hidden="true">{activated ? '✓' : '📱'}</span>
        </div>

        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          {activated
            ? 'Табличка привязана'
            : metaState.kind === 'active'
              ? 'Табличка уже активирована'
              : metaState.kind === 'error'
                ? 'Не удалось открыть табличку'
                : 'Активация таблички'}
        </h1>

        {activated ? (
          <>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Табличка{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">
                {activated.slug}
              </code>{' '}
              привязана к аккаунту {user ? formatUserContact(user) : ''}. Уведомления будут
              приходить после подключения мессенджера.
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Активирована: {formatDateTime(activated.activated_at)}
            </p>
            <div className="mt-6 flex flex-col gap-2">
              <AppLink
                to={`/dashboard/qr/${encodeURIComponent(activated.slug)}`}
                className="flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Открыть в личном кабинете
              </AppLink>
              <AppLink
                to="/dashboard"
                className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Подключить мессенджер
              </AppLink>
            </div>
          </>
        ) : metaState.kind === 'loading' ? (
          <div
            className="mt-4 flex flex-col items-center gap-3 text-sm text-slate-600"
            role="status"
          >
            <span
              className="h-8 w-8 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600"
              aria-hidden="true"
            />
            Проверяем статус таблички…
          </div>
        ) : metaState.kind === 'error' ? (
          <>
            <p className="mt-2 text-sm leading-6 text-slate-600">{metaState.message}</p>
            <div className="mt-6 flex flex-col gap-2">
              <button
                type="button"
                onClick={retry}
                className="min-h-11 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700"
              >
                Попробовать снова
              </button>
              <AppLink
                to="/"
                className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                На главную
              </AppLink>
            </div>
          </>
        ) : metaState.kind === 'active' ? (
          <>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Табличка с кодом{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">
                {slug}
              </code>{' '}
              уже привязана к аккаунту владельца. Повторная активация не требуется.
            </p>
            <div className="mt-6 flex flex-col gap-2">
              <AppLink
                to="/dashboard"
                className="flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Перейти в личный кабинет
              </AppLink>
              <AppLink
                to="/"
                className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                На главную
              </AppLink>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Табличка с кодом{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">
                {slug}
              </code>{' '}
              ещё не активирована. Привяжите её к аккаунту, чтобы получать уведомления от водителей
              в подключённый мессенджер.
            </p>

            {authLoading ? (
              <p className="mt-5 text-sm text-slate-500">Проверяем вход…</p>
            ) : token && user ? (
              <>
                <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">
                  Вы вошли как{' '}
                  <strong className="font-semibold text-slate-800">
                    {formatUserContact(user)}
                  </strong>
                </p>
                {error && (
                  <p
                    className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm leading-5 text-red-700"
                    role="alert"
                  >
                    {error}
                  </p>
                )}
                <div className="mt-5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => void handleActivate()}
                    disabled={activating}
                    className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:bg-blue-300"
                  >
                    {activating && (
                      <span
                        className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                        aria-hidden="true"
                      />
                    )}
                    {activating ? 'Активируем…' : 'Привязать табличку к аккаунту'}
                  </button>
                  <AppLink
                    to="/dashboard"
                    className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    Отмена
                  </AppLink>
                </div>
              </>
            ) : (
              <>
                <p className="mt-4 text-xs leading-5 text-slate-500">
                  Для активации войдите в личный кабинет или зарегистрируйтесь — это займёт минуту.
                </p>
                <div className="mt-5 flex flex-col gap-2">
                  <AppLink
                    to={loginHref}
                    className="flex min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
                  >
                    Войти и активировать
                  </AppLink>
                  <AppLink
                    to={registerHref}
                    className="flex min-h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    Зарегистрироваться
                  </AppLink>
                  <AppLink
                    to="/"
                    className="flex min-h-11 items-center justify-center text-sm font-medium text-slate-600 hover:text-blue-700"
                  >
                    На главную
                  </AppLink>
                </div>
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
