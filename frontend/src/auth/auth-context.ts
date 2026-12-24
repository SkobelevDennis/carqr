import { createContext } from 'react';

import type { User } from '../types/api';

export interface RegisterPayload {
  email?: string;
  phone?: string;
  password: string;
}

export interface AuthContextValue {
  token: string | null;
  user: User | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<User | null>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
