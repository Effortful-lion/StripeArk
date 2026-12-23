import type {
  DayPlan,
  HotelInfo,
  Location,
  MealType,
  POIItem,
  StopItem,
  StopKind,
  TransportMode,
  TripChatData,
  TripChatRequest,
  TripPace,
  TripPlan,
  TripPlanRequest,
  WeatherInfo,
} from '../../../shared/protocol.ts';
import {
  calculateMultiPointRoute,
  getAmapWeather,
  resolveDestinationContext,
  searchAmapPois,
} from '../services/amapClient.ts';
import {
  callChatCompletion,
  extractJsonObject,
  type LlmChatMessage,
  type LlmToolSpec,
} from '../services/llmClient.ts';
import { isValidCoord } from '../utils/amapNormalize.ts';
import { BackendError } from '../utils/httpServer.ts';
import {
  isIndoorPoi,
  recomputeDayTimelineAndWarnings,
  trySwapStopsForTimeWindows,
} from '../utils/timeWindow.ts';
import {
  computeAuthoritativeBudget,
  haversineMeters,
  optimizeDayStopsIfDetour,
} from '../utils/tspOptimizer.ts';

interface DraftStopInput {
  ref_id?: string;
  name?: string;
  kind?: StopKind;
  meal_type?: MealType;
  start_time?: string;
  visit_duration?: number;
  cost?: number;
  description?: string;
}

interface DraftDayInput {
  day_index?: number;
  description?: string;
  transportation?: TransportMode;
  hotel_ref_id?: string;
  hotel_name?: string;
  hotel_price_per_night?: number;
  stops?: DraftStopInput[];
}

interface DraftPlanSubmission {
  reply?: string;
  overall_suggestions?: string;
  days?: DraftDayInput[];
}

/**
 * 边界 #8：短 ID 候选地点注册表，物理阻断大模型直接生成或篡改经纬度
 */
class CandidateRegistry {
  private seq = 0;
  private readonly byRef = new Map<string, POIItem>();
  private readonly poiIdToRef = new Map<string, string>();

  register(poi: POIItem, fixedRef?: string): string {
    if (poi.poi_id && this.poiIdToRef.has(poi.poi_id)) {
      return this.poiIdToRef.get(poi.poi_id)!;
    }
    const ref = fixedRef ?? `ref_${++this.seq}`;
    this.byRef.set(ref, poi);
    if (poi.poi_id) {
      this.poiIdToRef.set(poi.poi_id, ref);
    }
    return ref;
  }

  getByRef(refId?: string): POIItem | undefined {
    if (!refId) return undefined;
    return this.byRef.get(refId.trim());
  }

  findByName(name?: string): POIItem | undefined {
    if (!name) return undefined;
    const clean = name.trim().toLowerCase();
    if (!clean) return undefined;

    const stripSuffix = (s: string) =>
      s
        .replace(/(\(.*?\)|（.*?）)$/g, '')
        .replace(/(历史文化街区|风景名胜区|国家森林公园|遗址公园|风景区|旅游区|景区|步行街|博物院|博物馆)$/g, '')
        .trim();

    const entries = Array.from(this.byRef.values());

    // 第 1 优先级：完整名称精确全等
    for (const item of entries) {
      if (item.name.trim().toLowerCase() === clean) return item;
    }

    // 第 2 优先级：剥离常见景区/场馆通用后缀后精确全等（防止 "南京" 误命中 "南京路步行街"）
    const cleanCore = stripSuffix(clean);
    if (cleanCore.length >= 2) {
      for (const item of entries) {
        if (stripSuffix(item.name.trim().toLowerCase()) === cleanCore) {
          return item;
        }
      }
    }

    // 第 3 优先级：仅当较短词 >= 4 个字时才允许包含匹配，封死 2~3 字城市/区名误命中同名道路或餐馆
    for (const item of entries) {
      const n = item.name.trim().toLowerCase();
      const minLen = Math.min(n.length, clean.length);
      if (minLen >= 4 && (n.includes(clean) || clean.includes(n))) {
        return item;
      }
    }
    return undefined;
  }

  allEntries(): Array<{ ref: string; poi: POIItem }> {
    return Array.from(this.byRef.entries()).map(([ref, poi]) => ({ ref, poi }));
  }

  formatCatalogLines(refs?: string[]): string {
    const list = refs
      ? refs
          .map((r) => ({ ref: r, poi: this.byRef.get(r) }))
          .filter((x): x is { ref: string; poi: POIItem } => Boolean(x.poi))
      : this.allEntries();

    if (list.length === 0) return '（暂无匹配地点）';

    return list
      .map(({ ref, poi }) => {
        const ratingStr = poi.rating ? `评分:${poi.rating}` : '';
        const costStr = poi.cost !== undefined ? `参考价:¥${poi.cost}` : '';
        const openStr = poi.open_time ? `开放:${poi.open_time.slice(0, 26)}` : '';
        const envStr = isIndoorPoi(poi.name, poi.category) ? '空间:室内' : '';
        const areaHint = `方位:(${poi.location.lng.toFixed(3)},${poi.location.lat.toFixed(3)})`;
        return `${ref} | ${poi.name} | 类别:${poi.category} | 地址:${poi.address} | ${[
          ratingStr,
          costStr,
          openStr,
          envStr,
          areaHint,
        ]
          .filter(Boolean)
          .join(' | ')}`;
      })
      .join('\n');
  }
}

