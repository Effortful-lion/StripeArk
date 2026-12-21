> **文档定位**：本文档是 `frontend/`（独立前端工程）的**唯一开发蓝图、功能验收清单与 AI 接手执行手册**。任何后续接手开发的工程师或 AI Agent 必须先通读本文档、后端规范 [`docs/BACKEND_DEV_PLAN.md`](./BACKEND_DEV_PLAN.md) 与前后端唯一契约 [`shared/protocol.ts`](../shared/protocol.ts)。

---

## 1. 项目边界与最高红线（Non-Negotiable Invariants）

1. **前后端目录分离**：前端工程独立位于 `frontend/` 目录，后端工程独立位于 `backend/` 目录，双方物理共用根目录唯一冻结契约 `shared/protocol.ts`。
2. **接口契约绝对冻结**：`src/types/protocol.ts` 是前后端唯一接口规范（共 **7 个接口**）。**严禁修改、重命名或删减 `src/types/protocol.ts` 中的任何接口路径、字段名称、枚举值、坐标系约定（`GCJ-02`，`{ lng, lat }`）及单位约定（距离米、通行耗时秒、停留时长分钟、金额元、温度纯数字摄氏度）**。
3. **技术栈选型锁定**：
   - 构建与框架：**React 18/19 + Vite 6 + TypeScript 5（严格模式 `strict: true`）**
   - 状态管理：**Zustand**（强制物理拆分为“低频行程地图仓”与“高频聊天交互仓”，严禁混仓导致地图闪烁）
   - 样式与图标：**Tailwind CSS** + **Lucide React**
   - 地图引擎：**高德地图 JS API 2.0**（官方加载器 `@amap/amap-jsapi-loader`，采用纯 TypeScript 命令式控制器 `MapController` 封装，**不引入**第三方黑盒 React 地图组件包装层）
4. **下标体系防混淆红线（极易踩坑）**：
   - `DayPlan.day_index` 为 **1-based**（第 1 天为 `1`，第 2 天为 `2`）。
   - `RouteSegment.from_index` / `to_index` 为当日 `DayPlan.stops` 数组的 **0-based** 下标（`0 .. stops.length - 1`）。任何数组寻址必须显式区分，严禁混用！

---

## 2. 环境变量与启动配置规范

前端根目录必须提供 `.env.example`（实际密钥填入本地 `.env.local`，加入 `.gitignore` 严禁提交）：

```dotenv
# 后端 API 基础地址（留空则走 Vite devServer /api 代理转发至 http://localhost:8000）
VITE_API_BASE_URL=

# 高德地图 Web端 (JS API) 专用 Key（注意：必须是“Web端(JS API)”类型，填“Web服务”Key会报 USERKEY_PLAT_NOMATCH）
VITE_AMAP_JS_KEY=your_amap_js_api_key_here

# 高德地图 JS API 2.0 安全密钥（本地开发明文注入；若部署线上走 Nginx /_AMapService 代理则填 VITE_AMAP_SERVICE_HOST）
VITE_AMAP_SECURITY_CODE=your_amap_security_jscode_here
VITE_AMAP_SERVICE_HOST=

# 是否默认开启前端内置 Mock 模式（true | false，开启后无需后端即可完整体验生成、真实折线地图、搜点编辑与对话微调）
VITE_USE_MOCK=false
```

---

## 3. 目标工程目录与模块职责划分

接手 AI 必须严格按以下目录职责组织代码，禁止将地图命令式逻辑、API 请求与大段 JSX 堆砌在单个超大文件中（单文件控制在 300 行以内）：

