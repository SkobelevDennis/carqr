import type { AuthResponse, User } from '../types/api';
import { apiJson } from './http';

export interface RegisterRequest {
  email?: string;
  phone?: string;
  password: string;
}

export function loginRequest(identifier: string, password: string): Promise<AuthResponse> {
  return apiJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: { identifier, password },
  });
}

export function registerRequest(payload: RegisterRequest): Promise<AuthResponse> {
  return apiJson<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchMe(token: string, signal?: AbortSignal): Promise<User> {
  const response = await apiJson<{ user: User }>('/api/auth/me', { token, signal });
  return response.user;
}
