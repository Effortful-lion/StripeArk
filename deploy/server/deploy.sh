#!/usr/bin/env bash
# 服务器端发布脚本：解包 -> 安装后端生产依赖 -> 原子切换 current -> 重启后端 -> 健康检查 -> 失败自动回滚
# 用法: deploy.sh <release.tgz> <git-sha>
set -euo pipefail

BUNDLE="${1:-}"
SHA="${2:-}"
if [ -z "$BUNDLE" ] || [ -z "$SHA" ]; then
  echo "usage: deploy.sh <bundle.tgz> <sha>" >&2
  exit 1
fi
[[ "$SHA" =~ ^[0-9a-fA-F]{7,40}$ ]] || { echo "invalid sha: $SHA" >&2; exit 1; }
[ -f "$BUNDLE" ] || { echo "bundle not found: $BUNDLE" >&2; exit 1; }

APP_ROOT="${STRIPEARK_APP_ROOT:-/opt/stripeark}"
RELEASES="$APP_ROOT/releases"
CURRENT="$APP_ROOT/current"
DATA_DIR="${STRIPEARK_DATA_DIR:-/var/lib/stripeark/data}"
LOG_DIR="${STRIPEARK_LOG_DIR:-/var/log/stripeark}"
BACKUP_DIR="${STRIPEARK_BACKUP_DIR:-/var/backups/stripeark}"
SUPERVISOR_CONF="$APP_ROOT/supervisor/supervisord.conf"
SUPERVISORCTL="/usr/bin/supervisorctl"
SKIP_SERVICE="${STRIPEARK_SKIP_SERVICE:-0}"
SKIP_HTTP_CHECK="${STRIPEARK_SKIP_HTTP_CHECK:-$SKIP_SERVICE}"
HEALTHCHECK="${STRIPEARK_HEALTHCHECK:-$APP_ROOT/bin/healthcheck.sh}"

mkdir -p "$RELEASES" "$DATA_DIR" "$LOG_DIR" "$BACKUP_DIR"
log() { printf '[%s] [deploy] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }

# 1) 发布前备份 SQLite（使用 sqlite3 backup API，保证 WAL 一致性）
if ls "$DATA_DIR"/*.sqlite >/dev/null 2>&1; then
  BK="$BACKUP_DIR/data-$(date +%Y%m%d-%H%M%S)-${SHA:0:8}"
  mkdir -p "$BK"
  python3 - "$DATA_DIR" "$BK" <<'PY'
import glob, os, sqlite3, sys
src_dir, dst_dir = sys.argv[1], sys.argv[2]
for src in glob.glob(os.path.join(src_dir, '*.sqlite')):
    dst = os.path.join(dst_dir, os.path.basename(src))
    s = sqlite3.connect(src)
    d = sqlite3.connect(dst)
    s.backup(d)
    d.close()
    s.close()
PY
  log "sqlite backup -> $BK"
  ls -1dt "$BACKUP_DIR"/data-* 2>/dev/null | tail -n +11 | xargs -r rm -rf
fi

# 2) 解包到 staging 并安装后端生产依赖
STAGING="$RELEASES/.staging-$SHA-$$"
RELEASE_DIR="$RELEASES/$SHA"
cleanup() { rm -rf "$STAGING"; }
trap cleanup EXIT

rm -rf "$STAGING"
mkdir -p "$STAGING"
tar -xzf "$BUNDLE" -C "$STAGING"
if [ ! -f "$STAGING/backend/package.json" ] || [ ! -f "$STAGING/frontend/dist/index.html" ]; then
  log "ERROR: invalid bundle structure"
  exit 1
fi
ln -sfn "$DATA_DIR" "$STAGING/backend/data"
log "installing backend prod dependencies (npm ci --omit=dev)"
(cd "$STAGING/backend" && npm ci --omit=dev --no-audit --no-fund >/dev/null)

rm -rf "$RELEASE_DIR"
mv "$STAGING" "$RELEASE_DIR"
trap - EXIT

# 3) 记录旧版本并原子切换
PREV_TARGET=""
if [ -L "$CURRENT" ]; then
  PREV_TARGET="$(readlink "$CURRENT" || true)"
fi
switch_to() {
  local target="$1"
  ln -sfn "$target" "$CURRENT.tmp"
  if mv -Tf "$CURRENT.tmp" "$CURRENT" 2>/dev/null; then
    return 0
  fi
  # 兼容 macOS 本地模拟（无 GNU mv -T）；服务器 Ubuntu 走上面的原子 rename
  ln -sfn "$target" "$CURRENT"
  rm -f "$CURRENT.tmp"
}
switch_to "$RELEASE_DIR"
log "current -> $RELEASE_DIR"

restart_backend() {
  if [ "$SKIP_SERVICE" = "1" ]; then
    log "SKIP_SERVICE=1, skipping supervisor restart"
    return 0
  fi
  if [ ! -S "$APP_ROOT/run/supervisor.sock" ]; then
    log "supervisord not running, starting it"
    /usr/bin/supervisord -c "$SUPERVISOR_CONF"
    sleep 1
  fi
  "$SUPERVISORCTL" -c "$SUPERVISOR_CONF" reread >/dev/null 2>&1 || true
  "$SUPERVISORCTL" -c "$SUPERVISOR_CONF" update >/dev/null 2>&1 || true
  "$SUPERVISORCTL" -c "$SUPERVISOR_CONF" stop stripeark-backend >/dev/null 2>&1 || true
  "$SUPERVISORCTL" -c "$SUPERVISOR_CONF" start stripeark-backend >/dev/null
}

# 4) 重启后端（有 1~3 秒重启窗口，非零中断蓝绿）
log "restarting stripeark-backend"
restart_backend

# 5) 健康检查；失败自动回滚到上一个 release
if [ "$SKIP_HTTP_CHECK" != "1" ]; then
  if ! bash "$HEALTHCHECK"; then
    log "HEALTHCHECK FAILED for $SHA"
    if [ -n "$PREV_TARGET" ] && [ -d "$PREV_TARGET" ]; then
      log "rolling back to $PREV_TARGET"
      switch_to "$PREV_TARGET"
      restart_backend || true
      bash "$HEALTHCHECK" || true
    else
      log "no previous release to roll back to"
    fi
    echo "$(date '+%Y-%m-%dT%H:%M:%S%z') sha=$SHA status=failed" >> "$LOG_DIR/deployments.log"
    exit 1
  fi
fi

echo "$(date '+%Y-%m-%dT%H:%M:%S%z') sha=$SHA status=success" >> "$LOG_DIR/deployments.log"
log "deploy success: $SHA"

# 6) 清理旧 release（保留最近 5 个，且不动 current）
CUR_REAL="$(readlink -f "$CURRENT" 2>/dev/null || true)"
if [ -d "$RELEASES" ]; then
  ls -1dt "$RELEASES"/*/ 2>/dev/null | tail -n +6 | while IFS= read -r d; do
    d="${d%/}"
    if [ "$(readlink -f "$d" 2>/dev/null || true)" != "$CUR_REAL" ]; then
      rm -rf "$d"
    fi
  done
fi

rm -f "$BUNDLE"
