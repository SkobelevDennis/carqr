# Документация

- [`../backend_frontend_spec.md`](../backend_frontend_spec.md) — техническая спецификация (источник требований).
- [`../WORK_PLAN.md`](../WORK_PLAN.md) — план работ, статусы и журнал выполнения.
- [`../README.md`](../README.md) — структура репозитория, запуск, команды.

## Соглашения репозитория

- **Монорепозиторий без npm workspaces:** `backend/` и `frontend/` — независимые пакеты со своими `package.json` и lock-файлами; корневой `package.json` содержит скрипты-оркестраторы и общие dev-зависимости (ESLint, Prettier).
- **Docker-сборка:** контекст сборки обоих образов — корень репозитория (нужен доступ к `db/migrations`). В `backend/Dockerfile` и `frontend/Dockerfile` стадии: `dev` (hot reload), `build`, `prod`.
- **Конфигурация:** только через переменные окружения, валидация zod в `backend/src/config/env.ts`; `.env` в git не попадает.
- **Ошибки API:** единый JSON `{ "error": "CODE", "message": "..." }`; ошибки с ожидаемым статусом бросаются как `HttpError`.
- **Логи:** pino (`service: carqr-backend`), в dev — `pino-pretty`, request-id из `x-request-id` или `randomUUID()`. Чувствительные поля (`password`, `secret`, `token`, `captcha_token`, `text`, `fingerprint`, `senderIp`, `chatId` и др.) редактируются через `redact` (`[REDACTED]`); `pino-http` сериализаторы пишут только `req.id/method/url` (без query) и `res.statusCode`, без заголовков, тела и IP.
- **Миграции БД:** `db/migrations` в формате `node-pg-migrate` (SQL), применённые миграции хранятся в таблице `pgmigrations`; служебные скрипты БД (`db:reset`, `db:seed`, `db:verify`) — в `backend/src/scripts/`.
- **Код-стайл:** Prettier (`singleQuote`, `printWidth: 100`, `trailingComma: all`); ESLint flat config в корне; TypeScript strict.

## Слои бэкенда

| Слой              | Каталог                    | Ответственность                                                                                                         |
| ----------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Конфиг            | `backend/src/config`       | env (zod), `quick_messages`                                                                                             |
| Доступ к данным   | `backend/src/db`           | пул PG, Redis                                                                                                           |
| Репозитории       | `backend/src/repositories` | SQL-запросы (qr_codes, messenger_bindings, bot_link_tokens, users, messages_log, payments)                              |
| Инфраструктура    | `backend/src/lib`          | логгер с `redact`, `HttpError`, rate limit (Redis Lua), JWT/пароли, презентеры, webhook-хелперы, `isSubscriptionActive` |
| Схемы запросов    | `backend/src/schemas`      | zod-валидация и форматирование ошибок                                                                                   |
| Middleware        | `backend/src/middleware`   | JWT-авторизация, загрузка файлов в память, ошибки                                                                       |
| Сервисы           | `backend/src/services`     | авторизация, привязка ботов, доставка, биллинг, SmartCaptcha, rate limit; адаптеры Telegram/VK/MAX                      |
| Роуты/контроллеры | `backend/src/routes`       | health, auth, ЛК (`/me`), QR, `/bots`, `/webhooks`, `/billing`                                                          |

## Публичные эндпоинты (этап 2)

- `GET /api/qr/:slug` — `NEW` / `ACTIVE` (+ `can_attach_photo`, `quick_messages`) / `BLOCKED`.
- `POST /api/qr/:slug/message` — `multipart/form-data` (`text`, `captcha_token` обязателен, `photo?`, `fingerprint?`), фото только в памяти (≤ 5 МБ, JPEG/PNG/WebP), ответ `{ success: true, delivered_to }`; `photo_enabled=false` → `403 PHOTO_DISABLED`, заблокированный отправитель → `403 SENDER_BLOCKED`.
- Доставка идёт через реальные адаптеры Telegram/VK/MAX, запись `messages_log` создаётся при отправке (и удаляется при ошибке доставки).

## Мессенджеры и вебхуки (этап 4)

