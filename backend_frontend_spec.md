# Техническая спецификация: Бэкенд (Node.js) и Фронтенд (React)

## 1. SQL-схема базы данных (PostgreSQL)

```sql
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TYPE qr_status AS ENUM ('NEW', 'ACTIVE', 'BLOCKED');
CREATE TYPE messenger_platform AS ENUM ('TELEGRAM', 'VK', 'MAX', 'WHATSAPP');

-- 1. Пользователи (владельцы табличек)
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE,
    phone VARCHAR(32) UNIQUE,
    subscription_until TIMESTAMPTZ NULL, -- NULL или < NOW() = бесплатный тариф (без фото)
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Пул QR-кодов (таблички для маркетплейсов)
CREATE TABLE qr_codes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    slug VARCHAR(16) UNIQUE NOT NULL, -- Короткий код в URL: https://domain.ru/q/{slug}
    user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    status qr_status NOT NULL DEFAULT 'NEW',
    batch_id VARCHAR(64) NULL, -- Идентификатор партии печати (например, 'ozon_batch_01')
    activated_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_qr_codes_slug ON qr_codes(slug);
CREATE INDEX idx_qr_codes_user_id ON qr_codes(user_id);

-- 3. Привязанные мессенджеры (Deep Linking)
CREATE TABLE messenger_bindings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform messenger_platform NOT NULL,
    chat_id VARCHAR(128) NOT NULL, -- ID чата/пользователя в конкретном мессенджере
    username VARCHAR(128) NULL,
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, platform)
);

-- 4. Временные токены для привязки ботов через Deep Link (/start <token>)
CREATE TABLE bot_link_tokens (
    token VARCHAR(64) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform messenger_platform NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

-- 5. Лог отправок и защита от спама / бан-лист
CREATE TABLE messages_log (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    qr_code_id UUID NOT NULL REFERENCES qr_codes(id) ON DELETE CASCADE,
    sender_ip INET NOT NULL,
    sender_fingerprint VARCHAR(128) NULL,
    has_photo BOOLEAN NOT NULL DEFAULT FALSE,
    is_blocked_sender BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_messages_log_qr_ip ON messages_log(qr_code_id, sender_ip, created_at);
```

---

## 2. Спецификация REST API (Node.js / Express или Fastify)

### Публичные эндпоинты (для сканирующего прохожего)

#### `GET /api/qr/:slug`
Проверка статуса QR-кода при сканировании.
* **Логика:**
  * Если `status === 'NEW'` -> вернуть `{ status: 'NEW' }` (фронтенд редиректит на экран активации).
  * Если `status === 'BLOCKED'` -> вернуть HTTP 403 `{ error: 'QR_BLOCKED' }`.
  * Если `status === 'ACTIVE'` -> проверить `users.subscription_until > NOW()`.
* **Ответ `200 OK` (для ACTIVE):**
```json
{
  "status": "ACTIVE",
  "slug": "a8f92k1",
  "can_attach_photo": true,
  "quick_messages": [
    "Ваша машина мешает выезду",
    "Работает эвакуатор!",
    "У вас открыто окно / фары",
    "Машину задели на парковке"
  ]
}
```

#### `POST /api/qr/:slug/message`
Отправка сообщения (и опционально фото) владельцу.
* **Формат запроса:** `multipart/form-data`
  * `text` (string, required, max 500 chars)
  * `captcha_token` (string, required — токен Yandex SmartCaptcha)
  * `fingerprint` (string, optional)
  * `photo` (file, optional, max 5MB, `image/jpeg` | `image/png` | `image/webp`)
* **Логика обработки (Middleware & Controller):**
  1. Проверка `captcha_token` через API SmartCaptcha.
  2. Проверка Rate Limit (Redis или `messages_log`: не более 3 запросов/мин с IP, не более 5/час на один `slug`).
  3. Проверка, не заблокирован ли `sender_ip` / `fingerprint` владельцем этого QR.
  4. Если приложен файл `photo`: проверить `can_attach_photo === true`. Если подписки нет — вернуть `403 SUBSCRIPTION_REQUIRED`.
  5. Найти активные привязки в `messenger_bindings` (приоритет `is_primary = true`).
  6. Отправить текст + буфер изображения (`req.file.buffer`) в API соответствующего бота (Telegram / VK / MAX).
  7. Файл **не сохраняется на диск/S3**, буфер очищается сборщиком мусора.
  8. Записать событие в `messages_log`.
* **Ответ `200 OK`:** `{ "success": true, "delivered_to": "TELEGRAM" }`

---

### Приватные эндпоинты (Личный кабинет владельца)

#### `POST /api/qr/:slug/activate`
Первичная привязка купленной таблички к аккаунту пользователя (требует JWT авторизации).
* **Логика:** Атомарно переводит `qr_codes.status` из `NEW` в `ACTIVE`, записывает `user_id` и `activated_at`.

#### `POST /api/bots/link-token`
Генерация одноразового токена для кнопки «Подключить Telegram / VK / MAX».
* **Тело запроса:** `{ "platform": "TELEGRAM" }`
* **Ответ `200 OK`:**
```json
{
  "deep_link": "https://t.me/YourCarNotifyBot?start=lnk_9f8a7b6c",
  "expires_in": 600
}
```

