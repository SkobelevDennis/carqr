#!/usr/bin/env bash
# Резервная копия PostgreSQL из production-стека (T9.7).
# Пример cron (ежедневно в 03:15):
#   15 3 * * * cd /opt/carqr && COMPOSE_FILE=docker-compose.prod.yml ENV_FILE=.env.production /opt/carqr/deploy/backup-postgres.sh >> /var/log/carqr-backup.log 2>&1
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.production}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

read_env_value() {
  local key="$1"
  local default_value="$2"
  if [[ -f "$ENV_FILE" ]]; then
    local value
    value="$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true)"
    if [[ -n "$value" ]]; then
      printf '%s' "$value"
      return
    fi
  fi
  printf '%s' "$default_value"
}

POSTGRES_USER="$(read_env_value POSTGRES_USER postgres)"
POSTGRES_DB="$(read_env_value POSTGRES_DB carqr)"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_file="${BACKUP_DIR}/carqr-${POSTGRES_DB}-${timestamp}.dump.gz"
tmp_file="${backup_file}.tmp"

cleanup() {
  rm -f "$tmp_file"
}
trap cleanup EXIT

echo "[backup] $(date -u +%FT%TZ) pg_dump ${POSTGRES_DB} (${POSTGRES_USER}) -> ${backup_file}"
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner \
  | gzip -9 > "$tmp_file"

if [[ ! -s "$tmp_file" ]]; then
  echo "[backup] Ошибка: резервная копия пустая" >&2
  exit 1
fi

mv "$tmp_file" "$backup_file"
chmod 600 "$backup_file"

if ! gzip -t "$backup_file"; then
  echo "[backup] Ошибка: архив повреждён" >&2
  exit 1
fi

echo "[backup] Готово: $(du -h "$backup_file" | cut -f1) ${backup_file}"

if [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] && [[ "$RETENTION_DAYS" -gt 0 ]]; then
  find "$BACKUP_DIR" -type f -name 'carqr-*.dump.gz' -mtime +"$RETENTION_DAYS" -print -delete
fi
