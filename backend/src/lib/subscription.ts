/**
 * Подписка активна, если subscription_until строго больше текущего момента.
 * NULL / отсутствие пользователя = бесплатный тариф (без фото).
 */
export function isSubscriptionActive(
  subscriptionUntil: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  return subscriptionUntil instanceof Date && subscriptionUntil.getTime() > now.getTime();
}
