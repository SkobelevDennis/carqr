import type { QrItem, QrMetaResponse, SendMessageResponse } from '../types/api';
import { ApiError, apiJson, parseApiError } from './http';

export { ApiError };

export async function fetchQrMeta(slug: string, signal?: AbortSignal): Promise<QrMetaResponse> {
  const response = await fetch(`/api/qr/${encodeURIComponent(slug)}`, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    throw await parseApiError(response);
  }
  return (await response.json()) as QrMetaResponse;
}

export async function sendQrMessage(
  slug: string,
  formData: FormData,
): Promise<SendMessageResponse> {
  const response = await fetch(`/api/qr/${encodeURIComponent(slug)}/message`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: formData,
  });
  if (!response.ok) {
    throw await parseApiError(response);
  }
  return (await response.json()) as SendMessageResponse;
}

/** T8.2: привязка таблички NEW к аккаунту владельца (требует JWT). */
export function activateQr(slug: string, token: string): Promise<QrItem> {
  return apiJson<QrItem>(`/api/qr/${encodeURIComponent(slug)}/activate`, {
    method: 'POST',
    token,
  });
}