function formatLocalYmd(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 纯无时区偏移的 YYYY-MM-DD 规范化与日期加减（彻底避免 UTC+8 下 toISOString() 把日期往回减 1 天）
 */
function normalizeDateStr(input?: string): string {
  if (input && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const [y, m, d] = input.trim().split('-').map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d));
    if (!Number.isNaN(utc.getTime())) {
      return utc.toISOString().slice(0, 10);
    }
  }
  return formatLocalYmd(new Date());
}

function addDays(baseDateStr: string, offsetDays: number): string {
  const parts = baseDateStr.split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offsetDays));
    if (!Number.isNaN(utc.getTime())) {
      return utc.toISOString().slice(0, 10);
    }
  }
  const fallback = new Date();
  fallback.setDate(fallback.getDate() + offsetDays);
  return formatLocalYmd(fallback);
}

function sanitizeMode(raw?: string, fallback: TransportMode = 'driving'): TransportMode {
  if (
    raw === 'walking' ||
    raw === 'subway' ||
    raw === 'bus' ||
    raw === 'transit' ||
    raw === 'driving'
  ) {
    return raw;
  }
  return fallback;
}

function sanitizePace(raw?: string, fallback: TripPace = 'balanced'): TripPace {
  if (raw === 'relaxed' || raw === 'balanced' || raw === 'intensive') {
    return raw;
  }
  return fallback;
}

function describePacePromptRule(pace: TripPace): string {
  if (pace === 'relaxed') {
    return '松弛漫游档（relaxed）：每日 09:30 左右从容出发，严格控制在 2 个核心高分景点 + 1~2 顿地道正餐，单站留足沉浸体验时间，少赶路不折腾';
  }
  if (pace === 'intensive') {
    return '特种兵高密打卡档（intensive）：每日 08:00 早起出发，安排 4~5 个顺路精华景点 + 1~2 顿特色美食/小吃穿插，高效串联同片区地标';
  }
  return '舒适均衡档（balanced）：每日 09:00 出发，安排 3 个经典景点 + 1~2 顿地道餐饮穿插，劳逸结合';
}

function detectDayWeatherAlert(w?: WeatherInfo): string | undefined {
  if (!w) return undefined;
  if (/(雨|雪|雷|雹|暴|台风|沙尘)/.test(w.day_weather)) {
    return `预报白天${w.day_weather}（${w.night_temp}~${w.day_temp}°C），已为你配好同片区室内 Plan B 备选`;
  }
  if (w.day_temp >= 35) {
    return `高温 ${w.day_temp}°C 预警，午后可一键切换同片区室内避暑 Plan B`;
  }
  if (w.day_temp <= -5) {
    return `低温 ${w.night_temp}~${w.day_temp}°C，可一键切换同片区室内保暖场馆 Plan B`;
  }
  return undefined;
}

function sanitizeMealType(raw?: string): MealType | undefined {
  if (raw === 'breakfast' || raw === 'lunch' || raw === 'dinner' || raw === 'snack') {
    return raw;
  }
  return undefined;
}

const SEARCH_PLACES_TOOL: LlmToolSpec = {
  type: 'function',
  function: {
    name: 'search_more_places',
    description:
      '仅在初始候选池缺失用户点名的地点或远郊景区缺少同区县餐饮时调用：在高德地图补充检索关键词或已有候选点周边的真实地点，返回短 ID (ref_*)。最多允许调用 1~2 轮。',
    parameters: {
      type: 'object',
      properties: {
        keywords: {
          type: 'string',
          description: '检索关键词，如 "姜母鸭"、"室内博物馆"、"西湖边茶馆"',
        },
        around_ref_id: {
          type: 'string',
          description: '可选：传入已有候选短 ID（如 ref_2），优先搜该地点 5km 周边顺路点位',
        },
      },
      required: ['keywords'],
    },
  },
};

const SUBMIT_TRIP_PLAN_TOOL: LlmToolSpec = {
  type: 'function',
  function: {
    name: 'submit_trip_plan',
      description:
        '提交最终编排或修改后的完整多日旅行计划。所有站点与酒店必须引用已注册的短 ID (ref_* 或 keep_*)，严禁编造坐标。',
      parameters: {
        type: 'object',
        properties: {
          reply: {
            type: 'string',
            description: '给用户的简明中文说明（对话微调模式必填）',
          },
          overall_suggestions: {
            type: 'string',
            description: '针对目的地天气、穿衣、错峰与交通的实用总体建议',
          },
          days: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                day_index: { type: 'integer', description: '第几天，从 1 开始 (1..N)' },
                description: { type: 'string', description: '当日行程主题一句话概述' },
                transportation: {
                  type: 'string',
                  enum: ['driving', 'subway', 'bus', 'walking', 'transit'],
                },
                hotel_ref_id: { type: 'string', description: '当晚酒店的候选短 ID' },
                hotel_price_per_night: { type: 'number', description: '预估每晚房价(元)' },
                stops: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      ref_id: { type: 'string', description: '候选地点短 ID (必填)' },
                      name: { type: 'string', description: '地点名称（辅助核对）' },
                      kind: { type: 'string', enum: ['attraction', 'meal'] },
                      meal_type: {
                        type: 'string',
                        enum: ['breakfast', 'lunch', 'dinner', 'snack'],
                      },
                      start_time: { type: 'string', description: '建议到达时间 "HH:mm"' },
                      visit_duration: { type: 'integer', description: '停留时长(分钟)' },
                      cost: { type: 'number', description: '单人门票或餐饮花费(元)' },
                      description: { type: 'string', description: '推荐理由、看点或必吃特色' },
                    },
                    required: ['ref_id', 'kind', 'visit_duration', 'cost', 'description'],
                  },
                },
              },
              required: ['day_index', 'description', 'stops'],
            },
          },
        },
        required: ['days'],
      },
  },
};

