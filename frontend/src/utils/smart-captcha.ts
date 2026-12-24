export const DEFAULT_SMARTCAPTCHA_SCRIPT_URL =
  'https://smartcaptcha.yandexcloud.net/captcha.js?render=onload&onload=onSmartCaptchaReady&hl=ru';

const scriptPromises = new Map<string, Promise<void>>();

/**
 * Ленивая загрузка JS API Yandex SmartCaptcha.
 * Скрипт вызывает глобальный onSmartCaptchaReady, после чего доступен window.smartCaptcha.
 */
export function loadSmartCaptchaScript(scriptUrl: string): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('SmartCaptcha доступна только в браузере'));
  }
  if (window.smartCaptcha) {
    return Promise.resolve();
  }

  const existingPromise = scriptPromises.get(scriptUrl);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = new Promise<void>((resolve, reject) => {
    let settled = false;
    let timeoutId = 0;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timeoutId !== 0) window.clearTimeout(timeoutId);
      if (error) reject(error);
      else resolve();
    };

    window.onSmartCaptchaReady = () => {
      if (window.smartCaptcha) finish();
      else finish(new Error('SmartCaptcha API недоступен после загрузки'));
    };

    timeoutId = window.setTimeout(() => {
      if (window.smartCaptcha) finish();
      else finish(new Error('Превышено время ожидания загрузки SmartCaptcha'));
    }, 15_000);

    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.defer = true;
    script.dataset.carqrSmartcaptcha = 'true';
    script.onerror = () => {
      script.remove();
      scriptPromises.delete(scriptUrl);
      finish(new Error('Не удалось загрузить скрипт SmartCaptcha'));
    };
    script.onload = () => {
      if (window.smartCaptcha) finish();
    };
    document.head.appendChild(script);
  });

  scriptPromises.set(scriptUrl, promise);
  void promise.catch(() => {
    scriptPromises.delete(scriptUrl);
  });
  return promise;
}
