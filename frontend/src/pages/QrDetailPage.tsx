import { useCallback, useEffect, useState } from 'react';

import { fetchMyQr, patchQr, type PatchQrRequest } from '../api/me';
import { AppLink } from '../components/AppLink';
import { DashboardHeader } from '../components/DashboardHeader';
import { LoadingState } from '../components/FormStates';
import { MessageHistory } from '../components/MessageHistory';
import { QrStatusBadge } from '../components/QrStatusBadge';
import { useAuth } from '../hooks/useAuth';
import { navigate } from '../router';
import type { QrItem } from '../types/api';
import { describeApiError, isUnauthorizedError } from '../utils/errors';
import { formatDateTime } from '../utils/format';

interface QrDetailPageProps {
  slug: string;
}

type PendingAction = 'photo' | 'status' | null;

/** T8.3–T8.5: карточка таблички владельца — настройки и история уведомлений. */
export function QrDetailPage({ slug }: QrDetailPageProps) {
  const { token, user, logout } = useAuth();
  const [qr, setQr] = useState<QrItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleUnauthorized = useCallback(() => {
    logout();
    navigate(`/login?next=${encodeURIComponent(`/dashboard/qr/${slug}`)}`, { replace: true });
  }, [logout, slug]);

  useEffect(() => {
    document.title = `Табличка ${slug} — QR-табличка`;
  }, [slug]);

  useEffect(() => {
    if (!token) return;
    let active = true;

    fetchMyQr(token)
      .then((items) => {
        if (!active) return;
        const found = items.find((item) => item.slug === slug);
        setQr(found ?? null);
        if (!found) {
          setError('Табличка не найдена среди ваших QR-кодов.');
        }
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        if (isUnauthorizedError(requestError)) {
          handleUnauthorized();
          return;
        }
        setError(describeApiError(requestError, 'Не удалось загрузить данные таблички.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, slug, reloadKey, handleUnauthorized]);

  const reload = () => {
    setLoading(true);
    setError(null);
    setReloadKey((value) => value + 1);
  };

  const applyPatch = async (patch: PatchQrRequest, action: Exclude<PendingAction, null>) => {
    if (!token || pendingAction) return;
    setPendingAction(action);
    setActionError(null);
    try {
      const updated = await patchQr(token, slug, patch);
      setQr(updated);
    } catch (requestError: unknown) {
      if (isUnauthorizedError(requestError)) {
        handleUnauthorized();
        return;
      }
      setActionError(describeApiError(requestError, 'Не удалось сохранить настройки таблички.'));
    } finally {
      setPendingAction(null);
    }
  };

  if (loading) {
    return <LoadingState label="Загрузка таблички…" />;
  }

  if (!qr) {
    return (
      <main className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-6 sm:py-10">
        <div className="mx-auto w-full max-w-md">
          <DashboardHeader backTo="/dashboard" backLabel="К списку табличек" />
          <section
            className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm"
            role="alert"
          >
            <h1 className="text-xl font-bold text-slate-900">Табличка не найдена</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {error ?? 'Проверьте код таблички или вернитесь в личный кабинет.'}
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={reload}
                className="min-h-11 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700"
              >
                Попробовать снова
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

  const photoBusy = pendingAction === 'photo';
  const statusBusy = pendingAction === 'status';
  const isBlocked = qr.status === 'BLOCKED';

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-md space-y-4">
        <DashboardHeader backTo="/dashboard" backLabel="К списку табличек" />

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                QR-табличка
              </p>
              <h1 className="mt-1 break-all text-2xl font-bold tracking-tight text-slate-900">
                {qr.slug}
              </h1>
            </div>
            <QrStatusBadge status={qr.status} />
          </div>

          <dl className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">Активирована</dt>
              <dd className="font-medium text-slate-800">{formatDateTime(qr.activated_at)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">Создана</dt>
              <dd className="font-medium text-slate-800">{formatDateTime(qr.created_at)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">Приём фото</dt>
              <dd className="font-medium text-slate-800">
                {qr.photo_enabled ? 'Включён' : 'Выключен'}
              </dd>
            </div>
          </dl>

          <a
            href={`/q/${encodeURIComponent(qr.slug)}`}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Открыть публичную страницу таблички
          </a>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">Настройки таблички</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Изменения применяются сразу и влияют на публичную форму по QR-коду.
          </p>

          {actionError && (
            <p
              className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700"
              role="alert"
            >
              {actionError}
            </p>
          )}

          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-slate-900">Приём фото</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {qr.photo_enabled
                      ? 'Сканирующие могут прикреплять фото к сообщению.'
                      : 'Фото отключены — принимаются только текстовые сообщения.'}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    qr.photo_enabled
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {qr.photo_enabled ? 'Вкл' : 'Выкл'}
                </span>
              </div>
              {!user?.subscription_active && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-4 text-amber-800">
                  Фото доставляются только при активной подписке.{' '}
                  <AppLink to="/dashboard" className="font-semibold underline">
                    Оформить в кабинете
                  </AppLink>
                </p>
              )}
              <button
                type="button"
                onClick={() => void applyPatch({ photo_enabled: !qr.photo_enabled }, 'photo')}
                disabled={pendingAction !== null}
                className="mt-3 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {photoBusy
                  ? 'Сохраняем…'
                  : qr.photo_enabled
                    ? 'Отключить приём фото'
                    : 'Включить приём фото'}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 p-3">
              <h3 className="text-sm font-medium text-slate-900">Доступ к табличке</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {isBlocked
                  ? 'Табличка заблокирована: публичная форма недоступна.'
                  : 'Табличка активна и принимает сообщения.'}
              </p>
              <button
                type="button"
                onClick={() =>
                  void applyPatch({ status: isBlocked ? 'ACTIVE' : 'BLOCKED' }, 'status')
                }
                disabled={pendingAction !== null || qr.status === 'NEW'}
                className={`mt-3 min-h-11 w-full rounded-xl px-3 py-2.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  isBlocked
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border border-red-300 bg-white text-red-700 hover:bg-red-50'
                }`}
              >
                {statusBusy
                  ? 'Сохраняем…'
                  : isBlocked
                    ? 'Разблокировать табличку'
                    : 'Заблокировать табличку'}
              </button>
            </div>
          </div>
        </section>

        <MessageHistory slug={qr.slug} />
      </div>
    </main>
  );
}
