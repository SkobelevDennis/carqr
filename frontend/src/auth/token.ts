const TOKEN_STORAGE_KEY = 'carqr.auth.token';

/** T8.1: чтение JWT из localStorage (ошибки приватного режима не ломают приложение). */
export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // При недоступном localStorage сессия живёт до перезагрузки страницы.
  }
}

export function clearStoredToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}
