import type { BindingSummary } from '../repositories/messenger-binding.repository.js';
import type { MessageRecord } from '../repositories/messages.repository.js';
import type { QrSummary } from '../repositories/qr.repository.js';
import type { UserPublic } from '../repositories/user.repository.js';
import { isSubscriptionActive } from './subscription.js';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoOrNull(value: Date | string | null): string | null {
  return value === null ? null : toIso(value);
}

/** Публичное представление пользователя (snake_case по контракту API, без password_hash). */
export function serializeUser(user: UserPublic) {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    subscription_until: toIsoOrNull(user.subscriptionUntil),
    subscription_active: isSubscriptionActive(user.subscriptionUntil),
    created_at: toIso(user.createdAt),
    updated_at: toIso(user.updatedAt),
  };
}

/** Представление QR-кода владельца (ЛК и ответ активации). */
export function serializeQr(qr: QrSummary) {
  return {
    slug: qr.slug,
    status: qr.status,
    photo_enabled: qr.photoEnabled,
    activated_at: toIsoOrNull(qr.activatedAt),
    created_at: toIso(qr.createdAt),
  };
}

/** Представление привязки мессенджера в ЛК (без chat_id). */
export function serializeBinding(binding: BindingSummary) {
  return {
    platform: binding.platform,
    username: binding.username,
    is_primary: binding.isPrimary,
    created_at: toIso(binding.createdAt),
  };
}

/** Представление записи из messages_log для истории уведомлений в ЛК. */
export function serializeMessage(message: MessageRecord) {
  return {
    id: message.id,
    sender_ip: message.senderIp,
    sender_fingerprint: message.senderFingerprint,
    has_photo: message.hasPhoto,
    is_blocked_sender: message.isBlockedSender,
    created_at: toIso(message.createdAt),
  };
}