const AGENT_TOOLS: LlmToolSpec[] = [SEARCH_PLACES_TOOL, SUBMIT_TRIP_PLAN_TOOL];
const MAX_SEARCH_ROUNDS = 2;
const MAX_SEARCHES_PER_ROUND = 3;

async function resolveCandidateWithRescue(
  draft: { ref_id?: string; name?: string },
  searchCityScope: string,
  registry: CandidateRegistry,
  signal?: AbortSignal
): Promise<POIItem | null> {
  const direct = registry.getByRef(draft.ref_id);
  if (direct) return direct;

  const byName = registry.findByName(draft.name) ?? registry.findByName(draft.ref_id);
  if (byName) return byName;

  const rescueKw = (draft.name || draft.ref_id || '').trim();
  if (rescueKw && !/^ref_\d+$/i.test(rescueKw)) {
    const hits = await searchAmapPois(
      { keywords: rescueKw, city: searchCityScope, limit: 1 },
      signal
    );
    if (hits[0]) {
      registry.register(hits[0]);
      return hits[0];
    }
  }
  return null;
}

function buildBackupOrIndoorStop(
  poi: POIItem,
  idPrefix: string,
  note: string
): StopItem {
  const freeBlock =
    /(步行街|商业街|特色商业街|城市广场|商场|购物中心|综合市场)/.test(poi.category) ||
    (/(步行街|商业街)/.test(poi.name) &&
      !/(景区|乐园|海底|游船|剧场|博物)/.test(poi.name));
  return {
    id: `${idPrefix}_${poi.poi_id.slice(-4)}`,
    poi_id: poi.poi_id,
    kind: 'attraction',
    name: poi.name,
    address: poi.address,
    location: poi.location,
    visit_duration: 90,
    cost: freeBlock ? 0 : Math.max(0, Math.round(poi.cost ?? 0)),
    rating: poi.rating,
    image_url: poi.image_url?.startsWith('http://')
      ? `https://${poi.image_url.slice(7)}`
      : poi.image_url,
    description: `${poi.category} · ${note}`,
    open_time: poi.open_time,
    is_indoor: isIndoorPoi(poi.name, poi.category),
  };
}

function attachIndoorPlanBAndBackups(
  days: DayPlan[],
  registry: CandidateRegistry,
  weatherList?: WeatherInfo[]
): void {
  const usedPoiIds = new Set<string>();
  for (const day of days) {
    if (day.hotel?.poi_id) usedPoiIds.add(day.hotel.poi_id);
    for (const st of day.stops) {
      if (st.poi_id) usedPoiIds.add(st.poi_id);
    }
  }

  const isHotelOrFoodPoi = (p: POIItem) =>
    /(酒店|宾馆|民宿|客栈|旅馆|餐饮|美食|小吃|快餐|火锅|烧烤|面馆)/.test(p.category);

  const unusedAttractions = registry
    .allEntries()
    .map((e) => e.poi)
    .filter(
      (p) =>
        p.poi_id &&
        !usedPoiIds.has(p.poi_id) &&
        isValidCoord(p.location) &&
        !isHotelOrFoodPoi(p)
    );

  const claimedIndoorIds = new Set<string>();
  const claimedBackupIds = new Set<string>();

  for (const day of days) {
    const matchedWeather =
      weatherList?.find((w) => w.date === day.date) ??
      weatherList?.[day.day_index - 1];
    const alert = detectDayWeatherAlert(matchedWeather);
    if (alert) {
      day.weather_alert = alert;
    }

    // 1. 为当日每个纯户外景点配对 8km 内最近的室内场馆作为 Plan B 替补
    for (const stop of day.stops) {
      if (stop.kind !== 'attraction' || stop.is_indoor || stop.alt_indoor_stop) {
        continue;
      }
      let bestIndoor: POIItem | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const cand of unusedAttractions) {
        if (claimedIndoorIds.has(cand.poi_id)) continue;
        if (!isIndoorPoi(cand.name, cand.category)) continue;
        const dist = haversineMeters(stop.location, cand.location);
        if (dist <= 8000 && dist < bestDist) {
          bestDist = dist;
          bestIndoor = cand;
        }
      }
      if (bestIndoor) {
        claimedIndoorIds.add(bestIndoor.poi_id);
        const distKm = (bestDist / 1000).toFixed(1);
        stop.alt_indoor_stop = buildBackupOrIndoorStop(
          bestIndoor,
          `d${day.day_index}_planb`,
          `距「${stop.name}」${distKm}km 的同片区室内雨天/避暑替代方案`
        );
      }
    }

    // 2. 预埋 1~2 个同片区 10km 内高分顺路候补景点，供前端切“特种兵”档位时秒级插入
    if (!day.backup_stops || day.backup_stops.length === 0) {
      const anchorLoc: Location | undefined =
        day.stops.length > 0
          ? {
              lng:
                day.stops.reduce((s, x) => s + x.location.lng, 0) /
                day.stops.length,
              lat:
                day.stops.reduce((s, x) => s + x.location.lat, 0) /
                day.stops.length,
            }
          : day.hotel?.location;

      if (anchorLoc && isValidCoord(anchorLoc)) {
        const rankedBackups = unusedAttractions
          .filter(
            (p) =>
              !claimedIndoorIds.has(p.poi_id) &&
              !claimedBackupIds.has(p.poi_id)
          )
          .map((p) => ({
            poi: p,
            dist: haversineMeters(anchorLoc, p.location),
          }))
          .filter((x) => x.dist <= 12_000)
          .sort(
            (a, b) =>
              (b.poi.rating ?? 4.3) * 10 -
              b.dist / 1000 -
              ((a.poi.rating ?? 4.3) * 10 - a.dist / 1000)
          )
          .slice(0, 2);

        if (rankedBackups.length > 0) {
          day.backup_stops = rankedBackups.map(({ poi }, bIdx) => {
            claimedBackupIds.add(poi.poi_id);
            return buildBackupOrIndoorStop(
              poi,
              `d${day.day_index}_bk${bIdx + 1}`,
              '同片区高口碑顺路加站推荐'
            );
          });
        }
      }
    }
  }
}