```text
.
├── docs/
│   └── FRONTEND_DEV_PLAN.md          # 本文档：全周期计划、边界清单与进度追踪
├── index.html                        # 页面入口与标题
├── package.json
├── tsconfig.json
├── vite.config.ts                    # 配置 @ 路径别名与 /api -> localhost:8000 代理
├── .env.example
└── src/
    ├── main.tsx                      # React 挂载入口（需兼容 StrictMode 双次挂载）
    ├── App.tsx                       # 顶层工作台外壳：顶部状态栏 + 左右分屏静态容器
    ├── types/
    │   ├── protocol.ts               # 【已冻结】前后端唯一接口层 IDL，严禁破坏性修改
    │   └── amap.d.ts                 # 高德 window._AMapSecurityConfig 与核心实例补充类型
    ├── services/
    │   ├── http.ts                   # 统一 fetch/axios 封装：超时分级、AbortController、ApiResponse 拆包、3 QPS 退避重试
    │   ├── api.ts                    # 严格对齐 protocol.ts 的 7 个接口调用函数（支持运行时切换 Real / Mock）
    │   └── mockData.ts               # 高保真多日国内行程 Mock 数据（含真实高德道路多点折线 path）与模拟处理器
    ├── stores/
    │   ├── tripStore.ts              # 低频行程状态仓：tripPlan、activeDayIndex('all'|number)、selectedStopId、undoStack、localStorage 持久化
    │   └── chatStore.ts              # 高频对话状态仓：messages、isStreaming/isLoading、abortController（与地图渲染物理隔离）
    ├── utils/
    │   ├── geo.ts                    # isValidGcj02 坐标校验、两点球面距离兜底估算、高德官方导航 URI 生成器
    │   ├── budget.ts                 # recalculateBudget 纯函数：站点增删改后本地实时重算四项预算与总计
    │   ├── format.ts                 # 米->公里、秒->分钟/小时、日期跨度联动计算、安全图片 URL 处理
    │   └── exportMarkdown.ts         # 一键生成结构化 Markdown 完整旅行路书与剪贴板导出
    ├── map/
    │   ├── amapLoader.ts             # 单例加载器：严格先注入 _AMapSecurityConfig 再 load JS API 2.0，捕获鉴权异常
    │   └── MapController.ts          # 纯 TS 命令式控制器：实例生命周期、按天分色真实折线、序号气泡、酒店锚点、镜头互斥锁
    └── components/
        ├── TopStatusBar.tsx          # 品牌栏、/api/health 状态灯、Mock/联调一键切换开关、新建行程/导出按钮
        ├── PlanFormModal.tsx         # 行程生成表单（城市、日期双向联动、交通、住宿、偏好标签、自由备注）
        ├── LeftWorkspace.tsx         # 左栏容器：天气预报条 + 四项预算卡 + Day Tab 切换 + 每日站点时间轴
        ├── WeatherStrip.tsx          # 目的地多日天气卡片（支持调 GET /api/map/weather 独立刷新）
        ├── BudgetCard.tsx            # 门票/住宿/餐饮/交通四项明细与总费用看板
        ├── DayTimeline.tsx           # 单日主题、酒店卡片、站点卡片列表 + 相邻两站真实距离/耗时连接线 + 上下移/删除/加站
        ├── PoiSearchModal.tsx        # 手动搜点加站弹窗（调 GET /api/map/poi，350ms 防抖 + IME 中文合成保护）
        ├── PoiDetailDrawer.tsx       # 站点/地图气泡详情浮层（调 GET /api/map/poi/:poi_id + 内存缓存展示多图/营业时间/电话）
        ├── ChatAssistantPanel.tsx    # Agent 对话微调面板（调 POST /api/trip/chat、选中站点锚点注入、一键撤销上轮 AI 修改）
        └── MapCanvas.tsx             # React.memo 锁死的零重绘地图宿主容器 + 地图图例/天数过滤浮层 + Key 缺失指引降级卡
```

---

## 4. 全功能完整性矩阵（7 接口 × 前端闭环映射）

实现完成后，7 个冻结接口必须在前端拥有完整、无死角的消费闭环：

