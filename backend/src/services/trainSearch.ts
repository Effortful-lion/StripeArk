import type {
  Location,
  TrainOption,
  TrainSearchData,
  TrainSearchQuery,
  TrainSeatSpace,
  TrainViaStop,
} from '../../../shared/protocol.ts';
import { getCachedJson, setCachedJson } from '../cache/sqliteCache.ts';
import {
  cleanArr,
  cleanObj,
  cleanOptionalNum,
  cleanStr,
  isValidCoord,
  parseLngLatPair,
} from '../utils/amapNormalize.ts';
import { BackendError } from '../utils/httpServer.ts';
import { haversineMeters } from '../utils/tspOptimizer.ts';
import {
  callAmapRest,
  resolveDestinationContext,
  searchAmapPois,
} from './amapClient.ts';

const TTL_TRAIN_SEARCH = 6 * 3600; // 6 小时缓存

/** 高德官方跨城铁路仓位级别对照表（/v3/direction/transit/integrated） */
const RAILWAY_SPACE_LABELS: Record<string, string> = {
  '0': '参考票价',
  '9': '特等座',
  '10': '硬座',
  '11': '软座',
  '12': '一等座',
  '13': '二等座',
  '14': '硬卧上铺',
  '15': '硬卧中铺',
  '16': '硬卧下铺',
  '17': '软卧上铺',
  '18': '软卧下铺',
  '19': '高级软卧上',
  '20': '高级软卧下',
  '21': '商务座',
};

function normalizeObjectOrArray(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => cleanObj(item))
      .filter((x): x is Record<string, unknown> => Boolean(x));
  }
  const single = cleanObj(raw);
  return single ? [single] : [];
}

/**
 * 解析高德火车发到站时刻（如 "0805" -> 08:05，"08:05" -> 08:05，"2635" -> 次日 02:35, dayOffset=1）
 */
