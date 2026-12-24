import { useEffect, type ReactNode } from 'react';

import { useAuth } from '../hooks/useAuth';
import { navigate } from '../router';
import { LoadingState } from './FormStates';

interface RequireAuthProps {
  children: ReactNode;
}

/** T8.1: защищённые роуты ЛК — без валидной сессии уводим на экран входа. */
export function RequireAuth({ children }: RequireAuthProps) {
  const { token, user, loading } = useAuth();

  useEffect(() => {
    if (loading || (token && user)) return;
    // В StrictMode эффект может выполниться повторно до обновления роута:
    // не уводим повторно с экрана входа и не вкладываем next сам в себя.
    const { pathname, search } = window.location;
    if (pathname === '/login' || pathname === '/register') return;
    navigate(`/login?next=${encodeURIComponent(`${pathname}${search}`)}`, { replace: true });
  }, [loading, token, user]);

  if (loading || !token || !user) {
    return <LoadingState label="Проверка входа…" />;
  }

  return <>{children}</>;
}