- `POST /api/bots/link-token` (JWT) — `{ platform: 'TELEGRAM' | 'VK' | 'MAX' }` → `{ deep_link, expires_in: 600 }`; одноразовый токен `lnk_<32 hex>` в `bot_link_tokens` на 10 минут.
- `POST /api/webhooks/telegram` — секрет `X-Telegram-Bot-Api-Secret-Token` (`TELEGRAM_WEBHOOK_SECRET`), `/start <token>` и callback `block_sender:<id>`.
- `POST /api/webhooks/vk` — `secret` в теле (`VK_WEBHOOK_SECRET`), `confirmation` → `VK_CONFIRMATION_CODE`, `message_new` и `message_event`.
- `POST /api/webhooks/max` — секрет `X-Max-Bot-Api-Secret-Token` (`MAX_WEBHOOK_SECRET`), `message_created`, `bot_started`, `message_callback`.
- Неверный/отсутствующий секрет → `403 INVALID_WEBHOOK_SECRET`. Привязка — транзакционный upsert по `(user_id, platform)` с удалением токена; повторный `/start` обновляет `chat_id`; истёкший токен отклоняется и удаляется.
- Адаптеры (`services/adapters`): Telegram `sendMessage`/`sendPhoto`/`answerCallbackQuery`; VK `messages.send`, загрузка фото, `sendMessageEventAnswer`; MAX `/messages`, `/uploads`, `/answers`. Ошибки API → `502 DELIVERY_FAILED`; фото передаётся буфером без записи на диск.
- Inline-кнопка `block_sender:{message_log_id}` ставит `is_blocked_sender = true` только для владельца QR (проверка по привязке `(platform, chat_id)`); после блокировки отправка с тем же IP/fingerprint → `403 SENDER_BLOCKED`.

## Биллинг и подписки (этап 5)

- `POST /api/billing/subscribe` (JWT) — создаёт платёж ЮKassa `POST /v3/payments` (Basic `shopId:secretKey`, `Idempotence-Key`, redirect `PAYMENT_RETURN_URL`), сохраняет `payments` (`pending`) и возвращает `{ payment_id, status, confirmation_url, amount, currency }`; `502 PAYMENT_PROVIDER_ERROR`, `503 PAYMENT_NOT_CONFIGURED`.
- `POST /api/webhooks/payment` — секрет `X-Payment-Webhook-Secret` или поле `secret` (`PAYMENT_WEBHOOK_SECRET`, иначе `403 INVALID_WEBHOOK_SECRET`). `payment.succeeded` в транзакции с `FOR UPDATE`: повтор → `200 applied: false`, неизвестный платёж → `404 PAYMENT_NOT_FOUND`, несовпадение суммы/валюты → `400 PAYMENT_AMOUNT_MISMATCH`; успех → `payments.status = succeeded`, `paid_at`, продление `GREATEST(COALESCE(subscription_until, NOW()), NOW()) + INTERVAL '1 year'`, `200 { ok: true, applied: true }`; прочие события игнорируются, `payment.succeeded` без `status=succeeded/paid=true` → `400 PAYMENT_NOT_SUCCEEDED`.
- Уведомление владельца (T5.5) отправляется после COMMIT best-effort в основную привязку (`findPrimaryBindingForUser`) через `sendMessengerMessage`; отсутствие привязки/`WHATSAPP`/ошибка доставки не отменяют платёж. `isSubscriptionActive` переиспользуется в `/api/auth/me` и `GET /api/qr/:slug`; миграция `0010_payments.sql`, `db:verify` — 75 проверок.

## Безопасность, лимиты и логи (этап 6)