#### `POST /api/webhooks/telegram` | `/vk` | `/max`
Вебхуки от мессенджеров:
1. Обработка команды `/start lnk_9f8a7b6c` -> поиск в `bot_link_tokens`, создание/обновление записи в `messenger_bindings`, удаление токена.
2. Обработка нажатия inline-кнопки `block_sender:{message_log_id}` под входящим уведомлением -> установка `is_blocked_sender = true` в `messages_log`.

#### `POST /api/billing/subscribe`
Инициализация оплаты годовой подписки (например, через ЮKassa / CloudPayments) и вебхук `/api/webhooks/payment` для продления `users.subscription_until = GREATEST(COALESCE(subscription_until, NOW()), NOW()) + INTERVAL '1 year'`.

---

## 3. Код фронтенд-формы (React + TypeScript) со сжатием фото

```tsx
import React, { useEffect, useState } from 'react';

interface QrMetaResponse {
  status: 'NEW' | 'ACTIVE' | 'BLOCKED';
  slug: string;
  can_attach_photo: boolean;
  quick_messages: string[];
}

/**
 * Сжатие изображения на клиенте через HTML5 Canvas
 * Уменьшает фото до maxSide (1280px) и конвертирует в JPEG (quality 0.8)
 */
async function compressImage(file: File, maxSide = 1280, quality = 0.8): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;

      if (width > maxSide || height > maxSide) {
        if (width > height) {
          height = Math.round((height * maxSide) / width);
          width = maxSide;
        } else {
          width = Math.round((width * maxSide) / height);
          height = maxSide;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas context unavailable'));

      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob) return reject(new Error('Compression failed'));
          const compressedFile = new File([blob], 'photo.jpg', {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
          resolve(compressedFile);
        },
        'image/jpeg',
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Invalid image file'));
    };

    img.src = url;
  });
}

export const SendMessagePage: React.FC<{ slug: string }> = ({ slug }) => {
  const [meta, setMeta] = useState<QrMetaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/qr/${slug}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('QR-код не найден или заблокирован');
        return res.json();
      })
      .then((data: QrMetaResponse) => {
        if (data.status === 'NEW') {
          window.location.href = `/activate/${slug}`;
          return;
        }
        setMeta(data);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [slug]);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setCompressing(true);
    try {
      const compressed = await compressImage(file, 1280, 0.8);
      setPhoto(compressed);
      setPreviewUrl(URL.createObjectURL(compressed));
    } catch {
      setError('Не удалось обработать изображение. Попробуйте другое фото.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) {
      setError('Введите текст сообщения или выберите быстрый шаблон');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('text', text.trim());
      // В продакшене подставить реальный токен от виджета SmartCaptcha
      formData.append('captcha_token', 'SMARTCAPTCHA_TOKEN_HERE');

      if (photo && meta?.can_attach_photo) {
        formData.append('photo', photo);
      }

      const res = await fetch(`/api/qr/${slug}/message`, {
        method: 'POST',
        body: formData,
      });

      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.message || 'Ошибка при отправке сообщения');
      }

      setSent(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="p-6 text-center">Загрузка визитки...</div>;
  if (error && !meta) return <div className="p-6 text-red-600 text-center">{error}</div>;
  if (sent) {
    return (
      <div className="max-w-md mx-auto p-6 text-center bg-green-50 rounded-xl mt-10">
        <h2 className="text-xl font-bold text-green-800 mb-2">Сообщение отправлено!</h2>
        <p className="text-green-700 text-sm">
          Водитель получил мгновенное уведомление в мессенджер.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto p-4">
      <h1 className="text-xl font-bold mb-1">Связаться с водителем</h1>
      <p className="text-sm text-gray-500 mb-4">
        Выберите готовый вариант или напишите сообщение
      </p>

      {/* Быстрые шаблоны */}
      <div className="flex flex-wrap gap-2 mb-4">
        {meta?.quick_messages.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setText(preset)}
            className="text-xs bg-gray-100 hover:bg-gray-200 text-gray-800 px-3 py-1.5 rounded-full transition"
          >
            {preset}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <textarea
          rows={3}
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Например: Вы перекрыли выезд со двора, нужно выехать через 5 минут..."
          className="w-full border border-gray-300 rounded-lg p-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />

        {/* Блок прикрепления фото (Paywall check) */}
        {meta?.can_attach_photo ? (
          <div className="border border-dashed border-gray-300 rounded-lg p-3">
            <label className="block text-sm font-medium text-gray-700 cursor-pointer">
              <span>{compressing ? 'Сжатие фото...' : '📷 Прикрепить фото с места'}</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={compressing || submitting}
                onChange={handlePhotoChange}
                className="hidden"
              />
            </label>
            {previewUrl && (
              <div className="mt-2 relative">
                <img
                  src={previewUrl}
                  alt="Предпросмотр"
                  className="max-h-40 rounded-md object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPhoto(null);
                    setPreviewUrl(null);
                  }}
                  className="mt-1 text-xs text-red-600 underline"
                >
                  Удалить фото
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 text-xs text-gray-500 flex items-center justify-between">
            <span>🔒 Прикрепление фото отключено владельцем визитки</span>
          </div>
        )}

        {error && <div className="text-sm text-red-600">{error}</div>}

        <button
          type="submit"
          disabled={submitting || compressing}
          className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white font-medium py-3 rounded-lg transition"
        >
          {submitting ? 'Отправка...' : 'Отправить уведомление'}
        </button>
      </form>
    </div>
  );
};
```
