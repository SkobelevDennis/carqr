# Деплой (T9.6–T9.7)

## Что уже подготовлено в репозитории

- **CI:** `.github/workflows/ci.yml` — `lint`, `format:check`, `typecheck`, unit-тесты (backend + frontend), сборка, интеграционные тесты и E2E на реальных PostgreSQL 16 и Redis 7, проверка Docker prod-образов.
- **Деплой staging:** `.github/workflows/deploy-staging.yml` — запускается после зелёного CI в `main` (или вручную), обновляет код на staging-хосте по SSH, пересобирает `docker-compose.prod.yml` и проверяет `GET /health`.
- **Production-стек:** `docker-compose.prod.yml` — PostgreSQL 16, Redis 7 с паролем, backend (prod-стадия), frontend (nginx prod-стадия), Caddy с автоматическим HTTPS (Let's Encrypt). Наружу опубликованы только 80/443.
- **Шаблон окружения:** `.env.production.example`.
- **Бэкапы и восстановление:** `deploy/backup-postgres.sh`, `deploy/restore-postgres.sh`.
- **Smoke-проверка:** `deploy/smoke-test.sh <https://domain.ru> [slug]`.

## Что нужно сделать на сервере (внешние шаги)

1. **DNS и сервер:** A/AAAA-запись домена на сервер, установлен Docker + Compose v2, открыты порты 80/443 (UFW/security group).
2. **Код и окружение:**
   ```bash
   git clone <repo> /opt/carqr && cd /opt/carqr
   cp .env.production.example .env.production && chmod 600 .env.production
   # Заполнить: DOMAIN, ACME_EMAIL, APP_BASE_URL, POSTGRES_PASSWORD, REDIS_PASSWORD,
   # JWT_SECRET (>=32 случайных символов), ключи/секреты мессенджеров, SmartCaptcha, ЮKassa.
   ```
   `REDIS_PASSWORD` и `POSTGRES_PASSWORD` — случайные, URL-safe (A–Z a–z 0–9 `-` `_`).
3. **Первый запуск:**
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
   docker compose -f docker-compose.prod.yml --env-file .env.production ps
   ./deploy/smoke-test.sh https://domain.ru
   ```
   Backend при старте сам выполняет `npm run db:migrate`. Партию QR можно создать: `docker compose -f docker-compose.prod.yml --env-file .env.production exec backend npm run db:seed -- --count 100 --batch ozon_batch_01`.
4. **Печать партии QR:** сгенерировать PDF/PNG-листы с `https://domain.ru/q/{slug}` в prod-контейнере и забрать файлы на хост:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production exec backend \\
     npm run qr:print -- --batch ozon_batch_01 --base-url https://domain.ru --out /tmp/qr-print
   mkdir -p ./qr-print
   docker compose -f docker-compose.prod.yml --env-file .env.production cp backend:/tmp/qr-print/. ./qr-print/
   ```
   Для печати только PDF или PNG добавьте `--format pdf|png`; скрипт использует `DATABASE_URL` из окружения контейнера.
5. **Вебхуки мессенджеров и платежей:** указать в кабинетах Telegram/VK/MAX и ЮKassa публичные URL `https://domain.ru/api/webhooks/telegram|vk|max|payment` и те же секреты, что в `.env.production`.
6. **Бэкапы БД:** добавить cron от пользователя с доступом к Docker:
   ```cron
   15 3 * * * cd /opt/carqr && COMPOSE_FILE=docker-compose.prod.yml ENV_FILE=.env.production BACKUP_DIR=/var/backups/carqr /opt/carqr/deploy/backup-postgres.sh >> /var/log/carqr-backup.log 2>&1
   ```
   Проверить восстановление на отдельной БД/staging:
   ```bash
   COMPOSE_FILE=docker-compose.prod.yml ENV_FILE=.env.production \
     ./deploy/restore-postgres.sh /var/backups/carqr/carqr-carqr-<timestamp>.dump.gz --yes
   ./deploy/smoke-test.sh https://domain.ru
   ```
   Ротация: `BACKUP_RETENTION_DAYS` (по умолчанию 14 дней). Резервные копии желательно периодически копировать вне сервера (S3/другой хост).
7. **Мониторинг:** внешний аптайм-монитор (Uptime Kuma / Healthchecks.io / PostgreSQL) на `https://domain.ru/health` каждые 60 с с алертом при `status != ok` или HTTP != 200; просмотр логов `docker compose -f docker-compose.prod.yml logs -f backend caddy`; диск/бэкапы. `/health` проверяет PostgreSQL и Redis.

## Staging и секреты GitHub Actions

В настройках репозитория (Environment `staging`) задать:

| Secret            | Назначение                                                    |
| ----------------- | ------------------------------------------------------------- |
| `STAGING_HOST`    | IP/домен staging-сервера                                      |
| `STAGING_USER`    | SSH-пользователь с доступом к Docker                          |
| `STAGING_SSH_KEY` | приватный SSH-ключ                                            |
| `STAGING_PATH`    | путь к репозиторию на сервере (например `/opt/carqr-staging`) |
| `STAGING_URL`     | публичный URL стенда (например `https://staging.domain.ru`)   |

На staging-сервере нужны свой `.env.staging` (или `.env.production` в `STAGING_PATH` с отдельными БД/доменом/секретами) и DNS для staging-домена. Пока секреты не заданы, workflow `Deploy staging` завершается успешно и пропускает деплой с уведомлением `Staging не настроен`; после добавления секретов автоматический деплой после зелёного CI включится сам.

## Откат

- Быстрый откат кода: на сервере `git checkout <предыдущий-коммит>` и `docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build backend frontend`.
- Откат данных: `deploy/restore-postgres.sh` из ближайшей резервной копии (с `--yes`), затем smoke-проверка.
