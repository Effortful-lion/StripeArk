# 行迹 · 国内旅行智能路线规划工作台（前后端同仓）

基于 **React 18 + Vite + TypeScript + 高德地图 JS API 2.0**（前端）与 **Node.js 24+ + TypeScript + 原生 SQLite + 高德 Web 服务 + OpenAI 兼容大模型 Agent**（后端）的国内旅行路线规划与行程管理应用。全部走真实后端与真实数据，无 Mock 模式。

## 目录结构

```text
.
├── shared/protocol.ts          # 前后端共用协议（原 7 接口冻结，扩展字段向后兼容）
├── frontend/                   # React + Vite + Zustand + 高德 3D 地图
├── backend/                    # Node + TypeScript + SQLite（高德缓存 + 用户/行程数据）
├── docs/                       # 计划、规则说明与 docs/交接证据/
├── dev.sh                      # 并行启动前后端开发服务
└── README.md
```

## 必需配置

1. `frontend/.env.local`：`VITE_AMAP_JS_KEY`（高德 Web端 JS API Key）、`VITE_AMAP_SECURITY_CODE`（安全密钥）。
2. `backend/.env` 或 `backend/.env.local`：按 `backend/.env.example` 填写——
   - `AMAP_WEB_SERVICE_KEY`：高德 Web 服务 Key；
   - `LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`：OpenAI 兼容大模型接口；
   - `LLM_FALLBACK_API_KEY`、`LLM_FALLBACK_BASE_URL`、`LLM_FALLBACK_MODEL`：云端兜底模型（可选；不配则本地模型失败时返回明确错误，不会静默降级）；
   - `JWT_SECRET`：登录 JWT 签名密钥（用随机长字符串）；
   - `SMTP_USER`、`SMTP_PASS`、`SMTP_FROM`：QQ 邮箱 SMTP，注册验证码邮件必需。

真实密钥只写在被 `.gitignore` 忽略的 `.env` / `.env.local` 中，不提交到仓库。

## 启动

```bash
bash ./dev.sh
# 前端 http://localhost:5173 ，后端 http://localhost:8000（/api/health 可自检）
# 需要 Node.js 24 及以上
```

## 界面预览

以下截图均为 2026-12-26 在线上环境 `http://43.134.28.181/` 实拍，数据来自真实后端与高德地图接口。

![工作台与真实行程结果](screenshots/01-workbench.png)

**工作台与真实行程结果**：泉州 2 日行程，包含高德真实道路折线与站点标记、天气、预算明细及出行提醒。

![新建规划表单](screenshots/02-plan-form.png)

**新建规划表单**：填写目的地、出发城市、日期、交通/住宿/节奏与旅行偏好；额度说明实时读取 `/api/health`。

![使用须知弹窗](screenshots/03-usage-policy.png)

**使用须知**：AI 额度、并发池、超时重试与限流规则，数字实时来自后端 `/api/health` 的 `usage_policy`。

![登录注册弹窗](screenshots/04-auth-modal.png)

**登录 / 注册**：QQ 邮箱 + 密码登录，支持邮箱验证码注册。

![移动端工作台](screenshots/05-mobile.png)

**移动端适配**：窄屏下的地图路线、行程概览、预算与出行提醒。

## 使用须知：额度、超时与限流（会直接影响使用体验，先看这里）

为避免被误认为故障，规则在界面与文档里都有明文说明：

- 界面入口：顶栏 **「使用须知」**（小屏为 ⓘ 图标）；新建规划表单底部、行程对话输入框下方也有额度提示与「查看完整规则」入口。弹窗里的数字实时来自后端 `/api/health` 的 `usage_policy`。
- 完整文档：[docs/限流与成本保护说明.md](docs/限流与成本保护说明.md)（含计次口径、身份判定、提示文案对照、排查速查、管理员配置、实现位置与已知边界）。
- 运维示例：[backend/.env.example](backend/.env.example) 中每一项额度变量都有注释。

默认值速览：

| 项目 | 默认规则 | 次数是否扣除 |
|---|---|---|
| AI 生成行程 | 每身份滚动 24 小时 **20 次** | 仅产出有效行程计 1 次；失败、超时、取消自动退还，不扣次数；参数校验失败、并发满载被拒不扣 |
| AI 对话调行程 | 每身份滚动 24 小时 **100 次** | 同上，失败自动退还 |
| AI 并发池 | 全站同时最多 **4 个** AI 请求 | 满载立即提示「当前使用 AI 规划的用户较多，请稍等几秒再试」，**不扣次数** |
| 单次大模型调用 | 超时 **360 秒**（`LLM_TIMEOUT_MS` 可调），失败最多自动重试 **1 次**（共 2 次尝试） | 重试与最终失败均不扣次数 |
| 登录 / 注册 | 每 IP 每分钟 **20 次**（错误密码也计） | 与 AI 额度独立；多人共用出口 IP 会共享 |
| 地图接口 | 每身份每分钟 **180 次** | 与 AI 额度独立 |

身份判定：已登录按账号计额度（换设备同一份，退出登录不重置）；未登录按当前网络出口 IP（同一 Wi-Fi/公司网络多人共享匿名额度）。恢复方式为滚动 24 小时窗口，超限提示会写明预计等待时间，响应头 `Retry-After` 给出秒数。

额度耗尽（429 `RATE_LIMITED`）、并发满载、登录频繁、模型超时（504 `LLM_TIMEOUT`）各自有不同中文提示，按文档「提示文案 → 含义 → 处理方式」表处理即可；反馈问题时请带上响应头 `X-Request-Id`。

管理员调整额度：修改 `backend/.env` 中 `LLM_DAILY_PLAN_LIMIT`、`LLM_DAILY_CHAT_LIMIT`、`LLM_MAX_CONCURRENCY`、`LLM_TIMEOUT_MS`、`LLM_MAX_RETRIES`、`AUTH_RATE_LIMIT_PER_MIN`、`MAP_RATE_LIMIT_PER_MIN` 等环境变量并重启后端即可，界面「使用须知」数字会随 `/api/health` 更新。

## 工程加固与验证（近期）

- 前后端均接入 Vitest：`cd backend && npm test`（87 条）、`cd frontend && npm test`（37 条）。
- 全部写接口接入 zod 运行时入参校验；错误响应带请求关联 ID `X-Request-Id`，内部异常详情只进日志。
- 大模型调用带独立超时、有限退避重试、取消传播与结构化用量日志（`backend/data/backend.log` 的 `llm_call` / `llm_retry` / `llm_call_failed` / `llm_call_cancelled`）；本地模型输出失效（HTTP 失败、无 `tool_calls`、参数 JSON 非法、行程结构校验失败、输出被截断）时同轮自动切换 `LLM_FALLBACK_*` 云端模型，SSE 会带上 `model_source` 与 `fallback_reason`。
- 工程加固第一批证据：[docs/交接证据/工程加固第一批-测试校验与防护-20261223.md](docs/交接证据/工程加固第一批-测试校验与防护-20261223.md)。

## 其它文档

- `docs/功能扩展任务清单-v2-20261222.md`：扩展功能清单与状态。
- `docs/交接证据/`：各功能的实测证据。
