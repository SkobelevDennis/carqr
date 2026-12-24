import { useMemo, useSyncExternalStore } from 'react';

import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './components/RequireAuth';
import { ActivatePage } from './pages/ActivatePage';
import { AuthPage } from './pages/AuthPage';
import { BillingSuccessPage } from './pages/BillingSuccessPage';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { QrDetailPage } from './pages/QrDetailPage';
import { SendMessagePage } from './pages/SendMessagePage';
import { parseRoute, subscribeToRoute } from './router';

function getLocationPathname(): string {
  return window.location.pathname;
}

function AppRoutes() {
  // useSyncExternalStore, в отличие от подписки в useEffect, не теряет навигацию,
  // вызванную из эффектов дочерних компонентов при первом монтировании.
  const pathname = useSyncExternalStore(subscribeToRoute, getLocationPathname);
  const route = useMemo(() => parseRoute(pathname), [pathname]);

  switch (route.name) {
    case 'send':
      return <SendMessagePage key={route.slug} slug={route.slug} />;
    case 'activate':
      return <ActivatePage key={route.slug} slug={route.slug} />;
    case 'auth':
      return <AuthPage key={route.mode} mode={route.mode} />;
    case 'dashboard':
      return (
        <RequireAuth>
          <DashboardPage />
        </RequireAuth>
      );
    case 'qrDetail':
      return (
        <RequireAuth>
          <QrDetailPage key={route.slug} slug={route.slug} />
        </RequireAuth>
      );
    case 'billingSuccess':
      return (
        <RequireAuth>
          <BillingSuccessPage />
        </RequireAuth>
      );
    case 'home':
      return <HomePage />;
    case 'notFound':
      return <NotFoundPage />;
  }
}

/** T7.1 + T8.1: клиентский роутинг и провайдер авторизации. */
export function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
