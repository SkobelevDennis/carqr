-- Up Migration
-- T1.7: автообновление users.updated_at при изменении строки.
-- Используется clock_timestamp(), а не NOW(): NOW() фиксируется на начале транзакции,
-- и несколько UPDATE в одной транзакции получали бы одинаковый updated_at.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = clock_timestamp();
    RETURN NEW;
END;
$$;

CREATE TRIGGER users_set_updated_at
BEFORE UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TRIGGER IF EXISTS users_set_updated_at ON users;
DROP FUNCTION IF EXISTS set_updated_at();
