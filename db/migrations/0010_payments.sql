-- Up Migration
-- T5.1–T5.3: платежи и идемпотентность вебхуков.
-- Таблица расширяет исходную схему спецификации: хранит локальную копию
-- платежа провайдера и защищает от повторного продления подписки.
CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL,
    provider_payment_id VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL,
    amount NUMERIC(10, 2) NOT NULL,
    currency VARCHAR(3) NOT NULL,
    paid_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(provider, provider_payment_id)
);

CREATE INDEX idx_payments_user_id ON payments(user_id);

-- Down Migration
DROP TABLE IF EXISTS payments;
