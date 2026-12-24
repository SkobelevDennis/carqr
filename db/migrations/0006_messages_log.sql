-- Up Migration
-- T1.6: лог отправок и защита от спама / бан-лист
CREATE TABLE messages_log (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    qr_code_id UUID NOT NULL REFERENCES qr_codes(id) ON DELETE CASCADE,
    sender_ip INET NOT NULL,
    sender_fingerprint VARCHAR(128) NULL,
    has_photo BOOLEAN NOT NULL DEFAULT FALSE,
    is_blocked_sender BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_messages_log_qr_ip ON messages_log(qr_code_id, sender_ip, created_at);

-- Down Migration
DROP INDEX IF EXISTS idx_messages_log_qr_ip;
DROP TABLE IF EXISTS messages_log;