| 接口规范 (`protocol.ts`) | 前端触发入口 | 核心状态流转与 UI 反馈 |
| :--- | :--- | :--- |
| `1. GET /api/health` | 应用启动时 & 点击顶部状态灯刷新 | 展示后端连通性、`llm_ready`、`amap_ready`；若后端未启动，提示可一键开启 Mock 模式独立调试 |
| `2. POST /api/trip/plan` | 首次打开或点击「新建规划」提交 `PlanFormModal` | 展示分阶段真实等待提示（支持中途取消）；返回 `TripPlan` 后写入 `tripStore` + `localStorage`，清空旧 `undoStack`，地图自动绘制全天/首日真实贴路路线并 `setFitView` |
| `3. POST /api/trip/chat` | `ChatAssistantPanel` 发送自然语言指令或快捷微调词 | 自动附带当前最新 `trip_plan`、最近 10 条 `history`、`active_day_index`、`selected_stop_id`；若返回 `updated: true`，先将旧行程压入 `undoStack`，再替换新 `trip_plan` 并聚焦被修改的天数 |
| `4. POST /api/map/route` | 用户手动上移/下移/删除/新增某天站点，或切换当日交通方式 | 本地立即乐观更新站点顺序与 `Budget`；当当日有效坐标站点 `>= 2` 时，带 `AbortController` 请求重算该天 `route_segments`，成功后更新地图贴路折线与两站间距离/分钟数 |
| `5. GET /api/map/poi` | 点击某天底部「+ 手动添加景点/餐饮」打开 `PoiSearchModal` | 输入框防抖检索当前城市（若当前选中了某站点可勾选“搜该站周边”传 `location=lng,lat`），点选结果后选择作为“景点”或“早/午/晚餐”插入当日行程并触发接口 4 重算路线 |
| `6. GET /api/map/poi/:poi_id` | 点击地图上的站点气泡或时间轴卡片的「查看详情」 | 先查前端 `Map<poi_id, POIDetail>` 缓存，未命中再请求接口；在浮层展示高清实拍轮播图、营业时间、商圈、电话及「高德导航到这里」按钮 |
| `7. GET /api/map/weather` | 点击天气栏右侧「刷新天气」按钮 | 单独刷新 `tripPlan.weather_info` 并更新 `localStorage`，不影响已编辑的每日站点 |

---

## 5. 边界 Case 与极端异常防御清单（18 项必检项）

任何接手开发的 AI 在编写对应模块时，**必须逐条落实以下 18 项边界防护**，禁止只写 Happy Path：

### A. 高德地图与空间几何边界（7 项）
1. **安全密钥注入时序与 Key 类型报错隔离**：`window._AMapSecurityConfig` 必须在调用 `AMapLoader.load()` **之前**赋值。若用户未配 `VITE_AMAP_JS_KEY` 或误填了后端的 Web 服务 Key（高德抛出 `USERKEY_PLAT_NOMATCH` / 加载失败），`MapCanvas` 必须捕获错误并渲染清晰的《高德前端 Key 配置排障卡片》，**严禁导致整页 React 崩溃白屏**，左侧表单、行程编辑、对话与导出功能须继续正常可用。
2. **React `<StrictMode>` 双挂载与 WebGL 泄漏防护**：开发模式下 `useEffect` 会连续执行 `mount -> unmount -> mount`。`MapCanvas` 必须维护局部变量 `let cancelled = false`，若 `AMapLoader.load` 异步完成时组件已卸载，立即放弃初始化或销毁实例，防止产生两个重叠地图画布或耗尽浏览器 WebGL 上下文。
3. **非法/零值/颠倒坐标守卫 (`isValidGcj02`)**：后端或 LLM 可能偶发产出 `{ lng: 0, lat: 0 }`、`NaN`、`null` 或经纬度写反（中国境内合理范围约 `lng: 73~136, lat: 3~54`，通用合法范围 `lng: -180~180, lat: -90~90` 且排除 `(0,0)`）。渲染 Marker 与拼接路线前必须经 `isValidGcj02` 过滤：无效坐标点不在地图打点、不送入 `POST /api/map/route`，并在左侧站点卡片打上“坐标异常”角标，防止 `setFitView` 把镜头拉到非洲几内亚湾 `(0,0)` 或令高德 SDK 抛异常中断渲染。
4. **单日站点数 `< 2` 的退化处理**：
   - 当日有效站点 `=== 0` 时：清空当日折线，**禁止**调用 `POST /api/map/route`；若有 `hotel` 且坐标合法则聚焦酒店，否则保持城市视野。
   - 当日有效站点 `=== 1` 时：清空 `route_segments = []`，**禁止**调用 `POST /api/map/route`（接口契约要求 `points.length >= 2`），地图仅渲染该单点并将缩放级别平滑设为 `zoom = 15`。