- **SmartCaptcha (T6.1):** `captcha_token` обязателен в `POST /api/qr/:slug/message`; `services/captcha.service.ts` вызывает `POST ${SMARTCAPTCHA_API_BASE}/validate` (form-urlencoded `secret`, `token`, `ip`), `status: "ok"` — успех. Пустой/отсутствующий/неверный токен → `400 CAPTCHA_FAILED` (при отсутствии только captcha и валидных остальных полях), пустой `SMARTCAPTCHA_SERVER_KEY` → `503 CAPTCHA_NOT_CONFIGURED`, сетевой/HTTP-сбой/битый JSON → `502 CAPTCHA_PROVIDER_ERROR`.
- **Rate limit (T6.2–T6.3):** `lib/rate-limit.ts` — атомарный Redis Lua `INCR` + `EXPIRE` + `TTL`, фиксированное окно; `services/rate-limit.service.ts` проверяет IP (3/60 с, `rate_limit:message:ip:<ip>`) и slug (5/3600 с, `rate_limit:message:slug:<slug>`). Превышение → `429 RATE_LIMITED` + `Retry-After`; при недоступности Redis — fail-open с warn-логом.
- **Бан-лист и подписка (T6.4–T6.5):** `isSenderBlocked` по IP/fingerprint в рамках QR → `403 SENDER_BLOCKED`; фото без активной подписки владельца → `403 SUBSCRIPTION_REQUIRED`; порядок проверок: валидация → captcha → лимиты → QR/статус → бан → подписка/фото.
- **Логи без PII (T6.6):** `LOG_REDACT_PATHS` + `redact` в `pino` маскируют пароли, секреты, токены, `captcha_token`, `text`, `fingerprint`, `senderIp`, `senderFingerprint`, `chatId` (включая `req.headers`/`req.body`); сериализаторы `pino-http` — только `req.id/method/url` без query и `res.statusCode`. `messages_log` хранит `qr_code_id`, `sender_ip`, `sender_fingerprint`, `has_photo`.

## Фронтенд: публичная форма (этап 7)

- **Роутинг:** лёгкий клиентский роутер на History API (`frontend/src/router.ts`, без внешних зависимостей): `/q/:slug` → `SendMessagePage`, `/activate/:slug` → `ActivatePage`, неизвестные пути → `NotFoundPage`; `navigate(..., { replace: true })` используется для `NEW → /activate/:slug`.
- **Компоненты:** `SendMessagePage` разбита на `QuickMessages`, `PhotoAttachment`, `SmartCaptchaWidget` и экраны состояний `LoadingState`/`ErrorState`/`SuccessState`; данные загружает `hooks/useQrMeta.ts` (отмена запроса, редирект `NEW`, тексты для `QR_BLOCKED`/`QR_NOT_FOUND`/`INVALID_SLUG`/сети), фото — `hooks/usePhotoAttachment.ts` (проверка типа/размера ≤ 5 МБ, `utils/compressImage.ts` через Canvas: maxSide 1280, JPEG q=0.8, белый фон для прозрачных PNG/WebP, превью и освобождение object URL).
- **SmartCaptcha:** `components/SmartCaptchaWidget.tsx` + `utils/smart-captcha.ts` лениво загружают `captcha.js` с `VITE_SMARTCAPTCHA_CLIENT_KEY` (необязательный `VITE_SMARTCAPTCHA_SCRIPT_URL` для тестов), вызывают `smartCaptcha.render`, получают реальный токен в `callback`, сбрасывают виджет через `reset` после каждой попытки отправки (токен одноразовый); при пустом клиентском ключе показывается предупреждение.
- **Отправка и ошибки:** `POST /api/qr/:slug/message` с `FormData` (`text`, `captcha_token`, `photo?`); ошибки API маппятся в понятные сообщения: `429 RATE_LIMITED` (с `Retry-After` в секундах/минутах/часах), `400 CAPTCHA_FAILED`/`VALIDATION_ERROR`, `403 SENDER_BLOCKED`/`SUBSCRIPTION_REQUIRED`/`PHOTO_DISABLED`/`QR_BLOCKED`, `409 NO_MESSENGER_BINDING` и др. После успеха форма заменяется экраном успеха (повторная отправка исключена), при ошибке капча сбрасывается, введённый текст сохраняется.

## Фронтенд: ЛК владельца (этап 8)

