export type Route =
  | { name: 'home' }
  | { name: 'send'; slug: string }
  | { name: 'activate'; slug: string }
  | { name: 'auth'; mode: 'login' | 'register' }
  | { name: 'dashboard' }
  | { name: 'qrDetail'; slug: string }
  | { name: 'billingSuccess' }
  | { name: 'notFound' };

const NAVIGATE_EVENT = 'carqr:navigate';

function decodeSlug(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function parseRoute(pathname: string): Route {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  if (normalized === '/') {
    return { name: 'home' };
  }

  if (normalized === '/login') {
    return { name: 'auth', mode: 'login' };
  }

  if (normalized === '/register') {
    return { name: 'auth', mode: 'register' };
  }

  if (normalized === '/dashboard') {
    return { name: 'dashboard' };
  }

  if (normalized === '/billing/success') {
    return { name: 'billingSuccess' };
  }

  const sendMatch = /^\/q\/([^/]+)$/.exec(normalized);
  if (sendMatch?.[1]) {
    const slug = decodeSlug(sendMatch[1]);
    return slug ? { name: 'send', slug } : { name: 'notFound' };
  }

  const activateMatch = /^\/activate\/([^/]+)$/.exec(normalized);
  if (activateMatch?.[1]) {
    const slug = decodeSlug(activateMatch[1]);
    return slug ? { name: 'activate', slug } : { name: 'notFound' };
  }

  const qrDetailMatch = /^\/dashboard\/qr\/([^/]+)$/.exec(normalized);
  if (qrDetailMatch?.[1]) {
    const slug = decodeSlug(qrDetailMatch[1]);
    return slug ? { name: 'qrDetail', slug } : { name: 'notFound' };
  }

  return { name: 'notFound' };
}

export interface NavigateOptions {
  replace?: boolean;
}

export function navigate(path: string, options: NavigateOptions = {}): void {
  if (options.replace) {
    window.history.replaceState(null, '', path);
  } else {
    window.history.pushState(null, '', path);
  }
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
  window.scrollTo?.({ top: 0, left: 0 });
}

export function subscribeToRoute(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(NAVIGATE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(NAVIGATE_EVENT, onChange);
  };
}