5. **`route_segments` 缺失或空 `path` 虚线直连降级**：当某段 `RouteSegment` 因高德公交无直达/跨海/限流导致 `path` 为空数组，或 `route_segments` 长度与 `stops.length - 1` 不一致时，`MapController` 自动取起止两站坐标绘制一条**灰色半透明虚线**作为视觉兜底，并在左侧两站连接处显示“直线估算 · 点击重试算路”，绝不让路线断成空白。
6. **同坐标或极近点重叠（如上午逛景区、中午吃景区内餐厅）**：若相邻两站经纬度完全一致（或球面距离 `< 15m`），气泡序号需做轻微像素偏移（或合并角标）避免完全盖死下层点击事件，且跳过长度为 0 的退化折线绘制。
7. **分天配色、交通线型与主次视觉层级**：
   - 多天同屏（`activeDayIndex === 'all'`）时，按 `DAY_PALETTE`（至少 6 种高对比度色板循环）区分每天折线与序号底色；
   - 选中具体某天（如 `Day 2`）时，仅渲染（或高亮加粗 `strokeWeight: 6, opacity: 0.95`）当天路线与序号气泡 `1..K` + 当晚酒店图标，其余天隐藏或压暗至 `opacity: 0.2`，确保路线交错时不眼花；
   - 步行段（`mode === 'walking'`）采用虚线 `strokeStyle: 'dashed'`，驾车/公交采用带白色方向箭头的实线 `showDir: true`。

### B. 异步并发、竞态与网络容错边界（6 项）
8. **连续快速编辑的算路竞态（Race Condition）**：用户连续点击 3 次“上移/删除”会连续触发 3 次 `POST /api/map/route`。必须为算路请求维护每个 `day_index` 独立的 `AbortController` 与递增版本号 `routeReqSeq`：新请求发出前立即 `abort()` 旧请求，响应返回时校验版本号一致才写回 `route_segments`，彻底杜绝慢返回的旧路线覆盖新站点顺序。
9. **AI 长耗时请求（15~60s）锁态与主动取消**：
   - `http.ts` 超时必须分级：普通查询接口 `15,000ms`，`POST /api/trip/plan` 与 `POST /api/trip/chat` 设为 `120,000ms`；
   - 当 AI 正在生成或对话修改行程时，提供显式「停止生成」按钮（触发 `AbortController.abort()`），同时禁用左侧站点的手动增删移动按钮（防用户手改与在途 AI 返回的 `trip_plan` 互相覆盖冲突）。
