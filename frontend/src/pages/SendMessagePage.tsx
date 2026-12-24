import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import { ApiError, sendQrMessage } from '../api/qr';
import { ErrorState, LoadingState, SuccessState } from '../components/FormStates';
import { PhotoAttachment } from '../components/PhotoAttachment';
import { QuickMessages } from '../components/QuickMessages';
import { SmartCaptchaWidget } from '../components/SmartCaptchaWidget';
import { usePhotoAttachment } from '../hooks/usePhotoAttachment';
import { useQrMeta } from '../hooks/useQrMeta';

interface SendMessagePageProps {
  slug: string;
}

function formatRetryAfter(seconds: number | undefined): string | null {
  if (!seconds || seconds <= 0) return null;
  if (seconds < 60) return `${seconds} сек.`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} мин.`;
  return `${Math.ceil(seconds / 3600)} ч.`;
}

function describeSendError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return 'Не удалось отправить сообщение. Проверьте подключение к интернету и попробуйте ещё раз.';
  }

  switch (error.code) {
    case 'CAPTCHA_FAILED':
      return 'Проверка SmartCaptcha не пройдена. Пройдите её заново и повторите отправку.';
    case 'CAPTCHA_NOT_CONFIGURED':
      return 'Проверка безопасности временно недоступна. Попробуйте позже.';
    case 'CAPTCHA_PROVIDER_ERROR':
      return 'Сервис проверки безопасности временно недоступен. Попробуйте позже.';
    case 'RATE_LIMITED': {
      const retryAfter = formatRetryAfter(error.retryAfterSeconds);
      return retryAfter
        ? `Слишком много сообщений. Повторите попытку через ${retryAfter}.`
        : error.message;
    }
    case 'SENDER_BLOCKED':
      return 'Вы заблокированы владельцем этой таблички, сообщение не отправлено.';
    case 'SUBSCRIPTION_REQUIRED':
      return 'Отправка фото недоступна: у владельца нет активной подписки. Уберите фото и попробуйте снова.';
    case 'PHOTO_DISABLED':
      return 'Владелец отключил приём фото. Уберите фото и попробуйте снова.';
    case 'QR_BLOCKED':
      return 'Табличка заблокирована владельцем, отправка недоступна.';
    case 'QR_NOT_ACTIVE':
      return 'Табличка ещё не активирована. Сообщение отправить нельзя.';
    case 'QR_NOT_FOUND':
      return 'QR-код не найден. Проверьте ссылку.';
    case 'NO_MESSENGER_BINDING':
      return 'Владелец ещё не подключил мессенджер, сообщение доставить нельзя.';
    case 'FILE_TOO_LARGE':
      return 'Фото слишком большое. Максимальный размер — 5 МБ.';
    case 'UNSUPPORTED_FILE_TYPE':
      return 'Неподдерживаемый формат фото. Выберите JPEG, PNG или WebP.';
    case 'VALIDATION_ERROR':
      return error.message;
    default:
      return error.message || `Не удалось отправить сообщение (код ${error.status}).`;
  }
}

/** T7.2–T7.8: публичная форма связи с водителем по QR-коду. */
export function SendMessagePage({ slug }: SendMessagePageProps) {
  const { meta, loading, error: metaError, retry } = useQrMeta(slug);

  const [text, setText] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submitInFlightRef = useRef(false);

  const canAttachPhoto = meta?.can_attach_photo ?? false;
  const {
    photo,
    previewUrl,
    compressing,
    error: photoError,
    selectFile,
    removePhoto,
  } = usePhotoAttachment(canAttachPhoto);

  useEffect(() => {
    document.title = 'Связаться с водителем — QR-табличка';
  }, []);

  const handleTextChange = (value: string) => {
    setText(value);
    if (submitError) setSubmitError(null);
  };

  const handleQuickMessage = (preset: string) => {
    setText(preset);
    if (submitError) setSubmitError(null);
  };

  const handlePhotoSelect = (file: File | undefined) => {
    if (submitError) setSubmitError(null);
    void selectFile(file);
  };

  const handleCaptchaToken = useCallback((token: string | null) => {
    setCaptchaToken(token);
    if (token) setSubmitError(null);
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitInFlightRef.current || submitting || sent) return;

    const normalizedText = text.trim();
    if (!normalizedText) {
      setSubmitError('Введите текст сообщения или выберите быстрый шаблон.');
      return;
    }
    if (compressing) {
      setSubmitError('Дождитесь окончания сжатия фото.');
      return;
    }
    if (!captchaToken) {
      setSubmitError('Пройдите проверку SmartCaptcha перед отправкой.');
      return;
    }
    if (!meta) return;

    submitInFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const formData = new FormData();
      formData.append('text', normalizedText);
      formData.append('captcha_token', captchaToken);
      if (photo && meta.can_attach_photo) {
        formData.append('photo', photo);
      }

      await sendQrMessage(slug, formData);
      removePhoto();
      setSent(true);
    } catch (error: unknown) {
      setSubmitError(describeSendError(error));
      // Токен SmartCaptcha одноразовый: после любой попытки нужен новый.
      setCaptchaToken(null);
      setCaptchaResetKey((value) => value + 1);
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  if (loading) {
    return <LoadingState />;
  }

  if (metaError) {
    const title =
      metaError.kind === 'not_found'
        ? 'Табличка не найдена'
        : metaError.kind === 'blocked'
          ? 'Табличка заблокирована'
          : 'Не удалось открыть табличку';
    return <ErrorState title={title} message={metaError.message} onRetry={retry} />;
  }

  if (!meta) {
    return (
      <ErrorState title="Не удалось открыть табличку" message="Попробуйте обновить страницу." />
    );
  }

  if (sent) {
    return <SuccessState />;
  }

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-md">
        <header className="mb-4 px-1">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white px-3 py-1 text-[11px] font-medium text-blue-700 shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-hidden="true" />
            QR-табличка
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Связаться с водителем
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">
            Выберите готовый вариант или напишите сообщение — владелец получит мгновенное
            уведомление в мессенджере.
          </p>
        </header>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <QuickMessages
              messages={meta.quick_messages}
              selectedText={text}
              disabled={submitting}
              onSelect={handleQuickMessage}
            />

            <div>
              <label
                htmlFor="message-text"
                className="mb-2 block text-xs font-medium text-slate-600"
              >
                Ваше сообщение
              </label>
              <textarea
                id="message-text"
                rows={4}
                maxLength={500}
                value={text}
                disabled={submitting}
                onChange={(event) => handleTextChange(event.target.value)}
                placeholder="Например: вы перекрыли выезд со двора, нужно выехать через 5 минут..."
                className="w-full resize-y rounded-xl border border-slate-300 bg-white p-3 text-base leading-6 text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50"
              />
              <div className="mt-1 flex justify-end text-[11px] text-slate-500">
                <span>{text.length}/500</span>
              </div>
            </div>

            <PhotoAttachment
              enabled={meta.can_attach_photo}
              photo={photo}
              previewUrl={previewUrl}
              compressing={compressing}
              disabled={submitting}
              onSelect={handlePhotoSelect}
              onRemove={removePhoto}
            />

            {photoError && (
              <p
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700"
                role="alert"
              >
                {photoError}
              </p>
            )}

            <SmartCaptchaWidget resetKey={captchaResetKey} onTokenChange={handleCaptchaToken} />

            {submitError && (
              <div
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm leading-5 text-red-700"
                role="alert"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || compressing}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:bg-blue-300"
            >
              {submitting && (
                <span
                  className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                  aria-hidden="true"
                />
              )}
              {submitting ? 'Отправка…' : 'Отправить уведомление'}
            </button>
          </form>
        </section>

        <p className="mt-4 px-2 text-center text-[11px] leading-4 text-slate-400">
          QR-код: {meta.slug}
        </p>
      </div>
    </main>
  );
}
