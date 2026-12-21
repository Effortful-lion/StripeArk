#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cleanup() {
  echo ""
  echo "[dev.sh] 正在停止前后端开发服务..."
  kill $(jobs -p) 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "[dev.sh] 启动后端服务 (backend -> http://localhost:8000)..."
(cd "$ROOT_DIR/backend" && npm run dev) &

echo "[dev.sh] 启动前端服务 (frontend -> http://localhost:5173)..."
(cd "$ROOT_DIR/frontend" && npm run dev) &

wait
