import type {
  FlightAirport,
  FlightQueryLink,
  FlightSearchData,
  FlightSearchQuery,
} from '../../../shared/protocol.ts';
import { getCachedJson, setCachedJson } from '../cache/sqliteCache.ts';
import { isValidCoord } from '../utils/amapNormalize.ts';
import { BackendError } from '../utils/httpServer.ts';
import { haversineMeters } from '../utils/tspOptimizer.ts';
import { resolveDestinationContext, searchAmapPois } from './amapClient.ts';

const TTL_FLIGHT_SEARCH = 10 * 60; // 10 分钟缓存

const FLIGHT_NOTICE =
  '航班时刻与票价需在以下平台实时查询，本页不提供票价与余票，也不生成航班号。';

/**
 * 解析城市对应的机场（高德 `/place/text` 关键词「机场」检索）。
 * 找不到机场或检索异常时一律返回 null，不阻断查询链接生成。
 */
export async function resolveAirport(
  city: string,
  signal?: AbortSignal
): Promise<FlightAirport | null> {
  const cleanCity = (city || '').trim();
  if (!cleanCity) return null;

  try {
    const ctx = await resolveDestinationContext(cleanCity, signal);
    const pois = await searchAmapPois(
      { keywords: '机场', city: ctx.adcode, limit: 10 },
      signal
    );
    const hit = pois.find(
      (poi) =>
        (poi.category.includes('机场') || poi.name.includes('机场')) &&
        isValidCoord(poi.location)
    );
    if (!hit) return null;
    return {
      name: hit.name,
      city: ctx.cityName || cleanCity,
      location: hit.location,
    };
  } catch {
    return null;
  }
}

function isYmdString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  return Number.isFinite(Date.parse(`${dateStr}T00:00:00Z`));
}

/** 仅 14 天内的日期才透传给外部平台链接，远期日期保留纯城市查询 */
function isDateWithinNextDays(dateStr: string, maxDays = 14): boolean {
  if (!isYmdString(dateStr)) return false;
  const targetMs = Date.parse(`${dateStr}T00:00:00Z`);
  const nowMs = Date.now() - 12 * 3600_000;
  return targetMs >= nowMs && targetMs <= nowMs + maxDays * 86400_000;
}

function buildQueryLinks(
  originCity: string,
  destCity: string,
  linkDate?: string
): FlightQueryLink[] {
  const o = encodeURIComponent(originCity);
  const d = encodeURIComponent(destCity);
  return [
    {
      provider: 'ctrip',
      label: '携程机票',
      url: `https://flights.ctrip.com/itinerary/oneway/${o}-${d}${
        linkDate ? `?date=${linkDate}` : ''
      }`,
    },
    {
      provider: 'qunar',
      label: '去哪儿机票',
      url: `https://flight.qunar.com/site/oneway_list.htm?searchDepartureAirport=${o}&searchArrivalAirport=${d}${
        linkDate ? `&searchDepartureTime=${linkDate}` : ''
      }`,
    },
    {
      provider: 'google',
      label: 'Google Flights',
      url: `https://www.google.com/travel/flights?q=${encodeURIComponent(
        `Flights from ${originCity} to ${destCity}${
          linkDate ? ` on ${linkDate}` : ''
        }`
      )}`,
    },
  ];
}

/**
 * [F1] GET /api/map/flights —— 城市→机场解析 + 携程/去哪儿/Google Flights 精确查询链接。
 * 不返回航班号、时刻与票价，避免任何形式的航班信息编造。
 */
export async function searchIntercityFlights(
  query: FlightSearchQuery,
  signal?: AbortSignal
): Promise<FlightSearchData> {
  const rawOrigin = (query.origin || '').trim();
  const rawDest = (query.destination || '').trim();
  if (!rawOrigin || !rawDest) {
    throw new BackendError('INVALID_PARAMS', '出发城市与目的地均不能为空', 400);
  }

  const [originCtx, destCtx] = await Promise.all([
    resolveDestinationContext(rawOrigin, signal),
    resolveDestinationContext(rawDest, signal),
  ]);

  const [originAirport, destAirport] = await Promise.all([
    resolveAirport(originCtx.cityName || rawOrigin, signal),
    resolveAirport(destCtx.cityName || rawDest, signal),
  ]);

  const originAnchor = originAirport?.location ?? originCtx.center;
  const destAnchor = destAirport?.location ?? destCtx.center;
  const straightMeters =
    originAnchor && destAnchor ? haversineMeters(originAnchor, destAnchor) : 0;

  const sameCityPrefix =
    originCtx.adcode.slice(0, 4) === destCtx.adcode.slice(0, 4);
  if (sameCityPrefix && straightMeters < 35_000) {
    throw new BackendError(
      'INVALID_PARAMS',
      `出发地「${originCtx.cityName}」与目的地属于同一城市，同城出行无需查询航班`,
      400
    );
  }

  const todayYmd = new Date().toISOString().slice(0, 10);
  const safeDate = isYmdString((query.date || '').trim())
    ? (query.date || '').trim()
    : todayYmd;

  const cacheKey = `flights:v1:${originCtx.adcode}->${destCtx.adcode}:${safeDate}`;
  const cached = getCachedJson<FlightSearchData>(cacheKey);
  if (cached) return cached;

  const originCity = originCtx.cityName || rawOrigin;
  const destCity = destCtx.cityName || rawDest;
  const linkDate = isDateWithinNextDays(safeDate, 14) ? safeDate : undefined;

  const result: FlightSearchData = {
    origin_city: originCity,
    destination_city: destCity,
    date: safeDate,
    ...(originAirport ? { origin_airport: originAirport } : {}),
    ...(destAirport ? { destination_airport: destAirport } : {}),
    ...(originAirport && destAirport
      ? { distance_km: Math.round(straightMeters / 1000) }
      : {}),
    query_links: buildQueryLinks(originCity, destCity, linkDate),
    notice: FLIGHT_NOTICE,
  };

  setCachedJson(cacheKey, result, TTL_FLIGHT_SEARCH);
  return result;
}
