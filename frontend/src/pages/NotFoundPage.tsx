import { useEffect } from 'react';

export function NotFoundPage() {
  useEffect(() => {
    document.title = 'Страница не найдена — QR-табличка';
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="mb-4 text-4xl font-black text-slate-300" aria-hidden="true">
          404
        </div>
        <h1 className="text-xl font-bold text-slate-900">Страница не найдена</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Проверьте адрес или отсканируйте QR-код на табличке ещё раз.
        </p>
        <a
          href="/"
          className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700"
        >
          На главную
        </a>
      </section>
    </main>
  );
}
