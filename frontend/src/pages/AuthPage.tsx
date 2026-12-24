import { useEffect, useState, type FormEvent } from 'react';

import { AppLink } from '../components/AppLink';
import { useAuth } from '../hooks/useAuth';
import { navigate } from '../router';
import { describeApiError } from '../utils/errors';

type AuthMode = 'login' | 'register';

interface AuthPageProps {
  mode: AuthMode;
}

function resolveNextPath(): string {
  const raw = new URLSearchParams(window.location.search).get('next');
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/dashboard';
  }
  const pathname = raw.split('?')[0] ?? raw;
  if (pathname === '/login' || pathname === '/register') {
    return '/dashboard';
  }
  return raw;
}

function buildModePath(mode: AuthMode, nextParam: string | null): string {
  const path = mode === 'login' ? '/login' : '/register';
  return nextParam ? `${path}?next=${encodeURIComponent(nextParam)}` : path;
}

/** T8.1: вход и регистрация владельца, хранение JWT. */
export function AuthPage({ mode }: AuthPageProps) {
  const { token, user, loading, login, register } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRegister = mode === 'register';
  const nextPath = resolveNextPath();

  useEffect(() => {
    document.title = isRegister
      ? 'Регистрация — QR-табличка'
      : 'Вход в личный кабинет — QR-табличка';
  }, [isRegister]);

  useEffect(() => {
    if (!loading && token && user) {
      navigate(nextPath, { replace: true });
    }
  }, [loading, token, user, nextPath]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    if (isRegister) {
      const trimmedEmail = email.trim();
      const trimmedPhone = phone.trim();
      if (!trimmedEmail && !trimmedPhone) {
        setError('Укажите email или телефон для регистрации.');
        return;
      }
      if (password.length < 8) {
        setError('Пароль должен быть не короче 8 символов.');
        return;
      }

      setSubmitting(true);
      try {
        await register({
          ...(trimmedEmail ? { email: trimmedEmail } : {}),
          ...(trimmedPhone ? { phone: trimmedPhone } : {}),
          password,
        });
        navigate(nextPath, { replace: true });
      } catch (requestError: unknown) {
        setError(
          describeApiError(requestError, 'Не удалось зарегистрироваться. Попробуйте ещё раз.'),
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setError('Укажите email или телефон.');
      return;
    }
    if (!password) {
      setError('Введите пароль.');
      return;
    }

    setSubmitting(true);
    try {
      await login(trimmedIdentifier, password);
      navigate(nextPath, { replace: true });
    } catch (requestError: unknown) {
      setError(describeApiError(requestError, 'Не удалось войти. Попробуйте ещё раз.'));
    } finally {
      setSubmitting(false);
    }
  };

  const nextParam = new URLSearchParams(window.location.search).get('next');

  return (
    <main className="flex min-h-screen items-start justify-center bg-gradient-to-b from-slate-50 to-blue-50/50 px-4 py-8 sm:items-center">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-[11px] font-medium text-blue-700">
          <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-hidden="true" />
          Личный кабинет владельца
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {isRegister ? 'Регистрация' : 'Вход в кабинет'}
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-slate-600">
          {isRegister
            ? 'Создайте аккаунт, чтобы привязать табличку и получать уведомления в мессенджере.'
            : 'Войдите, чтобы управлять табличками и следить за уведомлениями.'}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 text-sm font-medium">
          <button
            type="button"
            disabled={submitting}
            onClick={() => navigate(buildModePath('login', nextParam), { replace: true })}
            className={`min-h-10 rounded-lg px-3 py-2 transition ${
              !isRegister
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
            aria-pressed={!isRegister}
          >
            Вход
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => navigate(buildModePath('register', nextParam), { replace: true })}
            className={`min-h-10 rounded-lg px-3 py-2 transition ${
              isRegister
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
            aria-pressed={isRegister}
          >
            Регистрация
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          {isRegister ? (
            <>
              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-xs font-medium text-slate-600"
                >
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  disabled={submitting}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="owner@example.com"
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label
                  htmlFor="auth-phone"
                  className="mb-1.5 block text-xs font-medium text-slate-600"
                >
                  Телефон
                </label>
                <input
                  id="auth-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  disabled={submitting}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="+79991234567"
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50"
                />
              </div>
              <p className="-mt-1 text-[11px] leading-4 text-slate-500">
                Достаточно email или телефона — второе поле можно оставить пустым.
              </p>
            </>
          ) : (
            <div>
              <label
                htmlFor="auth-identifier"
                className="mb-1.5 block text-xs font-medium text-slate-600"
              >
                Email или телефон
              </label>
              <input
                id="auth-identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                disabled={submitting}
                onChange={(event) => setIdentifier(event.target.value)}
                placeholder="owner@example.com или +79991234567"
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-xs font-medium text-slate-600"
            >
              Пароль
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              value={password}
              disabled={submitting}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isRegister ? 'Не короче 8 символов' : 'Ваш пароль'}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50"
            />
          </div>

          {error && (
            <div
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm leading-5 text-red-700"
              role="alert"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:bg-blue-300"
          >
            {submitting && (
              <span
                className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                aria-hidden="true"
              />
            )}
            {submitting
              ? isRegister
                ? 'Создаём аккаунт…'
                : 'Входим…'
              : isRegister
                ? 'Зарегистрироваться'
                : 'Войти'}
          </button>
        </form>

        <div className="mt-5 text-center">
          <AppLink
            to="/"
            className="inline-flex min-h-10 items-center text-xs font-medium text-slate-600 hover:text-blue-700 hover:underline"
          >
            На главную
          </AppLink>
        </div>
      </section>
    </main>
  );
}