async function materializeDaysFromSubmission(params: {
  submission: DraftPlanSubmission;
  displayCity: string;
  searchCityScope: string;
  transitCityName: string;
  startDate: string;
  travelDays: number;
  defaultMode: TransportMode;
  defaultPace?: TripPace;
  weatherList?: WeatherInfo[];
  accommodationLabel: string;
  registry: CandidateRegistry;
  previousDays?: DayPlan[];
  signal?: AbortSignal;
}): Promise<DayPlan[]> {
  const {
    submission,
    displayCity,
    searchCityScope,
    transitCityName,
    startDate,
    travelDays,
    defaultMode,
    defaultPace,
    weatherList,
    accommodationLabel,
    registry,
    previousDays,
    signal,
  } = params;

  const rawDays = Array.isArray(submission.days) ? submission.days : [];
  const defaultHotelPoi = registry
    .allEntries()
    .map((e) => e.poi)
    .find((p) => p.category.includes('酒店') || p.category.includes('宾馆') || p.category.includes('民宿'));

  const resultDays: DayPlan[] = [];

  for (let d = 1; d <= travelDays; d++) {
    const draftDay =
      rawDays.find((x) => Number(x.day_index) === d) ?? rawDays[d - 1];
    const prevDay = previousDays?.find((p) => p.day_index === d);
    const dayDate = addDays(startDate, d - 1);
    const mode = sanitizeMode(
      draftDay?.transportation,
      prevDay?.transportation ?? defaultMode
    );
    const effectivePace = sanitizePace(
      prevDay?.pace,
      defaultPace ?? 'balanced'
    );

    let hotelInfo: HotelInfo | undefined = prevDay?.hotel;
    if (draftDay?.hotel_ref_id || draftDay?.hotel_name) {
      const hPoi = await resolveCandidateWithRescue(
        { ref_id: draftDay.hotel_ref_id, name: draftDay.hotel_name },
        searchCityScope,
        registry,
        signal
      );
      if (hPoi) {
        hotelInfo = {
          poi_id: hPoi.poi_id,
          name: hPoi.name,
          address: hPoi.address,
          location: hPoi.location,
          price_per_night: Math.max(
            80,
            Math.round(draftDay.hotel_price_per_night ?? hPoi.cost ?? 350)
          ),
          rating: hPoi.rating,
          image_url: hPoi.image_url,
          type: accommodationLabel || hPoi.category || '精选住宿',
        };
      }
    } else if (!hotelInfo && defaultHotelPoi) {
      hotelInfo = {
        poi_id: defaultHotelPoi.poi_id,
        name: defaultHotelPoi.name,
        address: defaultHotelPoi.address,
        location: defaultHotelPoi.location,
        price_per_night: Math.max(120, Math.round(defaultHotelPoi.cost ?? 350)),
        rating: defaultHotelPoi.rating,
        image_url: defaultHotelPoi.image_url,
        type: accommodationLabel || '舒适型酒店',
      };
    }

    const resolvedStops: StopItem[] = [];
    const seenPoiInDay = new Set<string>();
    const defaultSlots = ['09:00', '12:00', '14:00', '16:30', '18:30'];

    for (const [idx, ds] of (draftDay?.stops ?? []).entries()) {
      const prevExistingStop = prevDay?.stops.find(
        (ps) => ps.poi_id === ds.ref_id || `keep_${ps.id}` === ds.ref_id
      );
      const poi = await resolveCandidateWithRescue(
        { ref_id: ds.ref_id, name: ds.name },
        searchCityScope,
        registry,
        signal
      );
      if (!poi || !isValidCoord(poi.location)) continue;
      if (seenPoiInDay.has(poi.poi_id)) continue;
      seenPoiInDay.add(poi.poi_id);

      const kind: StopKind = ds.kind === 'meal' ? 'meal' : 'attraction';
      const isFreeStreetOrPlaza =
        kind === 'attraction' &&
        (/(步行街|商业街|特色商业街|城市广场|商场|购物中心|综合市场)/.test(poi.category) ||
          (/(步行街|商业街)/.test(poi.name) &&
            !/(景区|乐园|海底|游船|剧场|博物)/.test(poi.name)));
      const normalizedCost = isFreeStreetOrPlaza
        ? 0
        : Math.max(0, Math.round(Number(ds.cost ?? poi.cost ?? 0) || 0));
      const openTime = poi.open_time ?? prevExistingStop?.open_time;
      const indoorFlag =
        kind === 'meal' ? true : isIndoorPoi(poi.name, poi.category);

      resolvedStops.push({
        id: `d${d}_s${idx + 1}_${poi.poi_id.slice(-4)}`,
        poi_id: poi.poi_id,
        kind,
        meal_type: kind === 'meal' ? sanitizeMealType(ds.meal_type) ?? 'lunch' : undefined,
        name: poi.name,
        address: poi.address,
        location: poi.location,
        start_time:
          ds.start_time && /^\d{2}:\d{2}$/.test(ds.start_time)
            ? ds.start_time
            : defaultSlots[resolvedStops.length] ?? '16:00',
        visit_duration: Math.min(
          480,
          Math.max(20, Math.round(Number(ds.visit_duration) || (kind === 'meal' ? 60 : 100)))
        ),
        cost: normalizedCost,
        rating: poi.rating,
        image_url: poi.image_url?.startsWith('http://')
          ? `https://${poi.image_url.slice(7)}`
          : poi.image_url,
        description:
          (ds.description || '').trim() ||
          `${poi.category} · 高德高口碑推荐点位`,
        open_time: openTime,
        is_indoor: indoorFlag,
        alt_indoor_stop: prevExistingStop?.alt_indoor_stop,
      });
    }

    if (resolvedStops.length === 0) {
      if (prevDay && prevDay.stops.length > 0) {
        // 对话微调防空数组误删：模型未改动该天却漏传了 keep_* 时，自动原样保留该天原有站点
        resolvedStops.push(...prevDay.stops.map((s) => ({ ...s })));
      } else if (!previousDays) {
        const unused = registry
          .allEntries()
          .map((e) => e.poi)
          .filter((p) => !p.category.includes('酒店') && !seenPoiInDay.has(p.poi_id))
          .slice(0, 3);
        unused.forEach((p, idx) => {
          const isMealPoi = p.category.includes('餐') || p.category.includes('小吃');
          resolvedStops.push({
            id: `d${d}_fallback_${idx + 1}`,
            poi_id: p.poi_id,
            kind: isMealPoi ? 'meal' : 'attraction',
            meal_type: p.category.includes('餐') ? 'lunch' : undefined,
            name: p.name,
            address: p.address,
            location: p.location,
            start_time: defaultSlots[idx] ?? '10:00',
            visit_duration: 90,
            cost: Math.round(p.cost ?? 0),
            rating: p.rating,
            image_url: p.image_url,
            description: `${displayCity}热门顺路打卡点`,
            open_time: p.open_time,
            is_indoor: isMealPoi ? true : isIndoorPoi(p.name, p.category),
          });
        });
      }
    }

    const orderedStops = previousDays
      ? resolvedStops
      : trySwapStopsForTimeWindows(
          optimizeDayStopsIfDetour(resolvedStops, hotelInfo?.location)
        );

    const prevSignature = prevDay
      ? `${prevDay.transportation}::${prevDay.stops.map((s) => s.poi_id).join('>')}`
      : '';
    const nextSignature = `${mode}::${orderedStops.map((s) => s.poi_id).join('>')}`;

    let routeSegments = prevDay?.route_segments ?? [];
    if (!prevDay || prevSignature !== nextSignature) {
      if (orderedStops.length >= 2) {
        const routeRes = await calculateMultiPointRoute(
          {
            city: transitCityName,
            mode,
            points: orderedStops.map((s) => s.location),
          },
          signal
        );
        routeSegments = routeRes.segments;
      } else {
        routeSegments = [];
      }
    }

    const timedStops = recomputeDayTimelineAndWarnings(
      orderedStops,
      routeSegments,
      dayDate,
      effectivePace
    );

    resultDays.push({
      day_index: d,
      date: dayDate,
      description:
        (draftDay?.description || '').trim() ||
        prevDay?.description ||
        `${displayCity}第 ${d} 天精选路线`,
      transportation: mode,
      hotel: hotelInfo,
      stops: timedStops,
      route_segments: routeSegments,
      pace: effectivePace,
      plan_variant: prevDay?.plan_variant ?? 'primary',
      weather_alert: prevDay?.weather_alert,
      backup_stops: prevDay?.backup_stops,
    });
  }

  attachIndoorPlanBAndBackups(resultDays, registry, weatherList);
  return resultDays;
}

