-- Up Migration
-- T1.1: расширение для UUID и перечисления статусов/платформ
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TYPE qr_status AS ENUM ('NEW', 'ACTIVE', 'BLOCKED');
CREATE TYPE messenger_platform AS ENUM ('TELEGRAM', 'VK', 'MAX', 'WHATSAPP');

-- Down Migration
DROP TYPE IF EXISTS messenger_platform;
DROP TYPE IF EXISTS qr_status;
DROP EXTENSION IF EXISTS "uuid-ossp";
