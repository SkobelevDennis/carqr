import { useEffect, useId, useRef, useState } from 'react';

import type { SmartCaptchaApi } from '../types/smart-captcha';
import { DEFAULT_SMARTCAPTCHA_SCRIPT_URL, loadSmartCaptchaScript } from '../utils/smart-captcha';

const clientKey = (import.meta.env.VITE_SMARTCAPTCHA_CLIENT_KEY ?? '').trim();
const scriptUrl =
  (import.meta.env.VITE_SMARTCAPTCHA_SCRIPT_URL ?? '').trim() || DEFAULT_SMARTCAPTCHA_SCRIPT_URL;

interface SmartCaptchaWidgetProps {
  /** Увеличение значения сбрасывает виджет и очищает токен (после попытки отправки). */
  resetKey: number;
  onTokenChange: (token: string | null) => void;
}

type WidgetStatus = 'loading' | 'ready' | 'error' | 'unconfigured';

function getCaptchaApi(): SmartCaptchaApi | undefined {
  return window.smartCaptcha;
}

/**
 * T7.7: реальный виджет Yandex SmartCaptcha.
 * Токен приходит в callback и передаётся родителю для поля captcha_token.
 */
export function SmartCaptchaWidget({ resetKey, onTokenChange }: SmartCaptchaWidgetProps) {
  const reactId = useId();
  const containerId = `smart-captcha-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const [status, setStatus] = useState<WidgetStatus>(clientKey ? 'loading' : 'unconfigured');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const widgetIdRef = useRef<number | null>(null);
  const lastResetKeyRef = useRef(resetKey);
  const onTokenChangeRef = useRef(onTokenChange);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!clientKey) return;

    let cancelled = false;

    loadSmartCaptchaScript(scriptUrl)
      .then(() => {
        if (cancelled) return;
        const api = getCaptchaApi();
        if (!api) {
          setStatus('error');
          setError('SmartCaptcha API недоступен');
          return;
        }

        try {
          const widgetId = api.render(containerId, {
            sitekey: clientKey,
            hl: 'ru',
            callback: (token) => {
              if (!cancelled) onTokenChangeRef.current(token);
            },
            'expired-callback': () => {
              if (!cancelled) onTokenChangeRef.current(null);
            },
            'error-callback': () => {
              if (cancelled) return;
              onTokenChangeRef.current(null);
              setError('Проверка SmartCaptcha завершилась ошибкой. Попробуйте ещё раз.');
            },
          });
          widgetIdRef.current = widgetId;
          setStatus('ready');
        } catch {
          setStatus('error');
          setError('Не удалось инициализировать SmartCaptcha');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setStatus('error');
        setError('Не удалось загрузить проверку SmartCaptcha');
      });

    return () => {
      cancelled = true;
      const widgetId = widgetIdRef.current;
      widgetIdRef.current = null;
      const api = getCaptchaApi();
      if (widgetId !== null && api?.destroy) {
        try {
          api.destroy(widgetId);
        } catch {
          // Виджет мог быть уже удалён при перезагрузке страницы/скрипта.
        }
      }
      const container = document.getElementById(containerId);
      if (container) container.innerHTML = '';
    };
  }, [attempt, containerId]);

  useEffect(() => {
    if (resetKey === lastResetKeyRef.current) return;
    lastResetKeyRef.current = resetKey;

    const widgetId = widgetIdRef.current;
    if (widgetId === null) return;

    try {
      getCaptchaApi()?.reset(widgetId);
    } catch {
      // Сброс не должен ломать форму: токен всё равно очищаем.
    }
    setError(null);
    onTokenChangeRef.current(null);
  }, [resetKey]);

  if (!clientKey) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
        Проверка безопасности не настроена: задайте <code>VITE_SMARTCAPTCHA_CLIENT_KEY</code>.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-slate-600">Проверка безопасности</div>
      <div className="min-h-11 overflow-hidden">
        <div id={containerId} className="max-w-full" />
      </div>
      {status === 'loading' && (
        <p className="text-xs text-slate-500" role="status">
          Загрузка SmartCaptcha…
        </p>
      )}
      {status === 'error' && (
        <div
          className="flex flex-col gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"
          role="alert"
        >
          <span>{error ?? 'Не удалось загрузить проверку SmartCaptcha'}</span>
          <button
            type="button"
            onClick={() => {
              setStatus('loading');
              setError(null);
              setAttempt((value) => value + 1);
            }}
            className="self-start rounded-lg border border-red-300 bg-white px-3 py-1.5 font-medium text-red-700 transition hover:bg-red-100"
          >
            Повторить загрузку
          </button>
        </div>
      )}
      {status === 'ready' && error && (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