export function parseAmapRailClock(rawTime: unknown): {
  hhmm: string;
  dayOffset: number;
} {
  const s = cleanStr(rawTime);
  if (!s) return { hhmm: '--:--', dayOffset: 0 };

  let hours = 0;
  let mins = 0;
  const colonMatch = /^(\d{1,3}):(\d{2})$/.exec(s);
  if (colonMatch) {
    hours = Number(colonMatch[1]);
    mins = Number(colonMatch[2]);
  } else {
    const digits = s.replace(/\D/g, '');
    if (digits.length < 3 || digits.length > 4) {
      return { hhmm: '--:--', dayOffset: 0 };
    }
    const padded = digits.padStart(4, '0');
    hours = Number(padded.slice(0, 2));
    mins = Number(padded.slice(2, 4));
  }

  if (!Number.isFinite(hours) || !Number.isFinite(mins) || mins >= 60) {
    return { hhmm: '--:--', dayOffset: 0 };
  }

  const dayOffset = Math.floor(hours / 24);
  const normHour = hours % 24;
  return {
    hhmm: `${String(normHour).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
    dayOffset,
  };
}

export function classifyTrainType(rawType: unknown, tripCode: string): string {
  const t = cleanStr(rawType);
  const codeUpper = tripCode.trim().toUpperCase();
  if (t === '2011' || t.includes('高铁') || t.includes('高速') || codeUpper.startsWith('G')) {
    return '高铁';
  }
  if (t === '2012' || t.includes('动车') || codeUpper.startsWith('D')) {
    return '动车';
  }
  if (t === '2013' || t.includes('城际') || codeUpper.startsWith('C')) {
    return '城际';
  }
  if (t === '2014' || t.includes('直达') || codeUpper.startsWith('Z')) {
    return '直达特快';
  }
  if (t === '2015' || t.includes('特快') || codeUpper.startsWith('T')) {
    return '特快';
  }
  if (t === '2016' || t.includes('快车') || codeUpper.startsWith('K')) {
    return '快速';
  }
  return '普速';
}

function formatStationName(raw: string): string {
  const s = raw.trim();
  if (!s) return '火车站';
  return s.endsWith('站') ? s : `${s}站`;
}

function extractShortTripCode(rawTrip: string, rawName: string): string {
  const direct = rawTrip.trim();
  if (direct) return direct.toUpperCase();
  const m = /\b([GDCZTKLY]\d{1,5})\b/i.exec(rawName);
  return m ? m[1].toUpperCase() : rawName.split('(')[0].trim();
}

function parseSeatSpaces(
  rawSpaces: unknown,
  fallbackTransitCost?: number
): TrainSeatSpace[] {
  const items = normalizeObjectOrArray(rawSpaces);
  const byLabel = new Map<string, TrainSeatSpace>();

  for (const item of items) {
    const code = cleanStr(item.code) || '0';
    // 过滤非铁路仓位（22~25 为汽车，30~43 为飞机/客轮）
    const codeNum = Number(code);
    if (Number.isFinite(codeNum) && codeNum >= 22) continue;

    const cost = cleanOptionalNum(item.cost);
    if (cost === undefined || cost <= 0) continue;

    const label = RAILWAY_SPACE_LABELS[code] ?? `席别(${code})`;
    const rounded = Math.round(cost * 10) / 10;
    const prev = byLabel.get(label);
    if (!prev || rounded < prev.cost) {
      byLabel.set(label, { code, label, cost: rounded });
    }
  }

  if (byLabel.size === 0 && fallbackTransitCost && fallbackTransitCost > 0) {
    byLabel.set('参考票价', {
      code: '0',
      label: '参考票价',
      cost: Math.round(fallbackTransitCost * 10) / 10,
    });
  }

  return Array.from(byLabel.values()).sort((a, b) => a.cost - b.cost);
}

function extractPostArrivalTransitTip(
  segments: Record<string, unknown>[],
  railSegIdx: number,
  arrivalStation: string
): string | undefined {
  const postSegs = segments.slice(railSegIdx + 1);
  const hopLabels: string[] = [];

  for (const seg of postSegs) {
    const bus = cleanObj(seg.bus);
    const firstLine = cleanObj(cleanArr(bus?.buslines)[0]);
    if (firstLine) {
      const lineName =
        cleanStr(firstLine.name).split('(')[0].trim() || '市内公共交通';
      const arrStop = cleanStr(cleanObj(firstLine.arrival_stop)?.name);
      hopLabels.push(arrStop ? `${lineName}（至${arrStop}）` : lineName);
    }
  }

  if (hopLabels.length === 0) return undefined;
  return `出${arrivalStation}换乘 ${hopLabels.slice(0, 2).join(' → ')}`;
}

/**
 * 从高德 `/v3/direction/transit/integrated` 返回的 `transits` 数组中提取去重后的火车/高铁方案列表
 */
export function extractTrainOptionsFromAmapTransits(
  rawTransits: unknown
): TrainOption[] {
  const transits = cleanArr(rawTransits)
    .map((t) => cleanObj(t))
    .filter((t): t is Record<string, unknown> => Boolean(t));

  const byKey = new Map<string, TrainOption>();

  for (const transit of transits) {
    const totalTransitCost = cleanOptionalNum(transit.cost);
    const segments = cleanArr(transit.segments)
      .map((s) => cleanObj(s))
      .filter((s): s is Record<string, unknown> => Boolean(s));

    segments.forEach((seg, segIdx) => {
      const rail = cleanObj(seg.railway);
      if (!rail) return;

      const rawName = cleanStr(rail.name);
      const trip = extractShortTripCode(cleanStr(rail.trip), rawName);
      if (!trip) return;

      const depObj = cleanObj(rail.departure_stop);
      const arrObj = cleanObj(rail.arrival_stop);
      const depStation = formatStationName(cleanStr(depObj?.name));
      const arrStation = formatStationName(cleanStr(arrObj?.name));

      const depClock = parseAmapRailClock(depObj?.time);
      const arrClock = parseAmapRailClock(arrObj?.time);
      const durationSec = Math.max(
        60,
        Math.round(cleanOptionalNum(rail.time) ?? 0)
      );
      const distanceMeters = Math.max(
        0,
        Math.round(cleanOptionalNum(rail.distance) ?? 0)
      );

      // 若到达时刻未显式大于 24:00，但发车时刻 + 耗时跨过午夜，自动推算跨天天数
      let dayOffset = Math.max(0, arrClock.dayOffset - depClock.dayOffset);
      if (
        dayOffset === 0 &&
        depClock.hhmm !== '--:--' &&
        arrClock.hhmm !== '--:--'
      ) {
        const [dh, dm] = depClock.hhmm.split(':').map(Number);
        const depSec = dh * 3600 + dm * 60;
        dayOffset = Math.floor((depSec + durationSec) / 86400);
      }

      const spaces = parseSeatSpaces(rail.spaces, totalTransitCost);
      const lowestCost =
        spaces.length > 0
          ? spaces[0].cost
          : Math.max(0, Math.round(totalTransitCost ?? 0));

      const viaStops: TrainViaStop[] = normalizeObjectOrArray(rail.via_stop)
        .map((vs) => {
          const name = cleanStr(vs.name);
          if (!name) return null;
          const clock = parseAmapRailClock(vs.time);
          const waitNum = cleanOptionalNum(vs.wait);
          const item: TrainViaStop = {
            name: formatStationName(name),
            ...(clock.hhmm !== '--:--' ? { arrival_time: clock.hhmm } : {}),
            ...(waitNum !== undefined && waitNum > 0
              ? { wait_minutes: Math.round(waitNum) }
              : {}),
          };
          return item;
        })
        .filter((x): x is TrainViaStop => x !== null);

      const alterTrains = Array.from(
        new Set(
          normalizeObjectOrArray(rail.alters)
            .map((a) => extractShortTripCode('', cleanStr(a.name)))
            .filter((code) => Boolean(code && code !== trip))
        )
      ).slice(0, 6);

      const arrivalTip = extractPostArrivalTransitTip(
        segments,
        segIdx,
        arrStation
      );

      const dedupKey = `${trip}::${depStation}::${arrStation}`;
      const existing = byKey.get(dedupKey);
      if (existing) {
        // 合并更丰富的席别、备选车次或落地接驳提示
        if (spaces.length > existing.spaces.length) {
          existing.spaces = spaces;
          existing.lowest_cost = lowestCost;
        }
        if (viaStops.length > existing.via_stops.length) {
          existing.via_stops = viaStops;
        }
        if (!existing.arrival_transit_tip && arrivalTip) {
          existing.arrival_transit_tip = arrivalTip;
        }
        existing.alter_trains = Array.from(
          new Set([...existing.alter_trains, ...alterTrains])
        ).slice(0, 6);
        return;
      }

      byKey.set(dedupKey, {
        trip,
        line_name: rawName || `${trip}(${depStation}--${arrStation})`,
        train_type: classifyTrainType(rail.type, trip),
        departure_station: depStation,
        departure_location: parseLngLatPair(depObj?.location) ?? undefined,
        departure_time: depClock.hhmm,
        is_start_station: cleanStr(depObj?.start) === '1',
        arrival_station: arrStation,
        arrival_location: parseLngLatPair(arrObj?.location) ?? undefined,
        arrival_time: arrClock.hhmm,
        day_offset: dayOffset,
        is_end_station: cleanStr(arrObj?.end) === '1',
        duration: durationSec,
        distance: distanceMeters,
        spaces,
        lowest_cost: lowestCost,
        via_stops: viaStops,
        alter_trains: alterTrains,
        arrival_transit_tip: arrivalTip,
      });
    });
  }

  return Array.from(byKey.values()).sort((a, b) =>
    a.departure_time.localeCompare(b.departure_time)
  );
}

async function resolveCityAnchorCoord(
  adcode: string,
  cityName: string,
  center: Location | undefined,
  signal?: AbortSignal
): Promise<Location> {
  if (center && isValidCoord(center)) return center;
  const stationHits = await searchAmapPois(
    { keywords: `${cityName}火车站`, city: adcode, limit: 1 },
    signal
  ).catch(() => []);
  if (stationHits[0] && isValidCoord(stationHits[0].location)) {
    return stationHits[0].location;
  }
  throw new BackendError(
    'INVALID_PARAMS',
    `无法定位「${cityName}」的中心或车站坐标，请输入具体的国内城市名称`,
    400
  );
}

function isDateWithinNextDays(dateStr: string, maxDays = 14): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const targetMs = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(targetMs)) return false;
  const nowMs = Date.now() - 12 * 3600_000;
  return targetMs >= nowMs && targetMs <= nowMs + maxDays * 86400_000;
}

/**
 * [T1] GET /api/map/trains —— 基于高德 Web 服务跨城综合公交接口多时段并发检索真实高铁/火车车次、分席别票价与落地市内接驳
 */
export async function searchIntercityTrains(
  query: TrainSearchQuery,
  signal?: AbortSignal
): Promise<TrainSearchData> {
  const rawOrigin = (query.origin || '').trim();
  const rawDest = (query.destination || '').trim();
  if (!rawOrigin || !rawDest) {
    throw new BackendError('INVALID_PARAMS', '出发城市与目的地均不能为空', 400);
  }

  const [originCtx, destCtx] = await Promise.all([
    resolveDestinationContext(rawOrigin, signal),
    resolveDestinationContext(rawDest, signal),
  ]);

  const [originCoord, defaultDestCoord] = await Promise.all([
    resolveCityAnchorCoord(
      originCtx.adcode,
      originCtx.cityName || rawOrigin,
      originCtx.center,
      signal
    ),
    resolveCityAnchorCoord(
      destCtx.adcode,
      destCtx.cityName || rawDest,
      destCtx.center,
      signal
    ),
  ]);

  const customDestAnchor = query.dest_anchor
    ? parseLngLatPair(query.dest_anchor)
    : null;
  const destCoord =
    customDestAnchor && isValidCoord(customDestAnchor)
      ? customDestAnchor
      : defaultDestCoord;

  const sameCityPrefix =
    originCtx.adcode.slice(0, 4) === destCtx.adcode.slice(0, 4);
  if (sameCityPrefix && haversineMeters(originCoord, destCoord) < 35_000) {
    throw new BackendError(
      'INVALID_PARAMS',
      `出发地「${originCtx.cityName}」与目的地位于同一城市内，无需查询跨城火车，可直接在日程卡切换地铁/公交`,
      400
    );
  }

  const todayYmd = new Date().toISOString().slice(0, 10);
  const safeDate =
    query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date.trim())
      ? query.date.trim()
      : todayYmd;

  const originCityKey = originCtx.cityName || originCtx.adcode;
  const destCityKey = destCtx.cityName || destCtx.adcode;
  const anchorCacheTag = `${destCoord.lng.toFixed(3)},${destCoord.lat.toFixed(3)}`;
  const cacheKey = `trains:v1:${originCtx.adcode}->${destCtx.adcode}:${anchorCacheTag}:${safeDate}`;

  const cached = getCachedJson<TrainSearchData>(cacheKey);
  if (cached) return cached;

  const originStr = `${originCoord.lng.toFixed(6)},${originCoord.lat.toFixed(6)}`;
  const destStr = `${destCoord.lng.toFixed(6)},${destCoord.lat.toFixed(6)}`;
  const useExplicitDate = isDateWithinNextDays(safeDate, 14);

  // 多时段 + 快慢双策略并发采样，一次聚合全天早/午/晚高铁动车与普速卧铺车次
  const querySlots: Array<{ strategy: number; time: string }> = [
    { strategy: 0, time: '07:30' },
    { strategy: 0, time: '12:30' },
    { strategy: 0, time: '17:30' },
    { strategy: 1, time: '09:30' },
  ];

  const fetchBatch = async (withDate: boolean) => {
    const responses = await Promise.all(
      querySlots.map((slot) =>
        callAmapRest<{ route?: unknown }>(
          '/direction/transit/integrated',
          {
            origin: originStr,
            destination: destStr,
            city: originCityKey,
            cityd: destCityKey,
            strategy: slot.strategy,
            extensions: 'all',
            ...(withDate ? { date: safeDate } : {}),
            time: slot.time,
          },
          signal
        ).catch(() => ({ route: null }))
      )
    );
    const mergedTransits: unknown[] = [];
    for (const r of responses) {
      const routeObj = cleanObj(r.route);
      if (routeObj) {
        mergedTransits.push(...cleanArr(routeObj.transits));
      }
    }
    return extractTrainOptionsFromAmapTransits(mergedTransits);
  };

  let trains = await fetchBatch(useExplicitDate);
  // 若远期日期高德时刻表尚未排入临时图导致为空，自动不带 date 回退拉取日常固定图车次与票价
  if (trains.length === 0 && useExplicitDate) {
    trains = await fetchBatch(false);
  }

  const result: TrainSearchData = {
    origin_city: originCtx.cityName || rawOrigin,
    destination_city: destCtx.cityName || rawDest,
    date: safeDate,
    trains,
  };

  if (trains.length > 0) {
    setCachedJson(cacheKey, result, TTL_TRAIN_SEARCH);
  }
  return result;
}
