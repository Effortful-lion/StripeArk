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

// 边界 #11：POI 详情会话级内存缓存，重复点击同一气泡 0 重复请求
const poiDetailCache = new Map<string, POIDetail>();

/** [1] GET /api/health */
export async function checkHealth(signal?: AbortSignal): Promise<HealthData> {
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
  const cacheKey = poiId;
  const cached = poiDetailCache.get(cacheKey);
  if (cached) return cached;

  const detail = await requestApi<POIDetail>(API_ENDPOINTS.MAP_POI_DETAIL(poiId), {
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
  return requestApi<WeatherInfo[]>(API_ENDPOINTS.MAP_WEATHER, {
    method: 'GET',
    query: { city },
    signal,
    timeoutMs: 35_000,
    retryOnRateLimit: true,
  });
}
