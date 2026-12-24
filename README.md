# carqr — сервис QR-табличек для связи с водителем

Монорепозиторий: бэкенд на Node.js (Express 5, TypeScript) и фронтенд на React (Vite, TypeScript, Tailwind CSS).
Источник требований — [`backend_frontend_spec.md`](./backend_frontend_spec.md), план и статусы работ — [`WORK_PLAN.md`](./WORK_PLAN.md).

## Структура

```
.
├── backend/              # API: Express 5 + TS, pg, ioredis, pino, zod, multer, jose, bcryptjs
│   ├── src/
│   │   ├── config/       # валидация env через zod, quick_messages
│   │   ├── db/           # пул PostgreSQL, клиент Redis
│   │   ├── lib/          # логгер с redact, HttpError, rate limit, JWT, пароли, презентеры, webhook-хелперы, isSubscriptionActive
│   │   ├── middleware/   # errorHandler, notFound, auth (JWT), upload (multer memoryStorage)
│   │   ├── repositories/ # SQL-запросы (qr, messenger_bindings, bot_link_tokens, users, messages, payments)
│   │   ├── routes/       # health, /api/auth, /api/me, /api/qr, /api/bots, /api/webhooks, /api/billing
│   │   ├── schemas/      # zod-схемы запросов и форматирование ошибок
│   │   ├── services/     # авторизация, привязка ботов, доставка, биллинг, SmartCaptcha, rate limit, адаптеры Telegram/VK/MAX
│   │   ├── scripts/      # db:reset, db:seed, db:verify, qr:print
│   │   ├── app.ts        # сборка Express-приложения
│   │   └── index.ts      # точка входа, graceful shutdown
│   └── Dockerfile        # стадии dev / build / prod
├── frontend/             # Vite + React 19 + Tailwind CSS v4
│   ├── src/
│   │   ├── api/          # fetch-клиент (http), qr, auth, me, bots, billing
│   │   ├── auth/         # хранение JWT, AuthProvider, контекст авторизации
│   │   ├── components/   # UI формы и ЛК (шаблоны, фото, SmartCaptcha, мессенджеры, история, подписка)
│   │   ├── hooks/        # useAuth, useQrMeta, usePhotoAttachment
│   │   ├── pages/        # SendMessagePage, ActivatePage, HomePage, AuthPage, DashboardPage, QrDetailPage, BillingSuccessPage, NotFoundPage
│   │   ├── utils/        # compressImage, проверка фото, SmartCaptcha, форматирование, ошибки
│   │   ├── router.ts     # клиентский роутинг (History API)
│   │   └── App.tsx       # маршруты приложения и AuthProvider
│   ├── nginx.conf        # prod-раздача + прокси /api и /health
│   └── Dockerfile        # стадии dev / build / prod (nginx)
├── db/
│   └── migrations/       # SQL-миграции node-pg-migrate (0001–0010)
├── docs/                 # проектная документация
├── deploy/               # Caddyfile, backup/restore/smoke-скрипты, README по деплою
├── .github/workflows/    # CI и деплой staging
├── docker-compose.yml    # postgres + redis + backend + frontend (dev)
├── docker-compose.prod.yml # production-стек с Caddy (HTTPS)
├── .env.example          # шаблон окружения (dev)
└── .env.production.example # шаблон окружения (production)
```

## Быстрый старт (Docker)

```bash
cp .env.example .env        # заполните секреты по необходимости
npm run dev                 # docker compose up --build
```

- Frontend (dev): http://localhost:5173
- Backend health-check: http://localhost:3000/health
- PostgreSQL: `localhost:5432` (`postgres` / `postgres`, БД `carqr`)
- Redis: `localhost:6379`

Backend-контейнер при старте сам выполняет `npm run db:migrate` (миграции схемы из `db/migrations` идемпотентны). Начальную партию QR-кодов можно создать командой `npm run db:seed` (см. раздел «База данных»).

## Локальный запуск без Docker-образов приложения

Нужны только PostgreSQL и Redis (можно поднять из compose):