10. **手动编辑成功但后端重算路线失败的优雅保留**：用户手动调整站点顺序后，若 `POST /api/map/route` 因后端报错或断网失败，**必须保留用户已调整好的站点列表与新预算**（严禁回滚用户的编辑成果），仅将该日 `route_segments` 置为直线兜底态并在顶部弹出可点击重试的轻提示。
11. **中文输入法合成保护与配额节约**：高德个人开发者每月仅 5,000 次搜索配额且限 `3 QPS`。`PoiSearchModal` 搜索框必须监听 `onCompositionStart` / `onCompositionEnd`（打拼音未上屏期间绝不触发搜索）+ `350ms` 防抖 + 空字符串拦截；`PoiDetailDrawer` 对已查过的 `poi_id` 做会话级内存缓存，反复点击同一气泡 0 重复请求。
12. **高德 `AMAP_RATE_LIMIT` 自动退避重试**：当后端返回 `error_code === 'AMAP_RATE_LIMIT'` 或 HTTP `429` 时，`http.ts` 自动等待 `1200ms` 静默重试 1 次（仅对幂等查询与 `/api/map/route` 生效），仍超限再向用户展示“高德并发繁忙，请 2 秒后重试”。
13. **高德图片防盗链与裂图降级**：所有渲染 `image_url` 和 `photos[]` 的 `<img>` 标签必须加 `referrerPolicy="no-referrer"` 与 `loading="lazy"`，并绑定 `onError` 回退至带站点名称首字的本地渐变 SVG 占位图，严禁出现破损裂图图标。

### C. 状态一致性、缓存安全与交互边界（5 项）
14. **高频聊天流与命令式地图物理隔离**：`MapCanvas` 仅订阅 `tripStore`（通过 `useTripStore.subscribe` 驱动 `MapController` 增量更新覆盖物，不调 `map.destroy()` 重建底图），**严禁订阅 `chatStore`**；且在 `MapController` 调用 `setFitView` / `panTo` 前后加 `isProgrammaticMove` 标志位，防止程序化镜头动画误触发地图拖拽事件死循环。
15. **本地预算一致性重算 (`recalculateBudget`)**：前端每次手动新增、删除站点或修改站点 `cost` 时，必须立即调用 `recalculateBudget` 重新汇总 `total_attractions`（`kind === 'attraction'` 求和）、`total_meals`（`kind === 'meal'` 求和）、`total_hotels`（各天 `hotel.price_per_night` 求和）与 `total`（四项之和，`Math.round` 取整消除浮点尾差）。
16. **AI 改坏行程的一键撤销（Undo）**：`POST /api/trip/chat` 返回 `updated: true` 覆盖当前行程前，自动深拷贝当前 `tripPlan` 压入 `undoStack`（保留最近 5 步），在对话消息气泡旁和顶部栏提供「撤销本次修改」按钮，一键秒回上一版行程与路线。
17. **`localStorage` 版本化校验与无痕模式容错**：使用带版本号的存储键（如 `trip_planner_v1_state`）。读取时校验顶层必填字段（`plan_id`, `city`, `Array.isArray(days)`），若缓存损坏自动清除并回退空白欢迎态；写入全部包裹 `try / catch`，防止 Safari 无痕模式或 `QuotaExceededError` 抛未捕获异常。
18. **表单日期与天数双向合法约束**：`start_date` 变更若晚于 `end_date` 则自动顺延 `end_date`；选定起止日期自动算出 `travel_days = diffDays + 1`，反之修改 `travel_days` 自动推算 `end_date`；硬性限制单次规划天数在 **`1 ~ 14` 天**之间，防止超大天数导致后端 LLM 输出 Token 截断生成残缺 JSON。

---

## 6. 分阶段开发实施计划与验收清单（AI 接手进度看板）

> **接手规则**：按 Phase 1 → Phase 6 顺序推进。每完成一个子项将该行 `[ ]` 改为 `[x]`；每个 Phase 结束必须执行一次 `npm run typecheck && npm run build` 验证零报错。