async function runAgentLoop(params: {
  messages: LlmChatMessage[];
  searchCityScope: string;
  registry: CandidateRegistry;
  requireSubmission: boolean;
  signal?: AbortSignal;
}): Promise<{ textReply: string; submission: DraftPlanSubmission | null }> {
  const { messages, searchCityScope, registry, requireSubmission, signal } = params;
  let submission: DraftPlanSubmission | null = null;
  let lastContent = '';
  let hadSearchToolCall = false;

  // 前 MAX_SEARCH_ROUNDS (2) 轮允许按需补充检索；第 3 轮起物理摘除搜点工具并强制调用 submit_trip_plan 收敛交卷
  for (let round = 0; round < 4; round++) {
    const forceSubmitNow =
      round >= MAX_SEARCH_ROUNDS && (requireSubmission || hadSearchToolCall);

    const completion = await callChatCompletion({
      messages,
      tools: forceSubmitNow ? [SUBMIT_TRIP_PLAN_TOOL] : AGENT_TOOLS,
      toolChoice: forceSubmitNow
        ? { type: 'function', function: { name: 'submit_trip_plan' } }
        : 'auto',
      temperature: 0.3,
      signal,
    });

    lastContent = completion.content || lastContent;

    if (completion.toolCalls.length === 0) {
      const extracted = extractJsonObject<DraftPlanSubmission>(completion.content);
      if (extracted && Array.isArray(extracted.days)) {
        submission = extracted;
      }
      if (submission || !requireSubmission || round >= 3) {
        break;
      }
      messages.push({
        role: 'assistant',
        content: completion.content,
      });
      messages.push({
        role: 'user',
        content:
          '请立即调用 submit_trip_plan 工具提交完整行程结构，所有站点必须引用候选表中的 ref_id。',
      });
      continue;
    }

    messages.push({
      role: 'assistant',
      content: completion.content || null,
      tool_calls: completion.toolCalls,
    });

    let searchExecInRound = 0;
    const isLastAllowedSearchRound = round >= MAX_SEARCH_ROUNDS - 1;

    for (const call of completion.toolCalls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>;
      } catch {
        args = {};
      }

      if (call.function.name === 'search_more_places') {
        hadSearchToolCall = true;
        searchExecInRound += 1;
        if (forceSubmitNow || searchExecInRound > MAX_SEARCHES_PER_ROUND) {
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content:
              '单轮补充检索次数已达上限，当前候选池已充足，请直接从现有 ref_* 候选中挑选并立即调用 submit_trip_plan 提交行程。',
          });
          continue;
        }

        const kw = String(args.keywords || '').trim() || '热门景点';
        const aroundRef = args.around_ref_id ? String(args.around_ref_id) : undefined;
        const aroundPoi = registry.getByRef(aroundRef);
        const locStr = aroundPoi
          ? `${aroundPoi.location.lng},${aroundPoi.location.lat}`
          : undefined;

        const found = await searchAmapPois(
          { keywords: kw, city: searchCityScope, location: locStr, limit: 8 },
          signal
        );
        const newRefs = found.map((p) => registry.register(p));
        const closingHint = isLastAllowedSearchRound
          ? '\n\n【系统收敛提示】补充检索轮次已满，下一轮请务必直接调用 submit_trip_plan 提交完整行程。'
          : '';
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content:
            (newRefs.length > 0
              ? `检索「${kw}」新增可用候选：\n${registry.formatCatalogLines(newRefs)}`
              : `未检索到「${kw}」的更多高德结果，请从已有候选中挑选。`) + closingHint,
        });
      } else if (call.function.name === 'submit_trip_plan') {
        submission = args as unknown as DraftPlanSubmission;
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: '行程结构已接收校验通过。',
        });
      } else {
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: '未知工具名，请立即调用 submit_trip_plan 提交行程。',
        });
      }
    }

    if (submission) {
      break;
    }
  }

  return { textReply: lastContent, submission };
}

