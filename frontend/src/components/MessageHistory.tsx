import { useCallback, useEffect, useState } from 'react';

import { blockMessageSender, fetchMessages } from '../api/me';
import { useAuth } from '../hooks/useAuth';
import { navigate } from '../router';
import type { MessageItem } from '../types/api';
import { describeApiError, isUnauthorizedError } from '../utils/errors';
import { formatDateTime } from '../utils/format';

const PAGE_SIZE = 10;

interface MessageHistoryProps {
  slug: string;
}

function isEffectivelyBlocked(item: MessageItem, items: MessageItem[]): boolean {
  if (item.is_blocked_sender) return true;
  const blocked = items.filter((entry) => entry.is_blocked_sender);
  if (blocked.some((entry) => entry.sender_ip === item.sender_ip)) return true;
  return (
    item.sender_fingerprint !== null &&
    blocked.some(
      (entry) =>
        entry.sender_fingerprint !== null && entry.sender_fingerprint === item.sender_fingerprint,
    )
  );
}

/** T8.5: история уведомлений по QR-коду и блокировка отправителя из ЛК. */
export function MessageHistory({ slug }: MessageHistoryProps) {
  const { token, logout } = useAuth();
  const [items, setItems] = useState<MessageItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [blockingId, setBlockingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleUnauthorized = useCallback(() => {
    logout();
    navigate(`/login?next=${encodeURIComponent(`/dashboard/qr/${slug}`)}`, { replace: true });
  }, [logout, slug]);

  useEffect(() => {
    if (!token) return;
    let active = true;

    fetchMessages(token, slug, PAGE_SIZE, offset)
      .then((page) => {
        if (!active) return;
        setItems(page.items);
        setTotal(page.total);
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        if (isUnauthorizedError(requestError)) {
          handleUnauthorized();
          return;
        }
        setError(describeApiError(requestError, 'Не удалось загрузить историю уведомлений.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, slug, offset, reloadKey, handleUnauthorized]);

  const reload = () => {
    setLoading(true);
    setError(null);
    setReloadKey((value) => value + 1);
  };

  const handleBlock = async (messageId: string) => {
    if (!token || blockingId) return;
    setBlockingId(messageId);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await blockMessageSender(token, slug, messageId);
      setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setNotice(
        'Отправитель заблокирован. Сообщения с его IP или fingerprint больше не доставляются.',
      );
    } catch (requestError: unknown) {
      if (isUnauthorizedError(requestError)) {
        handleUnauthorized();
        return;
      }
      setActionError(describeApiError(requestError, 'Не удалось заблокировать отправителя.'));
    } finally {
      setBlockingId(null);
    }
  };

  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + PAGE_SIZE, total);
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">История уведомлений</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Сообщения, доставленные владельцу с этой таблички.
          </p>
        </div>
        <button
          type="button"
          onClick={reload}
          disabled={loading}
          className="min-h-9 shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
        >
          {loading ? 'Загрузка…' : 'Обновить'}
        </button>
      </div>

      {actionError && (
        <p
          className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700"
          role="alert"
        >
          {actionError}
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
      {error && (
        <div
          className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700"
          role="alert"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={reload}
            className="mt-2 min-h-9 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-700"
          >
            Попробовать снова
          </button>
        </div>
      )}

      {!error && loading && items.length === 0 && (
        <p className="mt-4 rounded-xl bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">
          Загрузка истории…
        </p>
      )}

      {!error && !loading && items.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-5 text-center text-sm text-slate-500">
          Пока нет уведомлений. Когда кто-то отсканирует табличку и отправит сообщение, оно появится
          здесь.
        </p>
      )}

      {items.length > 0 && (
        <>
          <ul className="mt-4 space-y-3">
            {items.map((item) => {
              const blocked = isEffectivelyBlocked(item, items);
              const isBlocking = blockingId === item.id;
              return (
                <li key={item.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <time className="text-xs font-medium text-slate-700" dateTime={item.created_at}>
                      {formatDateTime(item.created_at)}
                    </time>
                    <div className="flex flex-wrap gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          item.has_photo
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.has_photo ? 'С фото' : 'Без фото'}
                      </span>
                      {blocked && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-800">
                          Отправитель заблокирован
                        </span>
                      )}
                    </div>
                  </div>

                  <dl className="mt-2 space-y-1 text-xs leading-5 text-slate-600">
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-slate-500">IP:</dt>
                      <dd className="break-all font-mono text-[11px] text-slate-800">
                        {item.sender_ip}
                      </dd>
                    </div>
                    {item.sender_fingerprint && (
                      <div className="flex gap-2">
                        <dt className="shrink-0 text-slate-500">Fingerprint:</dt>
                        <dd className="break-all font-mono text-[11px] text-slate-800">
                          {item.sender_fingerprint}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {!blocked && (
                    <button
                      type="button"
                      onClick={() => void handleBlock(item.id)}
                      disabled={isBlocking || blockingId !== null}
                      className="mt-3 min-h-10 w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isBlocking ? 'Блокируем…' : 'Заблокировать отправителя'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="mt-4 flex items-center justify-between gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError(null);
                setOffset((value) => Math.max(0, value - PAGE_SIZE));
              }}
              disabled={!hasPrev || loading}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              ← Новее
            </button>
            <span>
              {from}–{to} из {total}
            </span>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError(null);
                setOffset((value) => value + PAGE_SIZE);
              }}
              disabled={!hasNext || loading}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Старее →
            </button>
          </div>
        </>
      )}
    </section>
  );
}
