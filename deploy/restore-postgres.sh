#!/usr/bin/env bash
# Восстановление PostgreSQL из резервной копии (T9.7).
# ВНИМАНИЕ: заменяет данные в целевой БД. Используйте на staging/после проверки бэкапа.
# Использование:
#   COMPOSE_FILE=docker-compose.prod.yml ENV_FILE=.env.production \
#     ./deploy/restore-postgres.sh backups/carqr-carqr-20261223T031500Z.dump.gz --yes
set -euo pipefail

if [[ "${1:-}" == "" ]] || [[ "${1:-}" == "--help" ]] || [[ "${1:-}" == "-h" ]]; then
  echo "Использование: $0 <backup.dump.gz> [--yes]"
  exit 0
fi

BACKUP_FILE="$1"
CONFIRM="${2:-}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.production}"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "[restore] Файл не найден: $BACKUP_FILE" >&2
  exit 1
fi
if ! gzip -t "$BACKUP_FILE"; then
  echo "[restore] Архив повреждён: $BACKUP_FILE" >&2
  exit 1
fi
if [[ "$CONFIRM" != "--yes" ]]; then
  echo "[restore] Для подтверждения восстановления (данные будут перезаписаны) передайте --yes" >&2
  exit 1
fi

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

echo "[restore] Восстановление ${BACKUP_FILE} -> ${POSTGRES_DB} (${POSTGRES_USER})"
gunzip -c "$BACKUP_FILE" | docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction
echo "[restore] Готово. Проверьте GET /health и данные приложения."
