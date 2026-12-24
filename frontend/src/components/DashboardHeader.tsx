import { useAuth } from '../hooks/useAuth';
import { navigate } from '../router';
import { formatUserContact } from '../utils/format';
import { AppLink } from './AppLink';

interface DashboardHeaderProps {
  backTo?: string;
  backLabel?: string;
}

/** Шапка ЛК: бренд, текущий пользователь и выход. */
export function DashboardHeader({ backTo, backLabel = 'В кабинет' }: DashboardHeaderProps) {
  const { user, logout } = useAuth();

  const handleLogout = () => {
    logout();
    navigate('/', { replace: true });
  };

  return (
    <header className="mb-5">
      <div className="flex items-center justify-between gap-3">
        <AppLink
          to="/dashboard"
          className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white px-3 py-1 text-xs font-semibold text-blue-700 shadow-sm"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-hidden="true" />
          QR-табличка · ЛК
        </AppLink>
        <button
          type="button"
          onClick={handleLogout}
          className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
        >
          Выйти
        </button>
      </div>

      {backTo && (
        <AppLink
          to={backTo}
          className="mt-3 inline-flex min-h-9 items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
        >
          <span aria-hidden="true">←</span> {backLabel}
        </AppLink>
      )}

      {user && <p className="mt-3 truncate text-xs text-slate-500">{formatUserContact(user)}</p>}
    </header>
  );
}
