import type { BindingItem, MessageItem, MessagesPage, QrItem } from '../types/api';
import { apiJson } from './http';

export interface PatchQrRequest {
  status?: 'ACTIVE' | 'BLOCKED';
  photo_enabled?: boolean;
}

export async function fetchMyQr(token: string, signal?: AbortSignal): Promise<QrItem[]> {
  const response = await apiJson<{ items: QrItem[] }>('/api/me/qr', { token, signal });
  return response.items;
}

export function fetchMessages(
  token: string,
  slug: string,
  limit: number,
  offset: number,
): Promise<MessagesPage> {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  return apiJson<MessagesPage>(
    `/api/me/qr/${encodeURIComponent(slug)}/messages?${query.toString()}`,
    { token },
  );
}

export function patchQr(token: string, slug: string, patch: PatchQrRequest): Promise<QrItem> {
  return apiJson<QrItem>(`/api/me/qr/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    token,
    body: patch,
  });
}

export async function fetchBindings(token: string, signal?: AbortSignal): Promise<BindingItem[]> {
  const response = await apiJson<{ items: BindingItem[] }>('/api/me/bindings', { token, signal });
  return response.items;
}

export function blockMessageSender(
  token: string,
  slug: string,
  messageId: string,
): Promise<MessageItem> {
  return apiJson<MessageItem>(
    `/api/me/qr/${encodeURIComponent(slug)}/messages/${encodeURIComponent(messageId)}/block`,
    { method: 'POST', token },
  );
}
