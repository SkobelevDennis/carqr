import type { QrStatus } from '../types/api';

const LABELS: Record<QrStatus, string> = {
  ACTIVE: 'Активна',
  NEW: 'Не активирована',
  BLOCKED: 'Заблокирована',
};

const STYLES: Record<QrStatus, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-800',
  NEW: 'bg-amber-100 text-amber-800',
  BLOCKED: 'bg-red-100 text-red-800',
};

export function QrStatusBadge({ status }: { status: QrStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${STYLES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