```bash
docker compose up -d postgres redis
cp .env.example .env

npm install                 # корневые dev-зависимости (eslint, prettier)
npm --prefix backend install
npm --prefix frontend install

npm run db:migrate          # применить миграции из db/migrations
npm run dev:backend         # http://localhost:3000
npm run dev:frontend        # http://localhost:5173 (проксирует /api и /health на :3000)
```

## Основные команды (из корня)

| Команда                                     | Назначение                                                                          |
| ------------------------------------------- | ----------------------------------------------------------------------------------- |
| `npm run dev` / `dev:detached` / `dev:down` | Стек в Docker (dev)                                                                 |
| `npm run lint` / `lint:fix`                 | ESLint по всему репозиторию                                                         |
| `npm run format` / `format:check`           | Prettier                                                                            |
| `npm run typecheck`                         | Проверка типов backend + frontend                                                   |
| `npm run build`                             | Сборка backend (`tsc`) и frontend (`vite build`)                                    |
| `npm test`                                  | Unit-тесты backend + frontend (Vitest)                                              |
| `npm run test:integration`                  | Интеграционные тесты API и безопасности (нужны PostgreSQL и Redis; БД `carqr_test`) |
| `npm run test:e2e`                          | E2E-сценарий сканирование → Telegram → блокировка                                   |
| `npm run db:migrate` / `db:rollback`        | Миграции `node-pg-migrate` (`db/migrations`)                                        |
| `npm run db:reset`                          | Сброс схемы `public` и накат миграций заново                                        |
| `npm run db:seed`                           | Генерация партии QR (`--count`, `--batch`)                                          |
| `npm run db:verify`                         | Сверка схемы БД со спецификацией (75 проверок)                                      |
| `npm run qr:print`                          | PDF/PNG-листы партии QR (`--batch`, `--base-url`, `--out`, `--format`)              |
| `npm run health`                            | `curl` health-check                                                                 |

В контейнере: `docker compose exec backend npm run db:migrate`, `docker compose exec backend npm run db:create -- <name>`, `docker compose exec backend npm run db:seed -- --count 100 --batch ozon_batch_01`.

## База данных

Схема (раздел 1 спецификации) создаётся миграциями `db/migrations/0001`–`0010`: `users` (+ `password_hash`), `qr_codes` (+ `photo_enabled`), `messenger_bindings`, `bot_link_tokens`, `messages_log`, `payments` (`UNIQUE(provider, provider_payment_id)` и индекс `idx_payments_user_id`), ENUM-типы `qr_status` / `messenger_platform`, индексы и триггер `users_set_updated_at`.

```bash
npm run db:migrate                       # применить миграции
npm run db:verify                        # проверить соответствие схемы спецификации (--verbose — подробно)
npm run db:seed                          # 100 QR: batch_id=ozon_batch_01, status=NEW
npm run db:seed -- --count 50 --batch ozon_batch_02
npm run db:reset                         # DROP SCHEMA public CASCADE + миграции (в production нужен --force)
npm run db:verify -- --verbose
```

Seed генерирует slug из 8 символов алфавита `abcdefghjkmnpqrstuvwxyz23456789`. Подробности — в [`db/README.md`](./db/README.md).

## Тесты (этап 9)

- **Unit-тесты:** `npm test` запускает Vitest в backend (179 тестов в 20 файлах: подписка, rate limit, валидация файлов и magic bytes, QR-сценарии, адаптеры, биллинг, логи, лист QR) и frontend (10 тестов в 2 файлах: `compressImage`, `validatePhotoFile`).
- **Интеграционные тесты и E2E:** `npm run test:integration` / `npm run test:e2e` используют реальные PostgreSQL 16 и Redis (`carqr_test` и Redis DB 15; при необходимости переопределяются `TEST_DATABASE_URL`, `TEST_REDIS_URL`) и локальный HTTP-мок внешних API SmartCaptcha/Telegram/VK/MAX/ЮKassa. Перед запуском поднимите сервисы: `docker compose up -d postgres redis`. `test:integration` включает API-сценарии, проверки безопасности (SQL-инъекции, XSS, размеры/сигнатуры файлов, секреты вебхуков, security-заголовки) и E2E-цепочку со сканированием, доставкой в Telegram и блокировкой отправителя.
- **Безопасность загрузок:** после multer проверяются magic bytes JPEG/PNG/WebP (`backend/src/lib/image-signature.ts`); подмена MIME → `400 UNSUPPORTED_FILE_TYPE`. Все ответы получают `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- **Печать партии QR:** `npm run qr:print -- --batch ozon_batch_01 --base-url https://domain.ru --out ./qr-print`. Скрипт формирует PDF (A4, 3×4 карточек, по 12 QR на страницу) и PNG-листы (1240×1754, 150 dpi) с подписью URL `https://domain.ru/q/{slug}`; опция `--format pdf|png|both` (по умолчанию `both`). Перед запуском нужны применённые миграции и партия QR (`npm run db:seed`).

