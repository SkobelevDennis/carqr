import type { SubscriptionPaymentResponse } from '../types/api';
import { apiJson } from './http';

export function createSubscriptionPayment(token: string): Promise<SubscriptionPaymentResponse> {
  return apiJson<SubscriptionPaymentResponse>('/api/billing/subscribe', {
    method: 'POST',
    token,
  });
}
