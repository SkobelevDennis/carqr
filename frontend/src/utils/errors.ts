import { ApiError } from '../api/http';

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Неверный email/телефон или пароль.',
  EMAIL_TAKEN: 'Пользователь с таким email уже зарегистрирован.',
  PHONE_TAKEN: 'Пользователь с таким телефоном уже зарегистрирован.',
  UNAUTHORIZED: 'Сессия истекла или недействительна. Войдите снова.',
  QR_ALREADY_ACTIVATED: 'Табличка уже активирована другим аккаунтом.',
  QR_NOT_FOUND: 'Табличка не найдена.',
  QR_BLOCKED: 'Табличка заблокирована.',
  MESSAGE_NOT_FOUND: 'Сообщение не найдено. Обновите историю уведомлений.',
  PAYMENT_NOT_CONFIGURED: 'Оплата временно недоступна: платёжный провайдер не настроен.',
  PAYMENT_PROVIDER_ERROR: 'Платёжный сервис временно недоступен. Попробуйте позже.',
};

/** Человекочитаемое сообщение для ошибок API в ЛК. */
export function describeApiError(error: unknown, fallback?: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION_ERROR' || error.code === 'INVALID_SLUG') {
      return error.message;
    }
    const known = ERROR_MESSAGES[error.code];
    if (known) return known;
    return error.message || fallback || `Не удалось выполнить запрос (код ${error.status}).`;
  }
  return fallback || 'Не удалось выполнить запрос. Проверьте подключение к интернету и повторите.';
}

export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}