/** [2] POST /api/trip/plan —— 首次生成完整多日行程 */
export async function planTripWithAgent(
  req: TripPlanRequest,
  signal?: AbortSignal
): Promise<TripPlan> {
  const rawDest = (req.city || '').trim();
  if (!rawDest) {
    throw new BackendError('INVALID_PARAMS', '目的地名称不能为空', 400);
  }

  // 第一步：前置三级行政区/景区判定与跨市同名消歧（传入用户额外要求辅助上下文自动消歧）
  const destCtx = await resolveDestinationContext(rawDest, signal, req.free_text_input);
  const travelDays = Math.min(14, Math.max(1, Math.round(req.travel_days || 2)));
  const startDate = normalizeDateStr(req.start_date);
  const endDate = addDays(startDate, travelDays - 1);
  const mode = sanitizeMode(req.transportation, 'driving');
  const pace = sanitizePace(req.pace, 'balanced');
  const prefs = Array.isArray(req.preferences) ? req.preferences.filter(Boolean) : [];

  const registry = new CandidateRegistry();

  const prefQuery = prefs.slice(0, 2).join(' ') || '风景名胜 历史古迹';
  const effectiveCityTitle = destCtx.usedContextDisambiguation
    ? destCtx.resolvedInput
    : rawDest;
  const spotKeyword = destCtx.isTownOrSpot
    ? `${destCtx.spotName || rawDest} 景区 景点 古迹`
    : '热门景点 博物馆 古街';

  // 若用户输入的是乡镇/古镇/具体景区，传入消歧后的 resolvedInput 触发中心 15km 周边 + 所属区县 adcode 双重锚定检索
  const searchScope = destCtx.isTownOrSpot ? destCtx.resolvedInput : destCtx.adcode;

  const [weatherList, prefAttractions, topAttractions, localFoods, hotels] =
    await Promise.all([
      getAmapWeather(destCtx.adcode, signal).catch(() => []),
      searchAmapPois({ keywords: prefQuery, city: searchScope, limit: 12 }, signal),
      searchAmapPois({ keywords: spotKeyword, city: searchScope, limit: 12 }, signal),
      searchAmapPois(
        { keywords: '老字号美食 特色小吃 餐厅', city: searchScope, limit: 12 },
        signal
      ),
      searchAmapPois(
        { keywords: req.accommodation || '舒适型酒店 民宿', city: searchScope, limit: 6 },
        signal
      ),
    ]);

  for (const list of [topAttractions, prefAttractions, localFoods, hotels]) {
    for (const poi of list) {
      registry.register(poi);
    }
  }

  // 若当前候选库中室内场馆不足 4 个，仅补发 1 次室内场馆检索用于雨天/避暑 Plan B 替补池
  const currentIndoorCount = registry
    .allEntries()
    .filter(({ poi }) => isIndoorPoi(poi.name, poi.category)).length;
  if (currentIndoorCount < 4 && registry.allEntries().length > 0) {
    const indoorPois = await searchAmapPois(
      { keywords: '博物馆 美术馆 非遗馆 展览馆 老茶馆', city: searchScope, limit: 8 },
      signal
    ).catch(() => []);
    for (const ip of indoorPois) {
      registry.register(ip);
    }
  }

  if (registry.allEntries().length === 0) {
    throw new BackendError(
      'AMAP_UPSTREAM_ERROR',
      `未能在高德地图检索到「${rawDest}」周边的有效地点数据，请尝试输入所属市县名`,
      400
    );
  }

  const weatherSummary =
    weatherList.length > 0
      ? weatherList
          .map((w) => `${w.date}: 白天${w.day_weather} ${w.day_temp}°C / 夜间${w.night_temp}°C`)
          .join('；')
      : '暂无实时天气数据';

  const adminRegionNote = [destCtx.cityName, destCtx.districtName]
    .filter(Boolean)
    .join(' · ');

  const systemPrompt = `你是资深国内旅行路线规划师。你必须基于高德地图真实候选点库为用户规划顺路、节奏匹配、吃玩结合的多日行程。
硬性规则：
1. 只能引用候选列表中的短 ID（如 ref_1, ref_2）。初始候选列表已提供 40+ 个真实景点、美食与酒店，【若现有候选已够排满行程，请第 1 轮直接调用 submit_trip_plan 提交，不要重复搜索已有景点】；仅当用户额外要求点名了缺失地点，或排入的远郊大景区完全没有同区县餐饮时，才调用 search_more_places（最多允许 2 轮补充检索，单轮不超过 3 次）。
2. 节奏与密度硬约束：${describePacePromptRule(pace)}。将景点 kind="attraction" 与午餐/晚餐/小吃 kind="meal" 按真实时间轴穿插编排，利用方位近似值把同一片区的点排在同一天，杜绝跨城折返跑。
3. 营业时间窗与闭馆规避：留意候选表中的开放时段与公立博物馆“周一闭馆”规律（出行日逢周一避开闭馆公立馆；17:00~17:30 闭馆的场馆务必排在上午或午后首站，全天开放的古街/江滩/夜景排在傍晚）。
4. 严禁跨区县百公里折返就餐：候选地址前缀已标明所属区县（如“鲤城区·...”、“周至县·...”），所有餐饮站点须与相邻景点位于同一区县或顺路片区内。
5. 费用准则：开放式步行街、商业街、城市广场、免费公园或免费公立博物馆的门票（kind="attraction" 的 cost）必须填 0。
6. 编排完成后必须调用 submit_trip_plan 工具提交完整 ${travelDays} 天计划（day_index 从 1 到 ${travelDays}）。`;

  const userPrompt = `请规划「${rawDest}」（所属行政区：${adminRegionNote || destCtx.cityName}）${travelDays} 日旅行路线：
- 日期：${startDate} 至 ${endDate}（共 ${travelDays} 天）
- 出行节奏档位：${pace}（${describePacePromptRule(pace)}）
- 主要交通：${mode}
- 住宿偏好：${req.accommodation || '舒适型酒店'}
- 旅行偏好标签：${prefs.join('、') || '经典人文与地道美食'}
- 用户额外要求：${req.free_text_input?.trim() || '无'}
- 目的地天气预报：${weatherSummary}

【高德真实候选地点库（短ID | 名称 | 类别 | 地址 | 评分/参考价/开放时间/空间/方位）】
${registry.formatCatalogLines()}`;

  const { submission } = await runAgentLoop({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    searchCityScope: searchScope,
    registry,
    requireSubmission: true,
    signal,
  });

  if (!submission || !Array.isArray(submission.days) || submission.days.length === 0) {
    throw new BackendError(
      'LLM_UPSTREAM_ERROR',
      '大模型未能产出有效的结构化行程数据，请重试',
      502
    );
  }

  const days = await materializeDaysFromSubmission({
    submission,
    displayCity: effectiveCityTitle,
    searchCityScope: searchScope,
    transitCityName: destCtx.cityName || destCtx.adcode,
    startDate,
    travelDays,
    defaultMode: mode,
    defaultPace: pace,
    weatherList,
    accommodationLabel: req.accommodation || '舒适型酒店',
    registry,
    signal,
  });

  return {
    plan_id: `plan_${Date.now().toString(36)}`,
    city: effectiveCityTitle,
    start_date: startDate,
    end_date: endDate,
    travel_days: travelDays,
    days,
    weather_info: weatherList,
    overall_suggestions:
      (submission.overall_suggestions || '').trim() ||
      `${effectiveCityTitle}${travelDays}日行程已按片区顺路原则编排，建议提前预约热门景区门票并留意天气变化。`,
    budget: computeAuthoritativeBudget(days),
    updated_at: new Date().toISOString(),
  };
}

