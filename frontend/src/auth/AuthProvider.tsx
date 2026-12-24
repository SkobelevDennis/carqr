import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { fetchMe, loginRequest, registerRequest } from '../api/auth';
import { ApiError } from '../api/http';
import type { User } from '../types/api';
import { AuthContext, type AuthContextValue, type RegisterPayload } from './auth-context';
import { clearStoredToken, getStoredToken, setStoredToken } from './token';

interface AuthProviderProps {
  children: ReactNode;
}

/** T8.1: хранение JWT и состояния текущего пользователя для ЛК. */
export function AuthProvider({ children }: AuthProviderProps) {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(() => getStoredToken() !== null);

  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    fetchMe(token)
      .then((currentUser) => {
        if (cancelled) return;
        setUser(currentUser);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          clearStoredToken();
          setToken(null);
          setUser(null);
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const login = useCallback(async (identifier: string, password: string) => {
    const result = await loginRequest(identifier, password);
    setStoredToken(result.token);
    setUser(result.user);
    setToken(result.token);
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const result = await registerRequest(payload);
    setStoredToken(result.token);
    setUser(result.user);
    setToken(result.token);
  }, []);

  const logout = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setUser(null);
    setLoading(false);
  }, []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    if (!token) return null;
    try {
      const currentUser = await fetchMe(token);
      setUser(currentUser);
      return currentUser;
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 401) {
        clearStoredToken();
        setToken(null);
        setUser(null);
      }
      throw error;
    }
  }, [token]);

  const value = useMemo<AuthContextValue>(
    () => ({ token, user, loading, login, register, logout, refreshUser }),
    [token, user, loading, login, register, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
