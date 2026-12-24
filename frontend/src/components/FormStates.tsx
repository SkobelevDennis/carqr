interface LoadingStateProps {
  label?: string;
}

/** T7.8: экран загрузки метаданных. */
export function LoadingState({ label = 'Загрузка данных таблички…' }: LoadingStateProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm"
        role="status"
        aria-live="polite"
      >
        <div
          className="mx-auto mb-4 h-9 w-9 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600"
          aria-hidden="true"
        />
        <p className="text-sm text-slate-600">{label}</p>
      </div>
    </main>
  );
}

interface ErrorStateProps {
  title: string;
  message: string;
  onRetry?: () => void;
}

/** T7.8: экран ошибки загрузки/недоступности таблички. */
export function ErrorState({ title, message, onRetry }: ErrorStateProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm"
        role="alert"
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-2xl">
          <span aria-hidden="true">⚠️</span>
        </div>
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">{message}</p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-11 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700 active:bg-blue-800"
            >
              Попробовать снова
            </button>
          )}
          <a
            href="/"
            className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            На главную
          </a>
        </div>
      </section>
    </main>
  );
}

/** T7.8: экран успешной отправки (повторная отправка с него невозможна). */
export function SuccessState() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section
        className="w-full max-w-md rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm"
        role="status"
        aria-live="polite"
      >
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">
          <span aria-hidden="true">✓</span>
        </div>
        <h1 className="text-xl font-bold text-emerald-900">Сообщение отправлено!</h1>
        <p className="mt-2 text-sm leading-6 text-emerald-800">
          Водитель получил мгновенное уведомление в мессенджере.
        </p>
        <p className="mt-4 text-xs leading-5 text-slate-500">
          Страницу можно закрыть. Повторно отправить это же сообщение с этой страницы нельзя.
        </p>
      </section>
    </main>
  );
}
