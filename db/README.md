# Каталог БД

Схема соответствует разделу 1 [`backend_frontend_spec.md`](../backend_frontend_spec.md). Миграции — `node-pg-migrate` (SQL), применяются через `npm run db:migrate` из корня или `backend/`. Учёт применённых миграций — таблица `pgmigrations`.

## Миграции

| Файл                                           | Содержимое                                                                                                                                                                                                                    |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrations/0001_extensions_and_enums.sql`     | расширение `uuid-ossp`; ENUM `qr_status` (`NEW`, `ACTIVE`, `BLOCKED`), `messenger_platform` (`TELEGRAM`, `VK`, `MAX`, `WHATSAPP`)                                                                                             |
| `migrations/0002_users.sql`                    | `users`                                                                                                                                                                                                                       |
| `migrations/0003_qr_codes.sql`                 | `qr_codes`, FK `user_id → users ON DELETE SET NULL`, индексы `idx_qr_codes_slug`, `idx_qr_codes_user_id`                                                                                                                      |
| `migrations/0004_messenger_bindings.sql`       | `messenger_bindings`, `UNIQUE(user_id, platform)`, FK `ON DELETE CASCADE`                                                                                                                                                     |
| `migrations/0005_bot_link_tokens.sql`          | `bot_link_tokens`, FK `ON DELETE CASCADE`                                                                                                                                                                                     |
| `migrations/0006_messages_log.sql`             | `messages_log`, FK `ON DELETE CASCADE`, индекс `idx_messages_log_qr_ip`                                                                                                                                                       |
| `migrations/0007_users_updated_at_trigger.sql` | функция `set_updated_at()` и триггер `users_set_updated_at` (`BEFORE UPDATE`, `clock_timestamp()`)                                                                                                                            |
| `migrations/0008_users_password_hash.sql`      | `users.password_hash VARCHAR(255) NULL` (хеш пароля для авторизации)                                                                                                                                                          |
| `migrations/0009_qr_codes_photo_enabled.sql`   | `qr_codes.photo_enabled BOOLEAN NOT NULL DEFAULT TRUE` (переключатель приёма фото владельцем)                                                                                                                                 |
| `migrations/0010_payments.sql`                 | `payments` (платежи провайдера: `provider`, `provider_payment_id`, `status`, `amount`, `currency`, `paid_at`, `UNIQUE(provider, provider_payment_id)`, FK `user_id → users ON DELETE CASCADE`, индекс `idx_payments_user_id`) |

Каждый файл содержит секции `-- Up Migration` и `-- Down Migration`; `0008`–`0010` откатывались и накатывались повторно, полный откат ранних миграций проверен на этапе 1. Этапу 4 (мессенджеры и вебхуки) новых миграций не потребовалось. Этап 5 добавил `0010_payments.sql` для идемпотентности платежей и сверки суммы/валюты.

## Команды

| Команда                                       | Назначение                                                                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run db:migrate`                          | Применить все ожидающие миграции                                                                                          |
| `npm run db:rollback`                         | Откатить одну последнюю миграцию                                                                                          |
| `npm run db:create -- <name>`                 | Создать новую миграцию (из `backend/` или через `npm --prefix backend run db:create -- <name>`)                           |
| `npm run db:reset`                            | `DROP SCHEMA public CASCADE` + `CREATE SCHEMA public` + все миграции; при `NODE_ENV=production` требует `--force`         |
| `npm run db:seed -- [--count N] [--batch ID]` | Партия QR в статусе `NEW` (по умолчанию 100 шт., `ozon_batch_01`); slug — 8 символов из `abcdefghjkmnpqrstuvwxyz23456789` |
| `npm run db:verify [-- --verbose]`            | Автопроверка схемы и поведения (75 проверок) относительно спецификации; выполняется в транзакции с `ROLLBACK`             |

## Правила

- Новые изменения схемы — только новой миграцией (не редактировать применённые в проде файлы).
- Для `updated_at`-триггеров использовать `clock_timestamp()` (а не `NOW()`), чтобы время менялось в рамках одной транзакции.
- `db:seed` требует применённых миграций: при отсутствии таблицы `qr_codes` выводит подсказку запустить `npm run db:migrate`.
- В Docker: `docker compose exec backend npm run db:migrate|db:seed|db:verify|db:reset` (каталог `db/` примонтирован в контейнер).
