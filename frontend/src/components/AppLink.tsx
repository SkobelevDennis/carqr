import type { MouseEvent, ReactNode } from 'react';

import { navigate } from '../router';

interface AppLinkProps {
  to: string;
  className?: string;
  children: ReactNode;
  'aria-label'?: string;
}

/** Внутренняя ссылка с SPA-переходом и обычным fallback по href для средних кнопок/новой вкладки. */
export function AppLink({ to, className, children, 'aria-label': ariaLabel }: AppLinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };

  return (
    <a href={to} onClick={handleClick} className={className} aria-label={ariaLabel}>
      {children}
    </a>
  );
}