### Phase 1：工程基建、配置契约与双模 API 层（预计耗时：15% 周期）
- [x] 已固化前后端唯一接口规范 `src/types/protocol.ts`
- [x] 初始化 Vite + React + TypeScript + Tailwind CSS + Zustand + Lucide + `@amap/amap-jsapi-loader` 工程配置（`package.json`、`tsconfig.json`、`vite.config.ts` 含 `/api` 代理、`index.html`、`.env.example`）
- [x] 实现 `src/services/http.ts`（统一超时分级、`AbortController` 透传、`ApiResponse<T>` 拆包与错误归一化、`AMAP_RATE_LIMIT` 退避重试）
- [x] 实现 `src/services/mockData.ts`（内置一套完整的 3 日国内旅行高质量真实坐标与多点贴路折线 Mock 数据，完整模拟全部 7 个接口行为，包括模拟增删站点算路、POI 关键词过滤、对话加站微调）
- [x] 实现 `src/services/api.ts`（严格按 `API_ENDPOINTS` 与 `protocol.ts` 封装全部 7 个接口，支持通过运行时开关动态路由至 Real HTTP 或 Mock）
- **Phase 1 验收标准**：`npm run typecheck` 零错误；在无后端进程时开启 Mock 模式可正常调用全部 7 个 API 函数并拿到符合 `protocol.ts` 类型的返回数据。

### Phase 2：双仓状态管理、纯函数工具与持久化（预计耗时：15% 周期）
- [x] 实现 `src/utils/geo.ts`（`isValidGcj02`、Haversine 距离估算、高德单点/导航唤端 URI 生成）、`src/utils/budget.ts`（`recalculateBudget`）、`src/utils/format.ts`
- [x] 实现 `src/stores/tripStore.ts`：
  - 管理 `tripPlan`、`activeDayIndex`（`'all' | number`）、`selectedStopId`、`hoveredStopId`、`undoStack`、`useMockMode`、`healthStatus`
  - 实现站点操作动作：`moveStop`、`removeStop`、`addStopFromPoi`、`updateStopCostOrDuration`、`changeDayTransportMode`、`undoLastChange`
  - 接入站点变更后的**防竞态自动算路调度**（自动管理每日本地 `AbortController` + `routeReqSeq` 调用 `api.calcRoute`）
  - 接入带 `try/catch` 和结构校验的 `localStorage` 自动读写
- [x] 实现 `src/stores/chatStore.ts`（管理对话历史 `messages`、发送状态、在途 `AbortController` 取消、关联 `tripStore` 提交 `/api/trip/chat`）
- **Phase 2 验收标准**：单测或脚本调用 Store 动作连续快速移动站点时，旧算路请求能被正确取消，`Budget` 四项金额与总计实时一致，损坏的 `localStorage` 字符串不会引发异常。

### Phase 3：高德地图 2.0 命令式引擎与真实路线渲染（预计耗时：25% 周期）
- [x] 实现 `src/map/amapLoader.ts`（严格先设 `window._AMapSecurityConfig` 再加载 SDK，完善单例 Promise 缓存与鉴权错误分类）
- [x] 实现 `src/map/MapController.ts`：
  - 按天分色渲染 `route_segments[].path` 真实贴路 `AMap.Polyline`（步行虚线、驾车/公交带方向箭头实线；空 `path` 自动降级灰色虚线直连）
  - 渲染带当天序号与餐饮/景点图标区分的自定义 HTML `AMap.Marker` + 当晚 `HotelInfo` 专属标记 + 同坐标微偏移防遮挡
  - 支持 `highlightStop(stopId)`、`focusDay(dayIndex | 'all')`、`isProgrammaticMove` 镜头锁与 `destroy()` 彻底释放 WebGL 资源
- [x] 实现 `src/components/MapCanvas.tsx`（`React.memo` 隔离 + StrictMode 安全挂载卸载 + 地图顶部 `[全部行程 | Day 1..N]` 悬浮切换条 + 图例 + Key 未配/报错时的无白屏排障指引卡）
- **Phase 3 验收标准**：加载 Mock 行程后，3D 地图清晰展示按天分色的真实贴路导航线与序号气泡；切换 `Day 1 / Day 2 / 全部` 镜头平滑自适应；故意清空 `VITE_AMAP_JS_KEY` 时只显示地图区配置指引卡，页面其余功能完全正常。

