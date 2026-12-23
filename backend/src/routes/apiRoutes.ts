import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  API_ENDPOINTS,
  type HealthData,
  type RouteCalcRequest,
  type TripChatRequest,
  type TripPlanRequest,
  USER_API_ENDPOINTS,
  type AuthLoginRequest,
  type AuthRegisterRequest,
  type TripSaveRequest,
} from '../../../shared/protocol.ts';
import {
  chatAdjustTripWithAgent,
  planTripWithAgent,
} from '../agent/tripAgent.ts';
import { getConfig, isAmapReady, isLlmReady } from '../config.ts';
import {
  calculateMultiPointRoute,
  getAmapPoiDetail,
  getAmapWeather,
  resolveDestinationContext,
  searchAmapPois,
} from '../services/amapClient.ts';
import {
  BackendError,
  createRequestAbortSignal,
  readJsonBody,
  sendApiSuccess,
} from '../utils/httpServer.ts';
import {
  authLimiter,
  chatDailyQuota,
  enforceLimit,
  enforcePlanQuotaOrAuth,
  getClientIp,
  llmConcurrency,
  mapLimiter,
  resolveIdentity,
} from '../utils/rateLimit.ts';
import {
  authLoginRequestSchema,
  authRegisterRequestSchema,
  parseBody,
  profileUpdateSchema,
  routeCalcRequestSchema,
  tripChatRequestSchema,
  tripPlanRequestSchema,
  tripSaveRequestSchema,
} from '../utils/validation.ts';
import {
  deleteTrip,
  extractBearerToken,
  getProfile,
  getTrip,
  getUserById,
  listTrips,
  loginUser,
  registerUser,
  saveTrip,
  updateProfile,
  verifyJwt,
} from '../services/userStore.ts';

const POI_DETAIL_PREFIX = '/api/map/poi/';

