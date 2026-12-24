import { useEffect } from 'react';

import { AppLink } from '../components/AppLink';
import { useAuth } from '../hooks/useAuth';

export function HomePage() {
  const { token, user, loading } = useAuth();

  useEffect(() => {
    document.title = 'QR-табличка — связь с водителем';
  }, []);

  const loggedIn = !loading && Boolean(token && user);

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">
          <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-hidden="true" />
          Сервис QR-табличек
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">QR-табличка</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Отсканируйте QR-код на табличке, чтобы мгновенно отправить уведомление владельцу
          автомобиля в Telegram, VK или MAX.
        </p>
        <p className="mt-4 text-xs leading-5 text-slate-500">
          Если вы владелец таблички, войдите в личный кабинет: там можно активировать табличку,
          подключить мессенджер, следить за уведомлениями и оплатить подписку.
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <AppLink
            to={loggedIn ? '/dashboard' : '/login'}
            className="flex min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
          >
            {loggedIn ? 'Перейти в личный кабинет' : 'Войти в личный кабинет'}
          </AppLink>
          {!loggedIn && (
            <AppLink
              to="/register"
              className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              Зарегистрироваться
            </AppLink>
          )}
        </div>
      </section>
    </main>
  );
}