## CI/CD и production-деплой (этап 9)

- **CI:** `.github/workflows/ci.yml` — на push в `main`, pull request и вручную: Prettier, ESLint, TypeScript, unit-тесты backend+frontend, сборка, интеграционные тесты + E2E на PostgreSQL 16 и Redis 7, проверка `docker-compose.prod.yml` и сборка prod-образов backend/frontend.
- **Staging:** `.github/workflows/deploy-staging.yml` — после зелёного CI в `main` (или вручную) обновляет код на staging-хосте по SSH, пересобирает `docker-compose.prod.yml`, затем выполняет `deploy/smoke-test.sh`. Требуются secrets/переменные environment `staging`: `STAGING_HOST`, `STAGING_USER`, `STAGING_SSH_KEY`, `STAGING_PATH`, `STAGING_URL`.
- **Production-стек:** `docker-compose.prod.yml` — PostgreSQL 16, Redis 7 с паролем, backend (prod-стадия, миграции при старте), frontend (nginx prod-стадия), Caddy 2.8 с автоматическим HTTPS (Let's Encrypt). Наружу открыты только 80/443; БД, Redis и backend — во внутренней сети. Шаблон окружения — [`.env.production.example`](./.env.production.example).
- **Эксплуатация:** `deploy/backup-postgres.sh` (cron, ротация `BACKUP_RETENTION_DAYS`), `deploy/restore-postgres.sh <backup> --yes`, `deploy/smoke-test.sh <https://domain.ru> [slug]`. Пошаговый чек-лист первого деплоя, DNS/HTTPS, вебхуков, бэкапов, мониторинга и отката — в [`deploy/README.md`](./deploy/README.md). Фактический запуск CI на GitHub и деплой на staging/production требуют внешнего репозитория, сервера, домена и секретов (см. `WORK_PLAN.md`, T9.6–T9.7).

## Публичное API (этап 2)

### `GET /api/qr/:slug`

- `200 { "status": "ACTIVE", "slug": "...", "can_attach_photo": true, "quick_messages": [...] }` — `can_attach_photo = users.subscription_until > NOW() && qr_codes.photo_enabled`;
- `200 { "status": "NEW" }` — табличка ещё не активирована;
- `403 { "error": "QR_BLOCKED" }` — заблокирована владельцем;
- `400 INVALID_SLUG` / `404 QR_NOT_FOUND`.

### `POST /api/qr/:slug/message` (`multipart/form-data`)

Поля: `text` (обязательно, 1–500 символов), `captcha_token` (обязательно, 1–4096 символов — проверяется в Yandex SmartCaptcha), `photo` (опционально, JPEG/PNG/WebP, ≤ 5 МБ, обрабатывается в памяти, на диск/S3 не сохраняется), `fingerprint` (опционально, ≤ 128 символов).

```bash
curl -X POST http://localhost:3000/api/qr/<slug>/message \
  -F 'text=Ваша машина мешает выезду' \
  -F 'captcha_token=<токен SmartCaptcha>' \
  -F 'photo=@photo.jpg;type=image/jpeg'
# → 200 { "success": true, "delivered_to": "TELEGRAM" }
```

Порядок проверок: валидация → SmartCaptcha (`400 CAPTCHA_FAILED`; пустой `SMARTCAPTCHA_SERVER_KEY` → `503 CAPTCHA_NOT_CONFIGURED`, сбой API → `502 CAPTCHA_PROVIDER_ERROR`) → rate limit (`429 RATE_LIMITED` с `Retry-After`: ≤ 3 запросов/мин с IP и ≤ 5 запросов/час на slug), затем QR-статус, бан-лист, подписка/фото и доставка. Ошибки: `400 VALIDATION_ERROR | CAPTCHA_FAILED | UNSUPPORTED_FILE_TYPE | FILE_TOO_LARGE | UNEXPECTED_FILE`, `403 QR_BLOCKED | SUBSCRIPTION_REQUIRED | PHOTO_DISABLED | SENDER_BLOCKED`, `404 QR_NOT_FOUND`, `409 QR_NOT_ACTIVE | NO_MESSENGER_BINDING`, `429 RATE_LIMITED`, `502 CAPTCHA_PROVIDER_ERROR | DELIVERY_FAILED`, `503 CAPTCHA_NOT_CONFIGURED`. Доставка выбирает основную привязку владельца из `messenger_bindings` и вызывает адаптер Telegram/VK/MAX; при успешной отправке создаётся запись в `messages_log`, при ошибке доставки она удаляется.

## Мессенджеры и вебхуки (этап 4)

Поддержаны Telegram, VK и MAX; `WHATSAPP` оставлен заделом в ENUM (доставка на такую привязку → `502 DELIVERY_FAILED`). Новых миграций не требуется: используются таблицы `messenger_bindings`, `bot_link_tokens`, `messages_log`.

### `POST /api/bots/link-token`

Требует JWT. Тело: `{ "platform": "TELEGRAM" | "VK" | "MAX" }`. Ответ `200 { "deep_link": "https://t.me/...?start=lnk_...", "expires_in": 600 }`; одноразовый токен `lnk_<32 hex>` хранится в `bot_link_tokens` 10 минут. Ошибки: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`.

### `POST /api/webhooks/telegram` | `/vk` | `/max`

- **Telegram:** секрет в заголовке `X-Telegram-Bot-Api-Secret-Token` (`TELEGRAM_WEBHOOK_SECRET`); поддерживаются сообщение `/start <token>` (и `/start@bot <token>`) и `callback_query` с `block_sender:<id>`.
- **VK:** поле `secret` в JSON (`VK_WEBHOOK_SECRET`); `type: "confirmation"` возвращает `VK_CONFIRMATION_CODE`, `message_new` обрабатывает `/start`, `message_event` — нажатие `block_sender:<id>`.
- **MAX:** секрет в заголовке `X-Max-Bot-Api-Secret-Token` (`MAX_WEBHOOK_SECRET`); поддерживаются `message_created`, `bot_started` (deep-link payload) и `message_callback` с `block_sender:<id>`.

Неверный или отсутствующий секрет → `403 INVALID_WEBHOOK_SECRET`. `/start <token>` атомарно проверяет/удаляет токен, делает upsert `messenger_bindings` по `(user_id, platform)` (повторный `/start` обновляет `chat_id`), отправляет приветствие; истёкший/неизвестный токен отклоняется. Нажатие `block_sender:{message_log_id}` помечает запись `messages_log` заблокированной только для владельца QR; после этого `POST /api/qr/:slug/message` с тем же IP/fingerprint → `403 SENDER_BLOCKED`.

Доставка (`services/delivery.service.ts`) вызывает адаптеры `services/adapters/{telegram,vk,max}.adapter.ts`: текст и фото-буфер, inline-кнопка блокировки, ответы на callback. Ошибки API мессенджера → `502 DELIVERY_FAILED`. Для тестов/прокси базовые URL переопределяются `TELEGRAM_API_BASE`, `VK_API_BASE`, `MAX_API_BASE`.

```bash
curl -X POST http://localhost:3000/api/bots/link-token \
  -H "Authorization: Bearer <token>" -H 'Content-Type: application/json' \
  -d '{"platform":"TELEGRAM"}'
# → 200 { "deep_link": "https://t.me/YourCarNotifyBot?start=lnk_...", "expires_in": 600 }
```

## Биллинг и подписки (этап 5)

Провайдер — ЮKassa (redirect-платёж). Годовая подписка стоит `SUBSCRIPTION_PRICE_RUB` (по умолчанию 990 ₽); после успешной оплаты `users.subscription_until = GREATEST(COALESCE(subscription_until, NOW()), NOW()) + INTERVAL '1 year'`.

### `POST /api/billing/subscribe`

Требует JWT. Тело не требуется. Создаёт платёж `POST /v3/payments` у ЮKassa (Basic-авторизация `PAYMENT_SHOP_ID:PAYMENT_SECRET_KEY`, `Idempotence-Key`, `capture: true`, `return_url = PAYMENT_RETURN_URL`) и локальную запись `payments` в статусе `pending`. Ответ `200 { "payment_id", "status": "pending", "confirmation_url", "amount": 990, "currency": "RUB" }`. Ошибки: `401 UNAUTHORIZED`, `502 PAYMENT_PROVIDER_ERROR`, `503 PAYMENT_NOT_CONFIGURED` (не заданы ключи).

### `POST /api/webhooks/payment`

Вебхук ЮKassa (`payment.succeeded`, `payment.canceled` и др.). Секрет `PAYMENT_WEBHOOK_SECRET` передаётся в заголовке `X-Payment-Webhook-Secret` (или в поле `secret` тела), сравнение за постоянное время; неверный/отсутствующий секрет или пустая настройка → `403 INVALID_WEBHOOK_SECRET`. Обработка идемпотентна: строка платежа блокируется `FOR UPDATE`, повторный `payment.succeeded` возвращает `200 { "ok": true, "applied": false }` и не продлевает подписку. Успех → `200 { "ok": true, "applied": true }`, затем best-effort уведомление владельца в основную привязку (`messenger_bindings`) текстом «Оплата получена. Годовая подписка активна до DD.MM.YYYY. Спасибо!». Ошибки: `400 VALIDATION_ERROR | PAYMENT_NOT_SUCCEEDED | PAYMENT_AMOUNT_MISMATCH`, `404 PAYMENT_NOT_FOUND`.

```bash
curl -X POST http://localhost:3000/api/billing/subscribe \
  -H "Authorization: Bearer <token>"

curl -X POST http://localhost:3000/api/webhooks/payment \
  -H 'Content-Type: application/json' \
  -H 'X-Payment-Webhook-Secret: <secret>' \
  -d '{"event":"payment.succeeded","object":{"id":"<payment_id>","status":"succeeded","paid":true,"amount":{"value":"990.00","currency":"RUB"}}}'
```

## Безопасность, лимиты и логи (этап 6)

- **Yandex SmartCaptcha (T6.1):** `POST /api/qr/:slug/message` требует `captcha_token`; сервер вызывает `POST ${SMARTCAPTCHA_API_BASE}/validate` (`application/x-www-form-urlencoded`: `secret`, `token`, `ip`). Ответ `status: "ok"` — успех; отсутствующий/пустой/неверный токен → `400 CAPTCHA_FAILED`, сбой провайдера → `502 CAPTCHA_PROVIDER_ERROR`, пустой `SMARTCAPTCHA_SERVER_KEY` → `503 CAPTCHA_NOT_CONFIGURED`.
- **Rate limit (T6.2–T6.3):** Redis, фиксированное окно, атомарный Lua-скрипт (`INCR` + `EXPIRE`): `rate_limit:message:ip:<ip>` — 3 запроса/60 с; `rate_limit:message:slug:<slug>` — 5 запросов/3600 с. Превышение → `429 RATE_LIMITED` + `Retry-After` (секунды). При недоступности Redis лимит пропускается (fail-open) с предупреждением в лог.
- **Бан-лист и подписка (T6.4–T6.5):** заблокированный владельцем отправитель (по `sender_ip` или `fingerprint` в рамках QR) → `403 SENDER_BLOCKED`; фото без активной подписки владельца → `403 SUBSCRIPTION_REQUIRED`, при `photo_enabled = false` → `403 PHOTO_DISABLED`.
- **Журнал и логи без PII (T6.6):** успешная отправка пишет `messages_log` (`qr_code_id`, `sender_ip`, `sender_fingerprint`, `has_photo`), при ошибке доставки запись удаляется. `pino` редактирует (`redact`) пароли, секреты, токены, `captcha_token`, `text`, `fingerprint`, `senderIp`, `senderFingerprint`, `chatId` (включая вложенные `req.headers`/`req.body`, цензор `[REDACTED]`); `pino-http` логирует только `req.id/method/url` (без query) и `res.statusCode`, без заголовков, тела и IP.

## Фронтенд: публичная форма (этап 7)

- Роутинг на History API без новых зависимостей: `/q/:slug` → `SendMessagePage`, `/activate/:slug` → `ActivatePage` (SPA fallback настроен в Vite dev и nginx).
- `SendMessagePage` загружает `GET /api/qr/:slug`: `NEW` заменяющим редиректом уводит на `/activate/:slug`, `403 QR_BLOCKED` / `404 QR_NOT_FOUND` / `400 INVALID_SLUG` показывают экран ошибки с кнопкой повтора.
- Быстрые шаблоны из `quick_messages` подставляют текст в поле сообщения и подсвечивают выбранный вариант; есть счётчик 0/500, валидация пустого текста и мобильная вёрстка (mobile-first).
- Фото: выбор JPEG/PNG/WebP до 5 МБ (проверка типа/размера на клиенте), сжатие через Canvas до 1280 px по большей стороне в JPEG q=0.8 (`utils/compressImage.ts`), превью, удаление, состояние «Сжатие фото…». При `can_attach_photo = false` блок загрузки заблокирован.
- SmartCaptcha: `components/SmartCaptchaWidget.tsx` загружает официальный виджет с `VITE_SMARTCAPTCHA_CLIENT_KEY`, получает реальный токен через callback, передаёт его в `FormData` как `captcha_token` и сбрасывает виджет после каждой попытки отправки (токен одноразовый). Необязательный `VITE_SMARTCAPTCHA_SCRIPT_URL` позволяет подменить скрипт в тестах/прокси.
- Отправка: `multipart/form-data` (`text`, `captcha_token`, `photo?`) через `POST /api/qr/:slug/message`; обрабатываются `429 RATE_LIMITED` (с `Retry-After`), `403 SENDER_BLOCKED | SUBSCRIPTION_REQUIRED | PHOTO_DISABLED | QR_BLOCKED`, `400 CAPTCHA_FAILED | VALIDATION_ERROR | FILE_TOO_LARGE | UNSUPPORTED_FILE_TYPE` и сетевые ошибки. После успеха форма заменяется экраном успеха — повторная отправка с него исключена.

## Фронтенд: личный кабинет владельца (этап 8)

- **Маршруты:** `/login` и `/register` (`AuthPage` с табами), `/dashboard`, `/dashboard/qr/:slug`, `/billing/success`; существующие `/`, `/q/:slug`, `/activate/:slug` сохранены. `AppRoutes` подписан на History API через `useSyncExternalStore`, поэтому навигация из эффектов при первой загрузке не теряется.
- **Авторизация:** `AuthPage` отправляет `POST /api/auth/login` (`identifier` + пароль) или `POST /api/auth/register` (`email` и/или телефон + пароль), сохраняет JWT в `localStorage` (`carqr.auth.token`), `AuthProvider` восстанавливает сессию через `GET /api/auth/me`. `RequireAuth` защищает ЛК и редиректит на `/login?next=<локальный путь>`; внешние URL и вложенные `/login`/`/register` в `next` отбрасываются. Выход очищает токен.
- **Активация:** `/activate/:slug` без входа предлагает войти/зарегистрироваться с `?next=/activate/:slug`, после входа показывает подтверждение и вызывает `POST /api/qr/:slug/activate`; для уже активированной/заблокированной/неизвестной таблички выводятся соответствующие сообщения.
- **Кабинет:** `/dashboard` показывает блок подписки, подключение мессенджеров, форму активации по коду и список своих QR (статус, дата активации, приём фото). `/dashboard/qr/:slug` — карточка таблички, ссылка на публичную страницу, переключение `photo_enabled` и `status` (`ACTIVE`/`BLOCKED`) через `PATCH /api/me/qr/:slug`, история уведомлений.
- **Мессенджеры:** карточки Telegram/VK/MAX запрашивают `POST /api/bots/link-token`, открывают deep link в новом окне (окно резервируется синхронно до запроса), показывают запасную ссылку и обратный отсчёт; статус привязки берётся из `GET /api/me/bindings` и опрашивается каждые 4 с, пока ссылка активна.
- **История и блокировка:** `GET /api/me/qr/:slug/messages?limit=10&offset=...` с пагинацией; кнопка «Заблокировать отправителя» вызывает `POST /api/me/qr/:slug/messages/:id/block`, после чего строка и сообщения того же IP/fingerprint на странице помечаются заблокированными.
- **Подписка:** статус и `subscription_until` берутся из `/api/auth/me`; «Оплатить подписку» вызывает `POST /api/billing/subscribe` и переходит на `confirmation_url`. `/billing/success` опрашивает `refreshUser()` до появления `subscription_active` (до 60 с), есть ручное обновление статуса.
- **Ошибки и вёрстка:** сообщения API маппятся в понятный текст (`utils/errors.ts`), `401` завершает сессию и возвращает на вход; mobile-first `max-w-md`, touch-target `min-h-10/11/12`, без новых зависимостей.

## Авторизация и личный кабинет (этап 3)

Авторизация: email и/или телефон + пароль, access-токен JWT HS256 (`Authorization: Bearer <token>`), срок жизни `JWT_EXPIRES_IN` (по умолчанию `7d`), без refresh-токенов.

### `POST /api/auth/register`

Тело: `{ "email"?: "...", "phone"?: "+79991234567", "password": "..." }` (email и/или телефон, пароль 8–72 символа). Ответ `201 { "token": "...", "user": { ... } }`; ошибки `400 VALIDATION_ERROR`, `409 EMAIL_TAKEN | PHONE_TAKEN`.

### `POST /api/auth/login`

Тело: `{ "identifier": "email или телефон", "password": "..." }` (строки с `@` трактуются как email). Ответ `200 { "token": "...", "user": { ... } }`; ошибки `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`.

### `GET /api/auth/me`

Требует JWT. Ответ `200 { "user": { "id", "email", "phone", "subscription_until", "subscription_active", "created_at", "updated_at" } }`.

### `POST /api/qr/:slug/activate`

Требует JWT. Атомарно переводит `NEW → ACTIVE`, записывает `user_id` и `activated_at`. Ответ `200 { "slug", "status", "photo_enabled", "activated_at", "created_at" }`; повторная активация своего QR идемпотентна (`200`), чужой уже активированный → `409 QR_ALREADY_ACTIVATED`, `BLOCKED` → `403 QR_BLOCKED`, нет QR → `404 QR_NOT_FOUND`.

### `GET /api/me/qr`

Требует JWT. Список своих QR: `{ "items": [ { "slug", "status", "photo_enabled", "activated_at", "created_at" } ] }`.

### `GET /api/me/qr/:slug/messages?limit=20&offset=0`

Требует JWT. История уведомлений по своему QR (новые сверху): `{ "items": [ { "id", "sender_ip", "sender_fingerprint", "has_photo", "is_blocked_sender", "created_at" } ], "limit": 20, "offset": 0, "total": 0 }`. `limit` 1..100 (по умолчанию 20), `offset` ≥ 0; чужой QR → `404 QR_NOT_FOUND`.

### `PATCH /api/me/qr/:slug`

Требует JWT. Тело: `{ "status"?: "ACTIVE" | "BLOCKED", "photo_enabled"?: boolean }` (хотя бы одно поле). Возвращает обновлённый QR в форме активации; чужой QR → `404 QR_NOT_FOUND`. При `photo_enabled: false` `GET /api/qr/:slug` отдаёт `can_attach_photo: false`, а `POST /api/qr/:slug/message` с фото — `403 PHOTO_DISABLED` (текст без фото разрешён).

### `GET /api/me/bindings`

Требует JWT. Привязанные мессенджеры для статуса в ЛК: `{ "items": [ { "platform", "username", "is_primary", "created_at" } ] }` (без `chat_id`).

### `POST /api/me/qr/:slug/messages/:id/block`

Требует JWT. Блокирует отправителя сообщения `id` (UUID) в рамках своего QR и возвращает обновлённую запись истории (`serializeMessage`). Ошибки: `400 VALIDATION_ERROR` (некорректный UUID), `400 INVALID_SLUG`, `404 QR_NOT_FOUND` (чужой/неизвестный QR), `404 MESSAGE_NOT_FOUND`.

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"owner@example.com","password":"secret-password"}'
# → 201 { "token": "...", "user": { ... } }

curl -X PATCH http://localhost:3000/api/me/qr/<slug> \
  -H "Authorization: Bearer <token>" -H 'Content-Type: application/json' \
  -d '{"photo_enabled":false}'
```

## Переменные окружения

Все переменные описаны в [`.env.example`](./.env.example). Валидируются на старте бэкенда (`backend/src/config/env.ts`, zod). В Docker compose `DATABASE_URL` и `REDIS_URL` автоматически указывают на сервисы `postgres` и `redis`; переопределения из `.env` используются при локальном запуске на хосте. `JWT_SECRET` — минимум 16 символов (в `production` — не короче 32 и не dev-значение), `JWT_EXPIRES_IN` — формат вида `7d` / `12h`.

Для мессенджеров задаются `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `VK_GROUP_TOKEN`, `VK_BOT_USERNAME`, `VK_WEBHOOK_SECRET`, `VK_CONFIRMATION_CODE`, `MAX_BOT_TOKEN`, `MAX_BOT_USERNAME`, `MAX_WEBHOOK_SECRET`; необязательные `TELEGRAM_API_BASE`, `VK_API_BASE`, `MAX_API_BASE` (по умолчанию официальные API). Пустой секрет вебхука закрывает приём запросов соответствующей платформы (`403 INVALID_WEBHOOK_SECRET`).

Для платежей задаются `PAYMENT_PROVIDER` (`yookassa`), `PAYMENT_SHOP_ID`, `PAYMENT_SECRET_KEY`, `PAYMENT_WEBHOOK_SECRET`; необязательные `PAYMENT_API_BASE` (по умолчанию `https://api.yookassa.ru`), `PAYMENT_RETURN_URL`, `SUBSCRIPTION_PRICE_RUB` (по умолчанию `990`). Пустые `PAYMENT_SHOP_ID`/`PAYMENT_SECRET_KEY` в dev допустимы: `POST /api/billing/subscribe` вернёт `503 PAYMENT_NOT_CONFIGURED`; пустой `PAYMENT_WEBHOOK_SECRET` закрывает `/api/webhooks/payment` (`403 INVALID_WEBHOOK_SECRET`).

Для SmartCaptcha задаются `SMARTCAPTCHA_SERVER_KEY` и необязательный `SMARTCAPTCHA_API_BASE` (по умолчанию `https://smartcaptcha.yandexcloud.net`); пустой серверный ключ закрывает `POST /api/qr/:slug/message` (`503 CAPTCHA_NOT_CONFIGURED`). Для фронтенда задаются `VITE_SMARTCAPTCHA_CLIENT_KEY` и необязательный `VITE_SMARTCAPTCHA_SCRIPT_URL` (по умолчанию официальный `captcha.js`); без клиентского ключа форма показывает предупреждение и не отправляет запрос. Лимиты IP/slug настраиваются константами в `backend/src/services/rate-limit.service.ts` и хранятся в Redis (`REDIS_URL`).

## Health-check

`GET /health` → `200` при доступных PostgreSQL и Redis:

```json
{
  "status": "ok",
  "checks": { "db": "up", "redis": "up" },
  "timestamp": "2026-12-16T00:00:00.000Z"
}
```

При недоступности любого из сервисов — `503` и `status: "degraded"`.
