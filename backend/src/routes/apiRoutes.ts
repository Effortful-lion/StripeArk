import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  API_ENDPOINTS,
  type HealthData,
  type RouteCalcRequest,
  type TripChatRequest,
  type TripPlanRequest,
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
  searchAmapPois,
} from '../services/amapClient.ts';
import {
  BackendError,
  createRequestAbortSignal,
  readJsonBody,
  sendApiSuccess,
} from '../utils/httpServer.ts';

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
    };
    sendApiSuccess(res, data);
    return;
  }

  // [2] POST /api/trip/plan
  if (method === 'POST' && pathname === API_ENDPOINTS.TRIP_PLAN) {
    const body = await readJsonBody<TripPlanRequest>(req);
    const plan = await planTripWithAgent(body, signal);
    sendApiSuccess(res, plan, '旅行计划生成成功');
    return;
  }

  // [3] POST /api/trip/chat
  if (method === 'POST' && pathname === API_ENDPOINTS.TRIP_CHAT) {
    const body = await readJsonBody<TripChatRequest>(req);
    const result = await chatAdjustTripWithAgent(body, signal);
    sendApiSuccess(res, result);
    return;
  }

  // [4] POST /api/map/route
  if (method === 'POST' && pathname === API_ENDPOINTS.MAP_ROUTE) {
    const body = await readJsonBody<RouteCalcRequest>(req);
    const routeData = await calculateMultiPointRoute(body, signal);
    sendApiSuccess(res, routeData);
    return;
  }

  // [5] GET /api/map/poi
  if (method === 'GET' && pathname === API_ENDPOINTS.MAP_POI_SEARCH) {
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
    const weather = await getAmapWeather(city, signal);
    sendApiSuccess(res, weather);
    return;
  }

  throw new BackendError('INVALID_PARAMS', `未定义的 API 路径: ${method} ${pathname}`, 404);
}
