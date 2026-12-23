#!/usr/bin/env bash
# 由独立 supervisord 托管的 StripeArk 后端启动脚本（非 root 用户 stripeark 运行）
set -euo pipefail

ENV_FILE="${STRIPEARK_ENV_FILE:-/etc/stripeark/backend.env}"
if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi

export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-8000}"
export TRUST_PROXY="${TRUST_PROXY:-1}"

APP_ROOT="${STRIPEARK_APP_ROOT:-/opt/stripeark}"
cd "$APP_ROOT/current/backend"
exec /usr/local/bin/node src/index.ts
