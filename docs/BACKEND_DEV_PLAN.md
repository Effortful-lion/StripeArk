# 国内旅行推荐规划 Agent —— 后端与智能体全周期开发计划及 AI 接手规范

> **文档定位**：本文档是 `backend/`（后端 API、高德 Web 服务网关与旅行规划 Agent 引擎）的**唯一开发蓝图、边界防御规范与进度追踪看板**，与前端规范 [`docs/FRONTEND_DEV_PLAN.md`](./FRONTEND_DEV_PLAN.md) 及前后端唯一冻结契约 [`shared/protocol.ts`](../shared/protocol.ts) 严格配套。任何接手开发的工程师或 AI Agent 必须先通读本文档与 `shared/protocol.ts`。

---

## 1. 架构边界与最高红线（Non-Negotiable Invariants）

1. **接口契约 100% 物理同源**：前后端唯一接口定义位于仓库根目录 `shared/protocol.ts`（共 **7 个接口**）。后端所有路由入参校验、响应构造与错误码必须直接 `import` 自 `../../shared/protocol.ts`，**严禁擅自改动任何接口路径、字段命名、枚举值或响应外壳 `ApiResponse<T>`**。
2. **技术栈锁定（零原生编译坑、全栈 TypeScript 同构）**：
   - 运行时：**Node.js 24+（原生 `fetch` + 原生 `node:sqlite` + 原生 `node:http`）**
   - 语言与执行：**TypeScript 5（严格模式 `strict: true`）+ `tsx`**
   - 本地缓存：**Node 24 原生 `node:sqlite` (`DatabaseSync` + `WAL` 模式)** 持久化缓存高德 POI、路线与天气结果（文件不可写时自动回退内存 `Map`）
   - 大模型接入：**标准 OpenAI 兼容 HTTP 接口**（原生支持 DeepSeek、通义千问 DashScope、OpenAI、智谱、Moonshot、Gemini OpenAI 兼容端点等，无需绑定重型 Python 框架或 MCP 子进程）
3. **双通道防经纬度幻觉铁律**：
   - 大模型在多轮 Tool Calling 与规划生成期间，**严禁手写或复述真实经纬度浮点数**。
   - 后端将高德检索出的真实地点注册到单次请求内的 `CandidateRegistry`（分配短 ID `ref_1, ref_2...`；对话微调时将已有行程站点预注册为 `keep_d1_s1...`）。大模型提交计划时只传 `ref_id`，由后端确定性回填高德 `GCJ-02` 真实坐标、地址、评分与实拍图，并调用高德路径规划算出真实道路折线 `RouteSegment.path`。
4. **下标与单位一致性红线**：
   - `DayPlan.day_index` 严格为 **1-based**（`1 .. travel_days`）。
   - `RouteSegment.from_index` / `to_index` 严格为当日 `DayPlan.stops` 的 **0-based** 下标（`0 .. stops.length - 1`）。
   - 距离单位统一为**米**（整数），通行耗时统一为**秒**（整数），停留时长统一为**分钟**（整数），金额统一为**人民币元**（整数），温度统一为**纯整数摄氏度**。

---

## 2. 后端环境变量规范（`backend/.env.example`）

实际密钥填入 `backend/.env`（已被 `.gitignore` 忽略，严禁入库）：

```dotenv
# 后端监听端口（与 frontend/vite.config.ts 的 /api 代理目标一致）
PORT=8000
HOST=0.0.0.0

# 【必填 1】高德开放平台 "Web服务" 类型 Key（注意：必须是“Web服务”平台，不可填前端“Web端(JS API)”Key）
AMAP_WEB_SERVICE_KEY=your_amap_web_service_key_here
# 可选：若高德控制台开启了数字签名校验则填入私钥，未开启留空即可
AMAP_SIG_SECRET=

# 【必填 2】大模型 API 配置（支持任意 OpenAI 兼容接口：DeepSeek / 通义千问 / OpenAI / Gemini 等）
LLM_API_KEY=your_llm_api_key_here
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat

# 本地 SQLite 高德响应缓存文件路径（保护个人开发者 5000次/月 搜索配额与 3 QPS 限制）
SQLITE_CACHE_PATH=./data/amap_cache.sqlite
```

---

## 3. 目标工程目录与模块职责划分