### Phase 4：顶栏、生成表单、行程时间轴与手动搜点编辑（预计耗时：25% 周期）
- [x] 实现 `src/components/TopStatusBar.tsx`（健康状态灯、Mock/真实后端一键切换、新建行程、撤销按钮、导出按钮）
- [x] 实现 `src/components/PlanFormModal.tsx`（城市快捷热门词、日期与 `1~14` 天数双向合法联动、交通/住宿/偏好选择、生成中分阶段提示与取消按钮）
- [x] 实现 `src/components/WeatherStrip.tsx`（天气展示 + 调 `GET /api/map/weather` 独立刷新）与 `src/components/BudgetCard.tsx`
- [x] 实现 `src/components/DayTimeline.tsx`、`src/components/PoiSearchModal.tsx`（含 IME 合成保护与 350ms 防抖搜点加站）与 `src/components/PoiDetailDrawer.tsx`（含 `poi_id` 内存缓存查详情、防盗链图片降级与一键跳高德导航）
- **Phase 4 验收标准**：完成“填表生成 → 浏览天气预算 → 悬停卡片联动地图高亮 → 点击气泡看详情 → 上下移/删站/搜点加站 → 自动重算真实马路路线与耗时”全链路无报错闭环。

### Phase 5：Agent 对话微调面板与空间上下文联动（预计耗时：10% 周期）
- [x] 实现 `src/components/ChatAssistantPanel.tsx`：
  - 支持自由输入与基于当前选中站点的快捷指令（如选中某站后一键点「换一个顺路的同类地点」「在这站后面加个地道午餐」）
  - 调用 `POST /api/trip/chat` 自动传入 `active_day_index` 与 `selected_stop_id`
  - 生成期间锁定左侧手动调序按钮并提供「停止」能力；收到 `updated: true` 后自动压栈支持一键「撤销本次 AI 修改」
- **Phase 5 验收标准**：在已有行程上通过对话修改某天行程后，时间轴、预算与地图路线同步刷新，点击「撤销」能精确恢复修改前的站点与折线。

### Phase 6：导出带走、打印样式与全量边界回归验收（预计耗时：10% 周期）
- [x] 实现 `src/utils/exportMarkdown.ts`（一键复制/下载含每日时间表、两站交通耗时、预算表、高德导航链接的完整 Markdown 路书）及干净的 `@media print` 浏览器原生导出 PDF 排版（彻底规避 WebGL Canvas 跨域污染截图崩溃问题）
- [x] 对照第 5 节 **18 项边界 Case** 逐项自检（空状态、单站点天、无效 `(0,0)` 坐标、快速连点竞态、高德 Key 缺失、无后端切 Mock、窄屏响应式布局）
- [x] 执行最终构建校验：`npm run typecheck && npm run build` 零错误、零未使用变量警告
- **Phase 6 验收标准**：生产构建产物干净通过；新开发者或评审打开仓库配置 `.env.local`（或直接开 Mock）即可在 1 分钟内跑通全部 7 个接口对应的交互功能。

---

## 7. 后续 AI 接手标准作业流（AI Handoff SOP）

如果你是接手本仓库继续开发的 AI Agent，请严格按以下顺序行动：
1. **读状态**：先读取 `src/types/protocol.ts` 与本文档第 6 节进度看板，定位第一个未勾选（`- [x]`）的 Phase；同时检查当前工作目录已有哪些源码文件，**绝不推翻已完成且通过类型检查的模块**。
2. **严守契约**：所有 API 请求入参、响应结构与路径常量必须直接 `import` 自 `src/types/protocol.ts`，禁止在业务组件内硬编码接口 URL 或用 `any` 绕过协议类型。
3. **小步闭环验证**：每写完一个 Phase 的文件，立即运行 `npm run typecheck`（`tsc --noEmit`）与 `npm run build` 修复所有类型或引用问题，随后更新本文档第 6 节对应的 `[x]` 勾选状态。
