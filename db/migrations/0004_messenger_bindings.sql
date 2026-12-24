-- Up Migration
-- T1.4: привязанные мессенджеры (Deep Linking)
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

-- Down Migration
DROP TABLE IF EXISTS messenger_bindings;