```text
.
├── shared/
│   └── protocol.ts                   # 【已冻结】前后端物理共用的唯一接口层 IDL（7 个接口）
├── frontend/                         # 独立前端工程（React + Vite + TS + 高德 JS API 2.0）
├── backend/                          # 独立后端工程（Node 24 + TS + 原生 SQLite + Agent 引擎）
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   └── src/
│       ├── index.ts                  # HTTP 服务入口、CORS、请求体限流、信号透传与优雅停机
│       ├── config.ts                 # .env 加载、运行时配置解析与就绪状态诊断
│       ├── utils/
│       │   ├── httpServer.ts         # 轻量路由分发、Query/JSON 解析、统一 ApiResponse 输出与异常兜底
│       │   ├── amapNormalize.ts      # 清洗高德 v3 API 著名的“空字段返回 [] 数组”陷阱、Polyline 解码与保形抽稀
│       │   └── tspOptimizer.ts       # 球面测距、同日站点最近邻顺路防折返重排、权威四项预算汇总计算
│       ├── cache/
│       │   └── sqliteCache.ts        # Node 24 node:sqlite 分级 TTL 缓存（POI 7天 / 路线 3天 / 天气 1小时）
│       ├── services/
│       │   ├── amapClient.ts         # 高德 Web服务 REST 客户端（2并发排队限流 + 3 QPS 退避重试 + 公交无直达自动降级步行）
│       │   └── llmClient.ts          # OpenAI 兼容 Chat Completions & Tool Calling 客户端（兼容 DeepSeek 与 JSON 容错提取）
│       ├── agent/
│       │   └── tripAgent.ts          # 短 ID 防幻觉规划引擎：首次多日行程编排 (planTrip) + 对话局部微调与脏天增量算路 (chatTrip)
│       └── routes/
│           └── apiRoutes.ts          # 严格对齐 shared/protocol.ts 的全部 7 个接口控制器
└── docs/
    ├── FRONTEND_DEV_PLAN.md
    └── BACKEND_DEV_PLAN.md           # 本文档
```

---

## 4. 全功能完整性矩阵（7 接口 × 后端实现闭环）

| 接口规范 (`shared/protocol.ts`) | 后端处理主干逻辑 |
| :--- | :--- |
| `1. GET /api/health` | 实时检查 `LLM_API_KEY` 与 `AMAP_WEB_SERVICE_KEY` 是否有效配置（排除模板占位串），返回 `{ ok: true, llm_ready, amap_ready }` |
| `2. POST /api/trip/plan` | 校验并规范化日期/天数（`1..14` 天）→ 并行预拉目的地天气、核心景点、地道美食与住宿候选注入 `CandidateRegistry`（支持 Agent 自主补搜）→ LLM 基于短 ID 编排每日日程 → TSP 防折返校验与坐标回填 → 按天调用高德路径规划填充真实 `route_segments` → 权威重算 `Budget` 返回 `TripPlan` |
| `3. POST /api/trip/chat` | 将前端传入的 `trip_plan` 已有站点注册为 `keep_*` 短 ID，注入 `active_day_index` 与 `selected_stop_id` 焦点 → Agent 判断纯问答（`updated: false`，0 算路开销）或调用工具搜新点并提交修改后的日程 → **仅对比发生变更的天数增量重算 `route_segments`** + 重算总预算返回 `TripChatData` |
| `4. POST /api/map/route` | 校验 `points.length >= 2` → 按相邻点对 `(points[i], points[i+1])` 依次查 SQLite 缓存或调高德驾车/步行/公交算路接口 → 拼接并保形抽稀 `path: Location[]`，汇总 `total_distance` 与 `total_duration` 返回 `RouteCalcData` |
| `5. GET /api/map/poi` | 若传 `location="lng,lat"` 调高德周边搜索（`/v3/place/around`），否则调关键字搜索（`/v3/place/text`，`extensions=all`），清洗实拍首图、评分、人均消费返回 `POIItem[]` |
| `6. GET /api/map/poi/:poi_id` | 调高德 ID 详情查询（`/v3/place/detail`），提取多张高清 `photos`、营业时间 `open_time`、商圈 `business_area` 与电话返回 `POIDetail` |
| `7. GET /api/map/weather` | 先将城市名解析为高德 `city/adcode`，调高德预报天气（`/v3/weather/weatherInfo?extensions=all`），清洗纯整数 `day_temp` / `night_temp` 返回未来 4 天 `WeatherInfo[]` |

---

## 5. 边界 Case 与极端异常防御清单（18 项后端必检项）

