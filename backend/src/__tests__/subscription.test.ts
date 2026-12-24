import { describe, expect, it } from 'vitest';
import { isSubscriptionActive } from '../lib/subscription.js';

describe('isSubscriptionActive', () => {
  const now = new Date('2026-12-16T12:00:00.000Z');

  it('NULL / undefined — бесплатный тариф (false)', () => {
    expect(isSubscriptionActive(null, now)).toBe(false);
    expect(isSubscriptionActive(undefined, now)).toBe(false);
  });

  it('дата в прошлом — false', () => {
    expect(isSubscriptionActive(new Date(now.getTime() - 1), now)).toBe(false);
  });

  it('дата ровно сейчас — false (строгое сравнение)', () => {
    expect(isSubscriptionActive(new Date(now.getTime()), now)).toBe(false);
  });

  it('дата в будущем — true', () => {
    expect(isSubscriptionActive(new Date(now.getTime() + 1), now)).toBe(true);
  });
});