- **Слои фронтенда:** `api/` (`http.ts` с `ApiError`/`apiJson`, `qr.ts`, `auth.ts`, `me.ts`, `bots.ts`, `billing.ts`), `auth/` (`token.ts`, `AuthProvider.tsx`, `auth-context.ts`), `hooks/useAuth.ts`, `pages/` (`AuthPage`, `DashboardPage`, `QrDetailPage`, `BillingSuccessPage`, `ActivatePage`, `HomePage`), `components/` (`RequireAuth`, `DashboardHeader`, `AppLink`, `QrStatusBadge`, `SubscriptionCard`, `MessengerConnect`, `MessageHistory`), `utils/` (`errors.ts`, `format.ts`, `time.ts`).
- **Роутинг и защита:** маршруты `/login`, `/register`, `/dashboard`, `/dashboard/qr/:slug`, `/billing/success` добавлены в `router.ts` (`parseRoute` поддерживает History API и декодирование slug). `RequireAuth` при отсутствии сессии уводит на `/login?next=<pathname+search>`; `AuthPage` принимает `next` только как локальный путь (без `//`, без `/login`/`/register`), чтобы исключить внешние редиректы и петли. `AppRoutes` использует `useSyncExternalStore` для подписки на навигацию — устраняет потерю перехода, вызванного эффектом дочернего компонента при полной загрузке защищённого роута.
- **JWT:** хранится в `localStorage` (`carqr.auth.token`); `AuthProvider` при старте проверяет токен через `GET /api/auth/me`, сбрасывает его при `401`, предоставляет `login/register/logout/refreshUser`. `AuthPage` — табы входа (`identifier`, `password`) и регистрации (`email`/`phone`, `password`).
- **Активация:** `ActivatePage` использует `fetchQrMeta` без автоперехода; для `NEW` без входа предлагает вход/регистрацию с `next=/activate/:slug`, после входа подтверждает привязку через `POST /api/qr/:slug/activate`; обрабатывает `QR_ALREADY_ACTIVATED`, `QR_BLOCKED`, `QR_NOT_FOUND`, `INVALID_SLUG`, сеть и `401`.
- **Кабинет и табличка:** `DashboardPage` показывает подписку, мессенджеры, форму активации по коду и список QR (статус, дата активации, приём фото) с пустым состоянием и обновлением; `QrDetailPage` — карточку, ссылку на `/q/:slug`, переключение `photo_enabled`/`status` через `PATCH /api/me/qr/:slug` и историю.
- **Мессенджеры:** `MessengerConnect` запрашивает `GET /api/me/bindings` (без `chat_id`), по кнопке вызывает `POST /api/bots/link-token`, открывает deep link в синхронно зарезервированном окне `window.open('about:blank')`, показывает fallback-ссылку и обратный отсчёт `expires_in`, опрашивает статус каждые 4 с и скрывает ожидание после привязки.
- **История:** `MessageHistory` использует `limit=10`/`offset` с пагинацией, показывает дату, IP, fingerprint, наличие фото; `POST /api/me/qr/:slug/messages/:id/block` обновляет запись, скрывает кнопку и визуально помечает сообщения того же IP/fingerprint на странице; `401` завершает сессию и уводит на вход с `next`.
- **Подписка:** `SubscriptionCard` показывает `subscription_active`/`subscription_until` из `/auth/me`, кнопка оплаты вызывает `POST /api/billing/subscribe` и переходит на `confirmation_url`, ошибки `PAYMENT_NOT_CONFIGURED`/`PAYMENT_PROVIDER_ERROR` выводятся пользователю; `BillingSuccessPage` опрашивает `refreshUser` каждые 4 с до 60 с и после активации показывает дату окончания.
- **Бэкенд-дополнения:** `GET /api/me/bindings` (`listBindingsByUser`, `serializeBinding`) и `POST /api/me/qr/:slug/messages/:id/block` (`messageIdSchema`, `blockMessageSender`, `MESSAGE_NOT_FOUND`); покрыты тестами в `qr-me.test.ts` (всего 171 тест в 18 файлах). Без новых зависимостей фронтенда; ESLint `--max-warnings=0`, Prettier, strict TypeScript и production-сборка проходят.

## Авторизация и ЛК (этап 3)