/** [3] POST /api/trip/chat —— Agent 对话问答与局部改行程（脏天增量算路） */
export async function chatAdjustTripWithAgent(
  req: TripChatRequest,
  signal?: AbortSignal
): Promise<TripChatData> {
  const message = (req.message || '').trim();
  if (!message) {
    throw new BackendError('INVALID_PARAMS', '对话内容 message 不能为空', 400);
  }
  const currentPlan = req.trip_plan;
  if (!currentPlan || !currentPlan.city || !Array.isArray(currentPlan.days)) {
    throw new BackendError('INVALID_PARAMS', '缺少有效的当前行程 trip_plan', 400);
  }

  const destCtx = await resolveDestinationContext(currentPlan.city, signal);
  const searchScope = destCtx.isTownOrSpot ? destCtx.resolvedInput : destCtx.adcode;
  const registry = new CandidateRegistry();

  const currentPlanOutline: string[] = [];
  for (const day of currentPlan.days) {
    let hotelRef = '';
    if (day.hotel && isValidCoord(day.hotel.location)) {
      hotelRef = registry.register(
        {
          poi_id: day.hotel.poi_id || `hotel_d${day.day_index}`,
          name: day.hotel.name,
          category: day.hotel.type || '酒店',
          address: day.hotel.address,
          location: day.hotel.location,
          rating: day.hotel.rating,
          cost: day.hotel.price_per_night,
          image_url: day.hotel.image_url,
        },
        `keep_hotel_d${day.day_index}`
      );
    }

    const stopSummaries = day.stops.map((s, idx) => {
      const ref = registry.register(
        {
          poi_id: s.poi_id || s.id,
          name: s.name,
          category: s.kind === 'meal' ? `餐饮(${s.meal_type || 'meal'})` : '景点',
          address: s.address,
          location: s.location,
          rating: s.rating,
          cost: s.cost,
          image_url: s.image_url,
        },
        `keep_${s.id}`
      );
      return `  ${idx + 1}. [${ref}] ${s.start_time || ''} ${s.name} (${
        s.kind === 'meal' ? `餐饮-${s.meal_type || 'meal'}` : '景点'
      }, 停留${s.visit_duration}分, ¥${s.cost}${
        s.id === req.selected_stop_id ? ' 👈用户当前在地图选中此站' : ''
      })`;
    });

    currentPlanOutline.push(
      `Day ${day.day_index} (${day.date}, 交通:${day.transportation}${
        hotelRef ? `, 酒店:[${hotelRef}] ${day.hotel?.name} ¥${day.hotel?.price_per_night}` : ''
      }) - ${day.description}\n${stopSummaries.join('\n')}`
    );
  }

  const systemPrompt = `你是国内旅行路线智能微调助手。
工作模式分流规则：
1. 若用户仅做咨询提问（如询问穿衣、天气、某景点背景、预算构成）且不需要改动行程站点或交通方式：直接用自然中文简洁回答，【不要】调用 submit_trip_plan 工具。
2. 若用户要求增加、替换、删除、调整某天站点或切换交通方式：
   - 如需新地点，先调用 search_more_places 在高德检索真实地点（可传 around_ref_id 搜顺路周边）获取 ref_*；
   - 随后必须调用 submit_trip_plan 提交完整的全部 ${currentPlan.days.length} 天日程（未改动的天和未改动的站点直接原样引用其 keep_* 短 ID 保持不变！），并在 reply 字段写明你做了哪些调整。`;

  const historyMsgs: LlmChatMessage[] = (req.history ?? [])
    .slice(-8)
    .filter((h) => h.content && (h.role === 'user' || h.role === 'assistant'))
    .map((h) => ({ role: h.role, content: h.content }));

  const focusContext = [
    req.active_day_index ? `用户当前正在查看：Day ${req.active_day_index}` : '',
    req.selected_stop_id ? `用户在地图上选中的站点 ID：${req.selected_stop_id}` : '',
  ]
    .filter(Boolean)
    .join('；');

  const userTurnContent = `【当前行程快照（目的地：${currentPlan.city} · 所属：${destCtx.cityName}${destCtx.districtName}）】
${currentPlanOutline.join('\n\n')}

${focusContext ? `【当前前端地图交互焦点】${focusContext}\n` : ''}【用户本轮指令】${message}`;

  const { textReply, submission } = await runAgentLoop({
    messages: [
      { role: 'system', content: systemPrompt },
      ...historyMsgs,
      { role: 'user', content: userTurnContent },
    ],
    searchCityScope: searchScope,
    registry,
    requireSubmission: false,
    signal,
  });

  if (!submission || !Array.isArray(submission.days) || submission.days.length === 0) {
    return {
      reply: textReply || '已收到你的问题，当前行程未做改动。',
      updated: false,
      trip_plan: currentPlan,
    };
  }

  const newDaysCount = submission.days.length;
  const normalizedStart = normalizeDateStr(currentPlan.start_date);
  const updatedDays = await materializeDaysFromSubmission({
    submission,
    displayCity: currentPlan.city,
    searchCityScope: searchScope,
    transitCityName: destCtx.cityName || destCtx.adcode,
    startDate: normalizedStart,
    travelDays: newDaysCount,
    defaultMode: currentPlan.days[0]?.transportation ?? 'driving',
    accommodationLabel: currentPlan.days[0]?.hotel?.type ?? '舒适型酒店',
    registry,
    previousDays: currentPlan.days,
    signal,
  });

  const updatedPlan: TripPlan = {
    ...currentPlan,
    start_date: normalizedStart,
    travel_days: newDaysCount,
    end_date: addDays(normalizedStart, newDaysCount - 1),
    days: updatedDays,
    overall_suggestions:
      (submission.overall_suggestions || '').trim() ||
      currentPlan.overall_suggestions,
    budget: computeAuthoritativeBudget(updatedDays),
    updated_at: new Date().toISOString(),
  };

  return {
    reply:
      (submission.reply || '').trim() ||
      textReply ||
      '已按你的要求更新行程站点并重新计算了真实道路路线与预算。',
    updated: true,
    trip_plan: updatedPlan,
  };
}
