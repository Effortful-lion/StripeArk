# StripeArk 自动化部署（deploy 分支）

## 形态
- **CI**：GitHub Actions（`.github/workflows/deploy.yml`）在 push/PR 时跑 shell 语法检查、前后端 typecheck/单测、前端构建。
- **CD**：`deploy` 分支 push 且 CI 通过后，workflow 通过 SSH 把发布包传到服务器并执行 `/opt/stripeark/bin/deploy.sh`（workflow_dispatch 可手动触发）。
- **服务器**：Ubuntu 20.04，无 systemd（PID1=dumb-init），用**独立 supervisord**（不动平台自带 /etc/supervisord.conf）守护后端；nginx 托管前端静态并反代 `/api`。
- **目录**：
  - `/opt/stripeark/releases/<sha>` 每次发布独立目录
  - `/opt/stripeark/current -> releases/<sha>` 原子软链切换
  - `/var/lib/stripeark/data` SQLite 数据（backend/data 软链指向它，发版不丢数据）
  - `/var/log/stripeark/` 部署与服务日志
  - `/var/backups/stripeark/` 发布前 SQLite 备份（保留 10 份）
  - `/etc/stripeark/backend.env` 生产密钥（root:stripeark 640，永不入库）
- **前端零中断**：换 `current` 软链即生效（nginx root 指向 `current/frontend/dist`），无需 reload nginx。
- **后端**：supervisor 重启约 1~3 秒窗口（非零中断蓝绿）。SSE/长连接在重启时会被中断，后续可评估双实例蓝绿。

## 一次性服务器初始化
1. 服务器上以 `stripeark` 用户从 fork 拉取 `deploy` 分支仓库（用于执行 bootstrap）：
   ```bash
   cd /opt/stripeark && git clone -b deploy git@github.com:Effortful-lion/StripeArk.git src
   bash /opt/stripeark/src/deploy/server/bootstrap.sh
   ```
   bootstrap 会创建目录、安装脚本到 `/opt/stripeark/bin`、装独立 supervisord 配置、生成 `/etc/stripeark/backend.env` 模板、安装统一 nginx 站点（80 端口：`/` 与 `/api/` 服务 StripeArk，`/v1` 保留原 Ollama 网关鉴权，密钥从原配置迁移，不落仓库）。
2. 编辑 `/etc/stripeark/backend.env` 填入真实值（AMAP_WEB_SERVICE_KEY、AMAP_SIG_SECRET、LLM_API_KEY、LLM_BASE_URL、LLM_MODEL、JWT_SECRET 等）。可用本机 `backend/.env` 的真实值，只写到服务器，不入库。
3. 在 fork 仓库 `Settings -> Secrets and variables -> Actions` 配置：
   - `VITE_AMAP_JS_KEY`、`VITE_AMAP_SECURITY_CODE`（前端构建用）
   - `DEPLOY_HOST`（43.134.28.181）、`DEPLOY_USER`（stripeark）、`DEPLOY_PORT`（22，可省略）
   - `DEPLOY_SSH_KEY`（专用部署私钥，建议单独生成）
   - `DEPLOY_KNOWN_HOSTS`（`ssh-keyscan -p 22 43.134.28.181` 的 known_hosts 行）
4. 部署专用公钥加入服务器 `/home/stripeark/.ssh/authorized_keys`。

## 发布流程
- 推送到 `deploy` 分支 → CI 通过 → 自动部署到服务器。
- 服务器端 deploy.sh 流程：备份 SQLite → 解包新 release → `npm ci --omit=dev` → 原子切换 current → `supervisorctl restart stripeark-backend` → `/api/health` + 首页 200 检查 → 失败自动回滚上一版 → 成功记 `/var/log/stripeark/deployments.log` → 清理旧 release（保留最近 5 个）。
- 手动回滚：`ssh stripeark@43.134.28.181 'bash /opt/stripeark/bin/rollback.sh'`（可指定 sha）。
- 访问：`http://43.134.28.181/`（当前无域名、无 HTTPS；模型网关仍在 `http://43.134.28.181/v1`）。

## 注意
- 正式上线前把 workflow 的 deploy 触发分支从 `deploy` 切到 `main`，并迁移到上游仓库配置同样 Secrets。
- 发布基线只取已提交的代码；本地未提交改动不入发布包。
