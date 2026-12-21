# 行迹 · 国内旅行智能路线规划工作台（前后端全栈同仓）

基于 **React 18 + Vite + TypeScript + 高德地图 JS API 2.0**（前端）与 **Node.js 24 + TypeScript + 原生 SQLite 缓存 + 多模型兼容 Agent 引擎**（后端）构建的国内旅行路线规划应用。

## 目录结构与核心文档

```text
.
├── shared/
│   └── protocol.ts              # 【唯一冻结契约】前后端物理共用的 7 个接口 IDL
├── frontend/                    # 独立前端工程（React + Vite + Zustand + 高德 3D 地图与贴路折线）
│   ├── .env.local               # 前端高德 Web端 (JS API) Key（已配置）
│   └── src/
├── backend/                     # 独立后端工程（Node 24 + tsx + SQLite 缓存 + 2并发限流 + 防幻觉 Agent）
│   ├── .env                     # 后端高德 Web服务 Key 与大模型 API Key
│   └── src/
├── docs/
│   ├── FRONTEND_DEV_PLAN.md     # 前端全周期计划与 18 项边界防御清单（已全部完成）
│   └── BACKEND_DEV_PLAN.md      # 后端全周期计划与 18 项边界防御清单（已全部完成）
└── dev.sh                       # 一键并行启动前后端开发脚本
```

## 所需密钥清单

1. **前端（`frontend/.env.local`，已配置就绪）**：
   - `VITE_AMAP_JS_KEY`：高德开放平台 **Web端 (JS API)** 类型 Key
   - `VITE_AMAP_SECURITY_CODE`：对应的安全密钥 `securityJsCode`
2. **后端（编辑 `backend/.env` 填入以下 2 项即可联调真实 AI + 高德）**：
   - `AMAP_WEB_SERVICE_KEY`：在高德开放平台**同一个应用**下点击「+ 添加Key」，服务平台勾选 **`Web服务`**
   - `LLM_API_KEY`（及 `LLM_BASE_URL` / `LLM_MODEL`）：支持任意 OpenAI 兼容大模型接口（如 DeepSeek、通义千问 DashScope、OpenAI 等）

## 启动方式

```bash
# 一键同时启动后端 (:8000) 与前端 (:5173)
bash ./dev.sh
```

打开浏览器访问 `http://localhost:5173`：
- 若尚未填好 `backend/.env`，页面默认以 **Mock 独立模式** 完整运行高德 3D 地图路线、手动搜点调序与对话微调；
- 填好 `backend/.env` 后，点击页面顶栏 **「真实后端联调」**（或将 `frontend/.env.local` 中的 `VITE_USE_MOCK` 改为 `false`）即可走真实后端 Agent 与高德路径规划。