export async function dispatchApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const pathname = parsedUrl.pathname;
  const signal = createRequestAbortSignal(req, res);

  // [1] GET /api/health
  if (method === 'GET' && pathname === API_ENDPOINTS.HEALTH) {
    const cfg = getConfig();
    const amapReady = isAmapReady(cfg);
    const llmReady = isLlmReady(cfg);
    const data: HealthData = {
      ok: true,
      llm_ready: llmReady,
      amap_ready: amapReady,
      usage_policy: {
        llm_timeout_ms: cfg.llmTimeoutMs,
        llm_max_retries: cfg.llmMaxRetries,
        llm_daily_plan_limit: cfg.llmPlanDailyLimit,
        llm_daily_chat_limit: cfg.llmChatDailyLimit,
        llm_max_concurrency: cfg.llmMaxConcurrency,
        auth_rate_limit_per_min: cfg.authRateLimitPerMin,
        map_rate_limit_per_min: cfg.mapRateLimitPerMin,
        guest_plan_limit: cfg.guestPlanLimit,
      },
    };
    sendApiSuccess(res, data);
    return;
  }

  // [2] POST /api/trip/plan
  if (method === 'POST' && pathname === API_ENDPOINTS.TRIP_PLAN) {
    const rawBody = await readJsonBody<unknown>(req);
    const body = parseBody<TripPlanRequest>(tripPlanRequestSchema, rawBody);
    const identity = resolveIdentity(req);
    // 前置执行目的地行政定级与重名消歧（结果进 SQLite 缓存）：避免游客输重名地点弹选择胶囊时误扣唯一的 1 次免费额度
    await resolveDestinationContext(body.city.trim(), signal, body.free_text_input);

    // 先占并发名额，再扣配额：因并发满载被拒的请求不消耗用户/游客额度
    const release = llmConcurrency.acquire();
    try {
      enforcePlanQuotaOrAuth(identity);
      const plan = await planTripWithAgent(body, signal);
      sendApiSuccess(res, plan, '旅行计划生成成功');
    } finally {
      release();
    }
    return;
  }

  // [3] POST /api/trip/chat
  if (method === 'POST' && pathname === API_ENDPOINTS.TRIP_CHAT) {
    const identity = resolveIdentity(req);
    if (!identity.authenticated) {
      throw new BackendError(
        'AUTH_REQUIRED',
        'AI 对话微调与多轮修改为登录用户专属功能，请先登录或注册',
        401
      );
    }
    const rawBody = await readJsonBody<unknown>(req);
    const body = parseBody<TripChatRequest>(tripChatRequestSchema, rawBody);
    // 先占并发名额，再扣当日配额：因并发满载被拒的请求不消耗用户额度
    const release = llmConcurrency.acquire();
    try {
      enforceLimit(
        chatDailyQuota,
        `chat:${identity.key}`,
        `AI 调行程次数已达当前上限（每 24 小时 ${chatDailyQuota.limit} 次）`
      );
      const result = await chatAdjustTripWithAgent(body, signal);
      sendApiSuccess(res, result);
    } finally {
      release();
    }
    return;
  }

  // [4] POST /api/map/route
  if (method === 'POST' && pathname === API_ENDPOINTS.MAP_ROUTE) {
    enforceLimit(mapLimiter, resolveIdentity(req).key, '地图接口请求过于频繁');
    const rawBody = await readJsonBody<unknown>(req);
    const body = parseBody<RouteCalcRequest>(routeCalcRequestSchema, rawBody);
    const routeData = await calculateMultiPointRoute(body, signal);
    sendApiSuccess(res, routeData);
    return;
  }

  // [5] GET /api/map/poi
  if (method === 'GET' && pathname === API_ENDPOINTS.MAP_POI_SEARCH) {
    enforceLimit(mapLimiter, resolveIdentity(req).key, '地图接口请求过于频繁');
    const keywords = (parsedUrl.searchParams.get('keywords') || '').trim();
    const city = (parsedUrl.searchParams.get('city') || '').trim();
    const location = (parsedUrl.searchParams.get('location') || '').trim() || undefined;
    const rawLimit = Number(parsedUrl.searchParams.get('limit') || 10);

    if (!keywords || !city) {
      throw new BackendError('INVALID_PARAMS', 'keywords 与 city 参数均为必填', 400);
    }

    const items = await searchAmapPois(
      {
        keywords,
        city,
        location,
        limit: Number.isFinite(rawLimit) ? rawLimit : 10,
      },
      signal
    );
    sendApiSuccess(res, items);
    return;
  }

  // [6] GET /api/map/poi/:poi_id
  if (method === 'GET' && pathname.startsWith(POI_DETAIL_PREFIX)) {
    enforceLimit(mapLimiter, resolveIdentity(req).key, '地图接口请求过于频繁');
    const poiId = decodeURIComponent(pathname.slice(POI_DETAIL_PREFIX.length)).trim();
    if (!poiId) {
      throw new BackendError('INVALID_PARAMS', '缺少有效的 poi_id 路径参数', 400);
    }
    const detail = await getAmapPoiDetail(poiId, signal);
    sendApiSuccess(res, detail);
    return;
  }

  // [7] GET /api/map/weather
  if (method === 'GET' && pathname === API_ENDPOINTS.MAP_WEATHER) {
    const city = (parsedUrl.searchParams.get('city') || '').trim();
    if (!city) {
      throw new BackendError('INVALID_PARAMS', '缺少必填的 city 查询参数', 400);
    }
    enforceLimit(mapLimiter, resolveIdentity(req).key, '地图接口请求过于频繁');
    const weather = await getAmapWeather(city, signal);
    sendApiSuccess(res, weather);
    return;
  }

  // ============ 扩展协议：用户模块 v2 ============
  // [U1] POST /api/auth/register
  if (method === 'POST' && pathname === USER_API_ENDPOINTS.REGISTER) {
    enforceLimit(authLimiter, `auth:${getClientIp(req)}`, '注册/登录请求过于频繁');
    const rawBody = await readJsonBody<unknown>(req);
    const body = parseBody<AuthRegisterRequest>(authRegisterRequestSchema, rawBody);
    sendApiSuccess(res, registerUser(body.email, body.password), '注册成功');
    return;
  }

  // [U1] POST /api/auth/login
  if (method === 'POST' && pathname === USER_API_ENDPOINTS.LOGIN) {
    enforceLimit(authLimiter, `auth:${getClientIp(req)}`, '登录请求过于频繁');
    const rawBody = await readJsonBody<unknown>(req);
    const body = parseBody<AuthLoginRequest>(authLoginRequestSchema, rawBody);
    sendApiSuccess(res, loginUser(body.email, body.password), '登录成功');
    return;
  }

  // [U1] GET /api/auth/me
  if (method === 'GET' && pathname === USER_API_ENDPOINTS.ME) {
    const userId = verifyJwt(extractBearerToken(req));
    sendApiSuccess(res, getUserById(userId));
    return;
  }

  // [U2] GET /api/user/profile
  if (method === 'GET' && pathname === USER_API_ENDPOINTS.PROFILE) {
    const userId = verifyJwt(extractBearerToken(req));
    sendApiSuccess(res, getProfile(userId));
    return;
  }

  // [U2] PUT /api/user/profile —— readJsonBody 支持 PUT（仅解析 JSON 流，不限制 method）
  if (method === 'PUT' && pathname === USER_API_ENDPOINTS.PROFILE) {
    const userId = verifyJwt(extractBearerToken(req));
    const rawBody = await readJsonBody<unknown>(req);
    const body = parseBody<Parameters<typeof updateProfile>[1]>(profileUpdateSchema, rawBody);
    sendApiSuccess(res, updateProfile(userId, body), '档案已保存');
    return;
  }

  // [U3] GET /api/trips / POST /api/trips
  if (pathname === USER_API_ENDPOINTS.TRIPS) {
    const userId = verifyJwt(extractBearerToken(req));
    if (method === 'GET') {
      sendApiSuccess(res, listTrips(userId));
      return;
    }
    if (method === 'POST') {
      const rawBody = await readJsonBody<unknown>(req);
      const body = parseBody<TripSaveRequest>(tripSaveRequestSchema, rawBody);
      sendApiSuccess(res, saveTrip(userId, body.plan, body.title), '行程已保存');
      return;
    }
  }

  // [U3] GET /api/trips/:id / DELETE /api/trips/:id
  const TRIPS_PREFIX = `${USER_API_ENDPOINTS.TRIPS}/`;
  if (pathname.startsWith(TRIPS_PREFIX)) {
    const tripId = decodeURIComponent(pathname.slice(TRIPS_PREFIX.length)).trim();
    const userId = verifyJwt(extractBearerToken(req));
    if (method === 'GET') {
      sendApiSuccess(res, getTrip(userId, tripId));
      return;
    }
    if (method === 'DELETE') {
      deleteTrip(userId, tripId);
      sendApiSuccess(res, { deleted: tripId }, '行程已删除');
      return;
    }
  }

  throw new BackendError('INVALID_PARAMS', `未定义的 API 路径: ${method} ${pathname}`, 404);
}