1. **高德错误码精细分类**：准确识别高德 `status === "0"` 下的 `infocode`——`10001/10009`（Key 无效或误填前端 JS Key 导致 `USERKEY_PLAT_NOMATCH`）映射 `AMAP_AUTH_FAILED`；`10003/10004/10019/10020/10021`（超过 `3 QPS` 或配额耗尽）映射 `AMAP_RATE_LIMIT`，返回人话排障提示。
2. **全局 2 并发令牌队列 + 最小发包间隔**：针对高德个人认证严苛的 `3 QPS` 上限，进程内所有高德 HTTP 请求统一经过 `ConcurrencyGate(maxConcurrency = 2, minIntervalMs = 360)`，并在遇到 `AMAP_RATE_LIMIT` 时自动指数退避重试最多 2 次。
3. **SQLite 持久化缓存与无锁回退**：对相同查询参数的 POI、两点路线、城市天气做规范化 Key 落盘缓存；若目录无写权限或 SQLite 初始化失败，自动降级至进程内存 LRU `Map`，绝不崩溃。
4. **高德 v3 API “空字段变 `[]` 空数组”清洗**：高德在无电话、无评分、无营业时间、无地址时返回 `[]` 而非 `""` 或 `null`；所有字段必须经 `cleanStr` / `cleanNum` 转换，严禁将空数组透传污染 JSON 类型。
5. **天气温度与异常值安全解析**：剥离任何潜在符号将 `daytemp` / `nighttemp` 转为合法整数；当高德对县级/别名城市未直接匹配到天气时，自动通过地理编码提取所属市级 `adcode` 二次查询。
6. **公共交通近距离无方案 & 超距步行自动降级**：两站过近（`<800m`）调高德公交接口常返回空 `transits: []`，后端须自动无缝回退调用步行规划；若高德算路彻底无返回（如跨海岛屿），自动使用球面距离 `× 1.28` 与起止点二元数组 `[from, to]` 保底，确保前端路线永不断裂。
7. **长途 Polyline 去重与保形抽稀**：解析高德 `"lng,lat;lng,lat"` 字符串时剔除非法点与连续重复点；单段折线超过 `400` 个顶点时按首尾锁定均匀/曲率保形抽稀至 `<= 400` 点，兼顾贴路精度与前端渲染流畅度。
8. **短 ID (`ref_id`) 强校验与按名自动补救**：LLM 提交行程中的 `ref_id` 若命中注册表直接取真实高德坐标；若 LLM 偶发自造了未注册的 `ref_id` 但提供了真实店名，后端自动补调一次高德 `searchPois(name, city, limit=1)` 认领真实坐标，仍无匹配则安全过滤该无效站点，杜绝 `(0,0)` 幻觉坐标。
9. **同日路线 TSP 防折返优化**：当 LLM 生成的单日有效站点 `>= 3` 且存在显著折返绕路时，以首站（或当日酒店）为锚点执行球面最近邻顺路优化，同时尽量保持早/午/晚餐位于合理时段槽位。
10. **多厂商 LLM 协议兼容**：同时兼容原生 Function Calling (`tools`) 与结构化 JSON 提取（自动剥离 DeepSeek / Qwen 等偶发输出的 `<think>...</think>` 标签及 ```json 代码块围栏），并限制单次请求最多 5 轮 Tool Loop 防无限循环。
11. **输入日期与天数越界钳制**：`travel_days` 强制钳制在 `1..14`；若 `start_date` 缺失或非法默认取今日，自动根据 `start_date + day_index - 1` 补齐每日 `YYYY-MM-DD`。
12. **服务端权威重算 `Budget`**：忽略 LLM 手算的预算加总错误，统一按最终落地的 `days[].stops` 与 `days[].hotel` 结合每日道路总里程估算市内交通费，精确计算四项费用与 `total`。
13. **对话微调脏天检测（Dirty-Day Incremental Routing）**：`/api/trip/chat` 修改行程后，逐天比对新旧 `stops` 的 `poi_id` 序列与 `transportation`；未变动的天数 100% 复用原 `route_segments`，仅对变动天数调高德重算路线。
14. **单站点/空站点算路短路**：某天有效站点 `< 2` 时直接赋 `route_segments = []`；`POST /api/map/route` 入参有效坐标点 `< 2` 时直接返回 `HTTP 400` + `INVALID_PARAMS`。
15. **客户端取消（Abort）级联中断**：当浏览器断开请求（用户点“停止生成”）时，立即触发服务端 `AbortController.abort()` 中止后续 LLM 与高德网络调用。
16. **CORS 全放行与 2MB Body 防护**：原生处理 `OPTIONS` 预检请求，支持前端任意本地端口直连或 Vite 代理；请求体超过 `2MB` 立即返回 `INVALID_PARAMS` 拒绝接收。
17. **空图片字段净化**：POI 无高德实拍图时输出 `photos: []` 且省略 `image_url`（绝不输出 `"[]"` 字符串），完美衔接前端 SVG 占位图。
18. **进程信号优雅回收**：捕获 `SIGINT` / `SIGTERM` 关闭 HTTP 监听并安全关闭 SQLite 连接。

---

## 6. 分阶段开发实施计划与验收清单（AI 接手进度看板）

### Phase 1：仓库结构拆分与后端工程基建（预计耗时：15%）
- [x] 将前端独立迁移至 `frontend/`，唯一契约抽取至 `shared/protocol.ts`
- [x] 初始化 `backend/` 工程（`package.json`、`tsconfig.json`、`.env.example`、`src/config.ts`、`src/utils/httpServer.ts`）
- **验收标准**：`backend` 依赖安装完成，`tsc --noEmit` 严格检查通过。

### Phase 2：SQLite 持久化缓存与高德 Web 服务限流客户端（预计耗时：25%）
- [x] 实现 `backend/src/cache/sqliteCache.ts`（分级 TTL 持久化缓存 + 内存降级）
- [x] 实现 `backend/src/utils/amapNormalize.ts`（`[]` 空字段清洗、Polyline 解析与保形抽稀）
- [x] 实现 `backend/src/services/amapClient.ts`（2 并发队列 + `3 QPS` 退避重试 + POI 关键字/周边搜索、POI 详情、驾车/步行/公交算路与近距公交自动降级步行、天气预报与市级 `adcode` 回退）
- **验收标准**：所有高德数据结构严格对齐 `shared/protocol.ts`，错误码准确映射至 `ApiErrorCode`。

### Phase 3：顺路优化与多模型兼容 LLM 客户端（预计耗时：15%）
- [x] 实现 `backend/src/utils/tspOptimizer.ts`（球面距离、防折返顺路重排、权威预算重算）
- [x] 实现 `backend/src/services/llmClient.ts`（OpenAI 兼容 Chat + Tool Calling、`<think>` 剥离与 JSON 安全提取、`AbortSignal` 级联取消）
- **验收标准**：兼容 DeepSeek / 通义千问 / OpenAI 等标准接口，异常与超时可被精确捕获映射为 `LLM_UPSTREAM_ERROR`。

### Phase 4：短 ID 防幻觉旅行规划与对话微调 Agent（预计耗时：25%）
- [x] 实现 `backend/src/agent/tripAgent.ts`：
  - `planTripWithAgent`：并发预检索 + Agent 自主补搜 + `CandidateRegistry` 短 ID 回填真实高德坐标 + 按名补救 + 每日真实道路折线生成
  - `chatAdjustTripWithAgent`：已有站点 `keep_*` 注册 + 焦点上下文感知 + 纯问答/改行程精准分流 + 脏天增量重算路线
- **验收标准**：大模型全程零经纬度读写，生成的 `TripPlan` 100% 包含真实坐标、预算与贴路折线。

### Phase 5：7 个冻结 HTTP 接口路由挂载与服务入口（预计耗时：10%）
- [x] 实现 `backend/src/routes/apiRoutes.ts`（完整挂载 `API_ENDPOINTS` 全部 7 个接口）与 `backend/src/index.ts`
- **验收标准**：后端独立启动监听 `:8000`，7 个路由路径、方法、入参校验与响应外壳完全符合 `shared/protocol.ts`。

### Phase 6：前后端双端联合类型检查、构建与真实 HTTP 冒烟回归（预计耗时：10%）
- [x] 验证 `frontend`（引用 `../shared/protocol.ts`）执行 `npm run typecheck && npm run build` 零错误
- [x] 验证 `backend` 执行 `npm run typecheck` 零错误，并真实启动后端进程对 `/api/health`、参数校验、错误处理做 HTTP 冒烟实测
- [x] 更新根目录 `README.md` 双端一键启动说明，回写本文档全部 `[x]` 勾选状态
