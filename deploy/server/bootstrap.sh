#!/usr/bin/env bash
# 服务器一次性初始化（以 stripeark 用户执行；仅 nginx 相关步骤用 sudo）
# 在服务器上进入仓库 deploy/server 目录执行：bash bootstrap.sh
set -euo pipefail

if [ "$(id -un)" = "root" ]; then
  echo "请用 stripeark 用户执行（脚本内部按需使用 sudo），不要用 root 直接跑" >&2
  exit 1
fi

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_SRC="$(cd "$SRC_DIR/.." && pwd)"
APP_ROOT=/opt/stripeark
log() { printf '[bootstrap] %s\n' "$*"; }

mkdir -p "$APP_ROOT"/releases "$APP_ROOT"/bin "$APP_ROOT"/run "$APP_ROOT"/supervisor/conf.d \
         /var/lib/stripeark/data /var/log/stripeark /var/backups/stripeark

install -m 755 "$SRC_DIR/run-backend.sh" "$SRC_DIR/deploy.sh" "$SRC_DIR/rollback.sh" "$SRC_DIR/healthcheck.sh" "$APP_ROOT/bin/"
install -m 644 "$DEPLOY_SRC/supervisor/supervisord.conf" "$APP_ROOT/supervisor/supervisord.conf"
install -m 644 "$DEPLOY_SRC/supervisor/conf.d/stripeark-backend.conf" "$APP_ROOT/supervisor/conf.d/stripeark-backend.conf"
log "scripts & supervisor config installed"

if [ ! -f /etc/stripeark/backend.env ]; then
  sudo install -m 640 -o root -g stripeark "$DEPLOY_SRC/env/backend.env.example" /etc/stripeark/backend.env
  log "已生成 /etc/stripeark/backend.env 模板，请填写真实密钥后再首次发布"
else
  log "/etc/stripeark/backend.env 已存在，保持不变"
fi

sudo install -m 644 "$DEPLOY_SRC/nginx/stripeark.conf" /etc/nginx/sites-available/stripeark
sudo ln -sfn /etc/nginx/sites-available/stripeark /etc/nginx/sites-enabled/stripeark
sudo nginx -t
if pgrep -x nginx >/dev/null 2>&1; then
  sudo nginx -s reload
else
  sudo nginx
fi
log "nginx site installed (listen 8080), ollama-gateway untouched"

if [ ! -S "$APP_ROOT/run/supervisor.sock" ]; then
  /usr/bin/supervisord -c "$APP_ROOT/supervisor/supervisord.conf"
  sleep 1
fi
/usr/bin/supervisorctl -c "$APP_ROOT/supervisor/supervisord.conf" update || true
log "bootstrap done"
