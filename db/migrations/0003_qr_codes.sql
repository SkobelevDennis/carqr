-- Up Migration
-- T1.3: пул QR-кодов (таблички для маркетплейсов)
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

-- Down Migration
DROP INDEX IF EXISTS idx_qr_codes_user_id;
DROP INDEX IF EXISTS idx_qr_codes_slug;
DROP TABLE IF EXISTS qr_codes;
