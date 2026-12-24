import type { LinkTokenResponse, MessengerPlatform } from '../types/api';
import { apiJson } from './http';

export function requestLinkToken(
  token: string,
  platform: MessengerPlatform,
): Promise<LinkTokenResponse> {
  return apiJson<LinkTokenResponse>('/api/bots/link-token', {
    method: 'POST',
    token,
    body: { platform },
  });
}
