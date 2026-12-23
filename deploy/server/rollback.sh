#!/usr/bin/env bash
# 手动回滚：rollback.sh [target-sha，省略则取最新一个非当前 release]
set -euo pipefail

APP_ROOT="${STRIPEARK_APP_ROOT:-/opt/stripeark}"
RELEASES="$APP_ROOT/releases"
CURRENT="$APP_ROOT/current"
SUPERVISOR_CONF="$APP_ROOT/supervisor/supervisord.conf"
SUPERVISORCTL="/usr/bin/supervisorctl"

TARGET="${1:-}"
if [ -n "$TARGET" ]; then
  TARGET_DIR="$RELEASES/$TARGET"
else
  CUR_REAL="$(readlink -f "$CURRENT" 2>/dev/null || true)"
  TARGET_DIR=""
  while IFS= read -r d; do
    d="${d%/}"
    [ -z "$d" ] && continue
    if [ "$(readlink -f "$d" 2>/dev/null || true)" != "$CUR_REAL" ]; then
      TARGET_DIR="$d"
      break
    fi
  done < <(ls -1dt "$RELEASES"/*/ 2>/dev/null || true)
fi

if [ -z "${TARGET_DIR:-}" ] || [ ! -d "$TARGET_DIR" ]; then
  echo "rollback target not found" >&2
  exit 1
fi

ln -sfn "$TARGET_DIR" "$CURRENT.tmp"
if ! mv -Tf "$CURRENT.tmp" "$CURRENT" 2>/dev/null; then
  ln -sfn "$TARGET_DIR" "$CURRENT"
  rm -f "$CURRENT.tmp"
fi
"$SUPERVISORCTL" -c "$SUPERVISOR_CONF" stop stripeark-backend >/dev/null 2>&1 || true
"$SUPERVISORCTL" -c "$SUPERVISOR_CONF" start stripeark-backend >/dev/null
bash "$APP_ROOT/bin/healthcheck.sh"
echo "rolled back to $TARGET_DIR"
