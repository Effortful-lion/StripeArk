#!/usr/bin/env bash
# 发布后健康检查：后端 /api/health + 前端首页（经 nginx）均需 HTTP 200
set -uo pipefail

BACKEND_URL="${1:-http://127.0.0.1:8000/api/health}"
FRONTEND_URL="${2:-http://127.0.0.1:8080/}"
TIMEOUT="${STRIPEARK_HEALTH_TIMEOUT:-30}"

deadline=$((SECONDS + TIMEOUT))
ok_backend=0
ok_front=0

while [ "$SECONDS" -lt "$deadline" ]; do
  if [ "$ok_backend" = "0" ]; then
    code="$(curl -s -o /dev/null -m 3 -w '%{http_code}' "$BACKEND_URL" || true)"
    if [ "$code" = "200" ]; then
      ok_backend=1
    else
      sleep 1
      continue
    fi
  fi
  fcode="$(curl -s -o /dev/null -m 3 -w '%{http_code}' "$FRONTEND_URL" || true)"
  if [ "$fcode" = "200" ]; then
    ok_front=1
    break
  fi
  sleep 1
done

echo "healthcheck: backend_http_200=$ok_backend frontend_http_200=$ok_front"
[ "$ok_backend" = "1" ] && [ "$ok_front" = "1" ]
