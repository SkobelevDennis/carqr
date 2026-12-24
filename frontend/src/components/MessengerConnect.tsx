import { useCallback, useEffect, useState } from 'react';

import { requestLinkToken } from '../api/bots';
import { fetchBindings } from '../api/me';
import { useAuth } from '../hooks/useAuth';
import type { BindingItem, MessengerPlatform } from '../types/api';
import { describeApiError } from '../utils/errors';
import { formatCountdown } from '../utils/format';
import { nowMs } from '../utils/time';

interface PlatformInfo {
  id: MessengerPlatform;
  label: string;
  icon: string;
}

const PLATFORMS: readonly PlatformInfo[] = [
  { id: 'TELEGRAM', label: 'Telegram', icon: '✈️' },
  { id: 'VK', label: 'VK', icon: '💬' },
  { id: 'MAX', label: 'MAX', icon: '💙' },
];

interface PendingLink {
  deepLink: string;
  expiresAt: number;
}

function removeConnectedPending(
  current: Partial<Record<MessengerPlatform, PendingLink>>,
  items: BindingItem[],
): Partial<Record<MessengerPlatform, PendingLink>> {
  let changed = false;
  const next = { ...current };
  for (const platform of PLATFORMS) {
    if (next[platform.id] && items.some((item) => item.platform === platform.id)) {
      delete next[platform.id];
      changed = true;
    }
  }
  return changed ? next : current;
}

/** T8.4: подключение Telegram/VK/MAX через одноразовый deep link и статус привязки. */
export function MessengerConnect() {
  const { token } = useAuth();
  const [bindings, setBindings] = useState<BindingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyPlatform, setBusyPlatform] = useState<MessengerPlatform | null>(null);
  const [pending, setPending] = useState<Partial<Record<MessengerPlatform, PendingLink>>>({});
  const [now, setNow] = useState(() => nowMs());

  const loadBindings = useCallback(
    async (mode: 'initial' | 'manual' | 'poll') => {
      if (!token) return;
      try {
        const items = await fetchBindings(token);
        setBindings(items);
        if (mode !== 'poll') setError(null);
        setPending((current) => removeConnectedPending(current, items));
      } catch (requestError: unknown) {
        if (mode !== 'poll') {
          setError(describeApiError(requestError, 'Не удалось загрузить статус мессенджеров.'));
        }
      } finally {
        if (mode !== 'poll') setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetchBindings(token)
      .then((items) => {
        if (!active) return;
        setBindings(items);
        setError(null);
        setPending((current) => removeConnectedPending(current, items));
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setError(describeApiError(requestError, 'Не удалось загрузить статус мессенджеров.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleReload = () => {
    setLoading(true);
    setError(null);
    void loadBindings('manual');
  };

  const hasPending = Object.keys(pending).length > 0;

  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setInterval(() => {
      const currentNow = nowMs();
      setNow(currentNow);
      setPending((current) => {
        const entries = Object.entries(current);
        if (entries.length === 0) return current;
        const hasActive = entries.some(([, info]) => info.expiresAt > currentNow);
        return hasActive ? current : {};
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasPending]);

  const hasActivePending = PLATFORMS.some((platform) => {
    const info = pending[platform.id];
    return Boolean(info && info.expiresAt > now);
  });

  useEffect(() => {
    if (!hasActivePending) return;
    const poll = window.setInterval(() => {
      void loadBindings('poll');
    }, 4000);
    return () => window.clearInterval(poll);
  }, [hasActivePending, loadBindings]);

  const handleConnect = async (platform: PlatformInfo) => {
    if (!token || busyPlatform) return;
    setBusyPlatform(platform.id);
    setError(null);
    setNotice(null);

    // Открываем окно синхронно в обработчике клика, чтобы браузер не заблокировал popup
    // после асинхронного запроса токена; адрес подставим после ответа API.
    const popup = window.open('about:blank', '_blank');
    try {
      const result = await requestLinkToken(token, platform.id);
      const expiresAt = nowMs() + result.expires_in * 1000;
      setNow(nowMs());
      setPending((current) => ({
        ...current,
        [platform.id]: { deepLink: result.deep_link, expiresAt },
      }));
      if (popup && !popup.closed) {
        popup.opener = null;
        popup.location.href = result.deep_link;
      } else {
        setNotice(
          `Ссылка для ${platform.label} создана. Откройте её по кнопке ниже и подтвердите привязку.`,
        );
      }
    } catch (requestError: unknown) {
      if (popup && !popup.closed) popup.close();
      setError(describeApiError(requestError, `Не удалось создать ссылку для ${platform.label}.`));
    } finally {
      setBusyPlatform(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Мессенджеры</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Привяжите чат, в который будут приходить уведомления от сканирующих.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReload}
          disabled={loading}
          className="min-h-9 shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
        >
          {loading ? 'Загрузка…' : 'Обновить'}
        </button>
      </div>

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
          className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-800"
          role="status"
        >
          {notice}
        </p>
      )}

      <div className="mt-4 space-y-3">
        {PLATFORMS.map((platform) => {
          const binding = bindings.find((item) => item.platform === platform.id);
          const pendingInfo = pending[platform.id];
          const pendingActive = pendingInfo && pendingInfo.expiresAt > now;
          const remaining = pendingActive ? Math.ceil((pendingInfo.expiresAt - now) / 1000) : 0;
          const busy = busyPlatform === platform.id;

          return (
            <div key={platform.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                    <span aria-hidden="true">{platform.icon}</span>
                    <span>{platform.label}</span>
                  </div>
                  {binding ? (
                    <p className="mt-1 truncate text-xs text-emerald-700">
                      Подключён{binding.username ? ` · ${binding.username}` : ''}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-slate-500">Не подключён</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleConnect(platform)}
                  disabled={busy || busyPlatform !== null}
                  className={`min-h-10 shrink-0 rounded-xl px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    binding
                      ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      : 'bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800'
                  }`}
                >
                  {busy
                    ? 'Создаём ссылку…'
                    : binding
                      ? 'Переподключить'
                      : `Подключить ${platform.label}`}
                </button>
              </div>

              {pendingActive && (
                <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-5 text-blue-900">
                  <p>
                    Откройте {platform.label} и отправьте команду{' '}
                    <code className="rounded bg-white/70 px-1 py-0.5">/start</code> боту из ссылки.
                    Ссылка действует ещё <strong>{formatCountdown(remaining)}</strong>.
                  </p>
                  <a
                    href={pendingInfo.deepLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex min-h-10 items-center justify-center rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white transition hover:bg-blue-700"
                  >
                    Открыть ссылку в {platform.label}
                  </a>
                </div>
              )}
              {pendingInfo && !pendingActive && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                  Срок ссылки истёк. Нажмите «
                  {binding ? 'Переподключить' : `Подключить ${platform.label}`}», чтобы создать
                  новую.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