- JWT HS256 (`Authorization: Bearer <token>`, `JWT_SECRET` / `JWT_EXPIRES_IN`), пароли — bcryptjs (10 раундов), без refresh-токенов.
- `POST /api/auth/register` (email и/или телефон + пароль) → `201 { token, user }`; `POST /api/auth/login` (`identifier` — email или телефон) → `200 { token, user }`; `GET /api/auth/me` → `{ user }`.
- `POST /api/qr/:slug/activate` — `NEW → ACTIVE` под JWT; идемпотентно для своего QR, `409 QR_ALREADY_ACTIVATED` для чужого, `403 QR_BLOCKED`, `404 QR_NOT_FOUND`.
- `GET /api/me/qr` — свои QR; `GET /api/me/qr/:slug/messages?limit&offset` — история с пагинацией (`total`, `limit` 1..100, `offset` ≥ 0); `PATCH /api/me/qr/:slug` — `status` (`ACTIVE`/`BLOCKED`) и `photo_enabled`; все `/api/me/*` защищены JWT, чужой QR → `404`.
- `GET /api/me/bindings` — привязанные мессенджеры (`platform`, `username`, `is_primary`, `created_at`, без `chat_id`); `POST /api/me/qr/:slug/messages/:id/block` — блокировка отправителя из ЛК (возвращает обновлённое сообщение; `400 VALIDATION_ERROR` для некорректного UUID, `404 QR_NOT_FOUND | MESSAGE_NOT_FOUND`).

## Тесты, безопасность и деплой (этап 9)

- **Unit-тесты:** backend — Vitest (`backend/vitest.config.ts`, исключены интеграционные тесты), 179 тестов в 20 файлах, включая `image-signature.test.ts` и `qr-sheet.test.ts`; frontend — Vitest (`frontend/vitest.config.ts`, окружение `node`), 10 тестов в 2 файлах (`compressImage.test.ts`, `image.test.ts`). Корневой `npm test` запускает оба пакета.
- **Интеграционные тесты и E2E:** отдельный конфиг `backend/vitest.integration.config.ts` и `globalSetup` (`src/__tests__/integration/global-setup.ts`): создаёт БД `carqr_test`, накатывает `db/migrations` и изолирует Redis DB 15; тесты работают с реальным PostgreSQL/Redis и локальным HTTP-моком провайдеров (`mock-providers.ts`: SmartCaptcha, Telegram, VK, MAX, ЮKassa). `api.integration.test.ts` покрывает все публичные и приватные эндпоинты, `e2e.test.ts` — цепочку сканирование → активация → Telegram → блокировка отправителя, `security.integration.test.ts` — SQL-инъекции, XSS, размеры/сигнатуры файлов и секреты вебхуков.
- **Безопасность:** magic-bytes проверка JPEG/PNG/WebP (`lib/image-signature.ts`) вызывается в `middleware/upload.ts` после multer (подмена MIME → `400 UNSUPPORTED_FILE_TYPE`); в `app.ts` добавлены `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. Секреты вебхуков по-прежнему сравниваются `timingSafeEqual`.
- **Печать партии QR:** `lib/qr-sheet.ts` (`buildQrUrl`, `renderQrPdf` через `pdfkit` + `qrcode`, `renderQrPngPages` через `pngjs` и матрицу `qrcode`, A4/3×4, 12 QR на лист, URL `https://domain.ru/q/{slug}`), CLI `scripts/print-qr.ts` (`npm run qr:print -- --batch ... --base-url ... --out ... --format pdf|png|both`). Тесты проверяют PDF-заголовок/структуру, размеры PNG 1240×1754 и разбиение на страницы.
- **CI/CD:** `.github/workflows/ci.yml` (format/lint/typecheck/unit/build, integration+E2E с сервисами PostgreSQL 16 и Redis 7, compose-конфиг и prod-сборки) и `.github/workflows/deploy-staging.yml` (SSH-деплой staging после зелёного CI в `main`, smoke-проверка). Локально проверены YAML, `docker compose config` и скрипты; фактический запуск на GitHub требует remote и секретов.
- **Production:** `docker-compose.prod.yml` (postgres/redis без публикации портов, backend с миграциями, frontend, Caddy с HTTPS), `deploy/Caddyfile`, `.env.production.example`; эксплуатационные скрипты `deploy/backup-postgres.sh`, `deploy/restore-postgres.sh`, `deploy/smoke-test.sh` и инструкция `deploy/README.md`. Реальный деплой на сервер с доменом/HTTPS/бэкапами/мониторингом остаётся внешним блокером.

## Этапы

План разбит на этапы 0–9 в `WORK_PLAN.md`. Текущий прогресс фиксируется отметками `[x]` в чек-листе и записями в «Журнале работ».
