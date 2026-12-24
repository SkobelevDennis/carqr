#!/usr/bin/env bash
# Smoke-проверка задеплоенного стенда (T9.6/T9.7):
#   ./deploy/smoke-test.sh https://domain.ru [slug]
set -euo pipefail

BASE_URL="${1:-http://localhost}"
SLUG="${2:-}"
BASE_URL="${BASE_URL%/}"

echo "[smoke] GET ${BASE_URL}/health"
health="$(curl -fsS --max-time 10 "${BASE_URL}/health")"
echo "$health" | grep -q '"status":"ok"' || {
  echo "[smoke] health-check не ok: $health" >&2
  exit 1
}
echo "$health" | grep -q '"db":"up"' || {
  echo "[smoke] PostgreSQL недоступен: $health" >&2
  exit 1
}
echo "$health" | grep -q '"redis":"up"' || {
  echo "[smoke] Redis недоступен: $health" >&2
  exit 1
}

echo "[smoke] GET ${BASE_URL}/ (frontend)"
curl -fsS --max-time 10 -o /dev/null "${BASE_URL}/"

if [[ -n "$SLUG" ]]; then
  echo "[smoke] GET ${BASE_URL}/api/qr/${SLUG}"
  code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "${BASE_URL}/api/qr/${SLUG}")"
  if [[ "$code" != "200" && "$code" != "403" && "$code" != "404" ]]; then
    echo "[smoke] Неожиданный статус API: ${code}" >&2
    exit 1
  fi
fi

echo "[smoke] OK: ${BASE_URL}"
