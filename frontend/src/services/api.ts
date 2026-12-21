import {
  API_ENDPOINTS,
  type HealthData,
  type POIDetail,
  type POIItem,
  type POISearchQuery,
  type RouteCalcData,
  type RouteCalcRequest,
  type TripChatData,
  type TripChatRequest,
  type TripPlan,
  type TripPlanRequest,
  type WeatherInfo,
} from '@/types/protocol';
import { requestApi } from './http';
import {
  mockCalculateRoute,
  mockChatTripPlan,
  mockCheckHealth,
  mockCreateTripPlan,
  mockGetPoiDetail,
  mockGetWeather,
  mockSearchPois,
} from './mockData';

const LEGACY_MOCK_LOCAL_KEY = 'trip_planner_use_mock_v1';
const MOCK_SESSION_KEY = 'trip_planner_use_mock_session';

function readInitialMockFlag(): boolean {
  const envDefault = import.meta.env.VITE_USE_MOCK === 'true';
  try {
    // 清除旧版遗留的永久 localStorage 标记，防止 .env.local 配好 false 后仍被旧缓存锁在 Mock 模式
    window.localStorage.removeItem(LEGACY_MOCK_LOCAL_KEY);
    const sessionOverride = window.sessionStorage.getItem(MOCK_SESSION_KEY);
    if (sessionOverride === 'true') return true;
    if (sessionOverride === 'false') return false;
  } catch {
    // 忽略 Safari 无痕模式存储异常
  }
  return envDefault;
}

let useMockRuntime = readInitialMockFlag();

// 边界 #11：POI 详情会话级内存缓存，重复点击同一气泡 0 重复请求
const poiDetailCache = new Map<string, POIDetail>();

export function isMockEnabled(): boolean {
  return useMockRuntime;
}

export function setMockEnabled(enabled: boolean): void {
  useMockRuntime = enabled;
  try {
    window.sessionStorage.setItem(MOCK_SESSION_KEY, String(enabled));
  } catch {
    // ignore storage quota errors
  }
}

const delay = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** [1] GET /api/health */
export async function checkHealth(signal?: AbortSignal): Promise<HealthData> {
  if (useMockRuntime) {
    return mockCheckHealth();
  }
  return requestApi<HealthData>(API_ENDPOINTS.HEALTH, {
    method: 'GET',
    signal,
    timeoutMs: 8_000,
  });
}

/** [2] POST /api/trip/plan（长耗时 120s 超时） */
export async function createTripPlan(
  payload: TripPlanRequest,
  signal?: AbortSignal
): Promise<TripPlan> {
  if (useMockRuntime) {
    await delay(650);
    return mockCreateTripPlan(payload);
  }
  return requestApi<TripPlan>(API_ENDPOINTS.TRIP_PLAN, {
    method: 'POST',
    body: payload,
    signal,
    timeoutMs: 120_000,
  });
}

/** [3] POST /api/trip/chat（长耗时 120s 超时） */
export async function chatTripPlan(
  payload: TripChatRequest,
  signal?: AbortSignal
): Promise<TripChatData> {
  if (useMockRuntime) {
    await delay(500);
    return mockChatTripPlan(payload);
  }
  return requestApi<TripChatData>(API_ENDPOINTS.TRIP_CHAT, {
    method: 'POST',
    body: payload,
    signal,
    timeoutMs: 120_000,
  });
}

/** [4] POST /api/map/route（开启 3 QPS 限流退避重试） */
export async function calculateRoute(
  payload: RouteCalcRequest,
  signal?: AbortSignal
): Promise<RouteCalcData> {
  if (useMockRuntime) {
    await delay(180);
    return mockCalculateRoute(payload);
  }
  return requestApi<RouteCalcData>(API_ENDPOINTS.MAP_ROUTE, {
    method: 'POST',
    body: payload,
    signal,
    timeoutMs: 45_000,
    retryOnRateLimit: true,
  });
}

/** [5] GET /api/map/poi（开启 3 QPS 限流退避重试） */
export async function searchPois(
  query: POISearchQuery,
  signal?: AbortSignal
): Promise<POIItem[]> {
  if (useMockRuntime) {
    await delay(150);
    return mockSearchPois(query);
  }
  return requestApi<POIItem[]>(API_ENDPOINTS.MAP_POI_SEARCH, {
    method: 'GET',
    query: {
      keywords: query.keywords,
      city: query.city,
      location: query.location,
      limit: query.limit ?? 10,
    },
    signal,
    timeoutMs: 35_000,
    retryOnRateLimit: true,
  });
}

/** [6] GET /api/map/poi/:poi_id（带会话内存缓存） */
export async function getPoiDetail(
  poiId: string,
  signal?: AbortSignal
): Promise<POIDetail> {
  const cacheKey = `${useMockRuntime ? 'mock' : 'real'}:${poiId}`;
  const cached = poiDetailCache.get(cacheKey);
  if (cached) return cached;

  const detail = useMockRuntime
    ? await mockGetPoiDetail(poiId)
    : await requestApi<POIDetail>(API_ENDPOINTS.MAP_POI_DETAIL(poiId), {
        method: 'GET',
        signal,
        timeoutMs: 35_000,
        retryOnRateLimit: true,
      });

  poiDetailCache.set(cacheKey, detail);
  return detail;
}

/** [7] GET /api/map/weather */
export async function getCityWeather(
  city: string,
  signal?: AbortSignal
): Promise<WeatherInfo[]> {
  if (useMockRuntime) {
    await delay(150);
    return mockGetWeather(city);
  }
  return requestApi<WeatherInfo[]>(API_ENDPOINTS.MAP_WEATHER, {
    method: 'GET',
    query: { city },
    signal,
    timeoutMs: 35_000,
    retryOnRateLimit: true,
  });
}
