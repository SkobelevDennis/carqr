export type QrStatus = 'NEW' | 'ACTIVE' | 'BLOCKED';

export interface ActiveQrMeta {
  status: 'ACTIVE';
  slug: string;
  can_attach_photo: boolean;
  quick_messages: string[];
}

export interface NewQrMeta {
  status: 'NEW';
}

export type QrMetaResponse = ActiveQrMeta | NewQrMeta;

export interface SendMessageResponse {
  success: true;
  delivered_to: string;
}

export interface User {
  id: string;
  email: string | null;
  phone: string | null;
  subscription_until: string | null;
  subscription_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface QrItem {
  slug: string;
  status: QrStatus;
  photo_enabled: boolean;
  activated_at: string | null;
  created_at: string;
}

export interface MessageItem {
  id: string;
  sender_ip: string;
  sender_fingerprint: string | null;
  has_photo: boolean;
  is_blocked_sender: boolean;
  created_at: string;
}

export interface MessagesPage {
  items: MessageItem[];
  limit: number;
  offset: number;
  total: number;
}

export type MessengerPlatform = 'TELEGRAM' | 'VK' | 'MAX';

export interface BindingItem {
  platform: MessengerPlatform | 'WHATSAPP';
  username: string | null;
  is_primary: boolean;
  created_at: string;
}

export interface LinkTokenResponse {
  deep_link: string;
  expires_in: number;
}

export interface SubscriptionPaymentResponse {
  payment_id: string;
  status: string;
  confirmation_url: string;
  amount: number;
  currency: string;
}
