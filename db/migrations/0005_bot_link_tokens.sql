-- Up Migration
-- T1.5: временные токены для привязки ботов через Deep Link (/start <token>)
CREATE TABLE bot_link_tokens (
    token VARCHAR(64) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform messenger_platform NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

-- Down Migration
DROP TABLE IF EXISTS bot_link_tokens;
