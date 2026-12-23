#!/usr/bin/env bash
# 由独立 supervisord 托管的 StripeArk 后端启动脚本（非 root 用户 stripeark 运行）
set -euo pipefail

ENV_FILE="${STRIPEARK_ENV_FILE:-/etc/stripeark/backend.env}"
APP_ROOT="${STRIPEARK_APP_ROOT:-/opt/stripeark}"

cd "$APP_ROOT/current/backend"
if [ -f "$ENV_FILE" ]; then
  # 使用 Node 原生 --env-file 解析 env，避免 shell source 对特殊字符的二次解释
  exec /usr/local/bin/node --env-file="$ENV_FILE" src/index.ts
fi
exec /usr/local/bin/node src/index.ts
