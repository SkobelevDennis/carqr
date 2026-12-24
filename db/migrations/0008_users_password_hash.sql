-- Up Migration
-- T3.1: хеш пароля для email/phone-авторизации (NULL — пользователь без пароля,
-- например созданный служебными скриптами или до появления авторизации).
ALTER TABLE users ADD COLUMN password_hash VARCHAR(255) NULL;

-- Down Migration
ALTER TABLE users DROP COLUMN IF EXISTS password_hash;
