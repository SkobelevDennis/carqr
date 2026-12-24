-- Up Migration
-- T3.6: переключатель приёма фото владельцем QR-кода.
ALTER TABLE qr_codes ADD COLUMN photo_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Down Migration
ALTER TABLE qr_codes DROP COLUMN IF EXISTS photo_enabled;
