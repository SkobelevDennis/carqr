import { useCallback, useEffect, useState } from 'react';

import { fetchQrMeta, ApiError } from '../api/qr';
import { navigate } from '../router';
import type { ActiveQrMeta } from '../types/api';

export type QrMetaErrorKind = 'network' | 'not_found' | 'blocked' | 'invalid' | 'server';

export interface QrMetaError {
  kind: QrMetaErrorKind;
  message: string;
}

export interface UseQrMetaResult {
  meta: ActiveQrMeta | null;
  loading: boolean;
  error: QrMetaError | null;
  retry: () => void;
}

function describeQrMetaError(error: unknown): QrMetaError {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'QR_NOT_FOUND':
        return {
          kind: 'not_found',
          message: 'QR-код не найден. Проверьте ссылку или обновите табличку.',
        };
      case 'QR_BLOCKED':
        return {
          kind: 'blocked',
          message: 'Эта табличка заблокирована владельцем. Связь через неё недоступна.',
        };
      case 'INVALID_SLUG':
        return {
          kind: 'invalid',
          message: 'Ссылка на табличку выглядит некорректной. Проверьте QR-код.',
        };
      default:
        return { kind: 'server', message: error.message };
    }
  }
  return {
    kind: 'network',
    message: 'Не удалось загрузить данные таблички. Проверьте подключение и попробуйте ещё раз.',
  };
}

/**
 * T7.3: загрузка метаданных QR-кода.
 * NEW → заменяющий редирект на /activate/:slug; ошибки BLOCKED/404 показываются экраном ошибки.
 */
export function useQrMeta(slug: string): UseQrMetaResult {
  const [meta, setMeta] = useState<ActiveQrMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<QrMetaError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchQrMeta(slug, controller.signal)
      .then((data) => {
        if (!active) return;
        if (data.status === 'NEW') {
          navigate(`/activate/${encodeURIComponent(slug)}`, { replace: true });
          return;
        }
        setMeta(data);
        setLoading(false);
      })
      .catch((requestError: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(describeQrMetaError(requestError));
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [slug, reloadKey]);

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    setMeta(null);
    setReloadKey((value) => value + 1);
  }, []);

  return { meta, loading, error, retry };
}
