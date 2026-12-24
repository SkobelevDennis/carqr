import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { createLinkToken, type LinkPlatform } from '../repositories/bot-link.repository.js';

export const LINK_TOKEN_TTL_SECONDS = 600;

export interface IssuedLinkToken {
  deep_link: string;
  expires_in: number;
}

/** T4.1: одноразовый токен вида lnk_<32 hex> (вмещается в VARCHAR(64)). */
export function generateLinkToken(): string {
  return `lnk_${randomBytes(16).toString('hex')}`;
}

export function buildDeepLink(platform: LinkPlatform, token: string): string {
  const encoded = encodeURIComponent(token);
  switch (platform) {
    case 'TELEGRAM':
      return `https://t.me/${encodeURIComponent(env.TELEGRAM_BOT_USERNAME)}?start=${encoded}`;
    case 'VK':
      return `https://vk.me/${encodeURIComponent(env.VK_BOT_USERNAME)}?ref=${encoded}`;
    case 'MAX':
      return `https://max.ru/${encodeURIComponent(env.MAX_BOT_USERNAME)}?start=${encoded}`;
  }
}

export async function issueLinkToken(
  userId: string,
  platform: LinkPlatform,
): Promise<IssuedLinkToken> {
  const token = generateLinkToken();
  await createLinkToken({
    token,
    userId,
    platform,
    expiresInSeconds: LINK_TOKEN_TTL_SECONDS,
  });
  return {
    deep_link: buildDeepLink(platform, token),
    expires_in: LINK_TOKEN_TTL_SECONDS,
  };
}
