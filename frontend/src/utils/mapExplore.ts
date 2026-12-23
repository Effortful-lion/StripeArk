import type {
  Location,
  MealType,
  POIItem,
  StopItem,
  StopKind,
  TripPlan,
} from '@/types/protocol';
import { estimateDistanceMeters, isValidGcj02 } from '@/utils/geo';

export type ExploreCategoryKey = 'attraction' | 'hotel' | 'food' | 'shopping';

export interface ExploreSubtypeOption {
  key: string;
  label: string;
  keywords: string;
}

export interface ExploreCategoryConfig {
  key: ExploreCategoryKey;
  label: string;
  color: string;
  lightBg: string;
  borderColor: string;
  textColor: string;
  ratingOptions: number[];
  subtypes: ExploreSubtypeOption[];
}

export interface ExploreCategoryFilterState {
  enabled: boolean;
  minRating: number;
  subtypeKey: string;
}

export type ExploreFilterMap = Record<ExploreCategoryKey, ExploreCategoryFilterState>;

export interface ExplorePoiEntry {
  category: ExploreCategoryKey;
  poi: POIItem;
  distanceToRouteMeters: number | null;
}

export const EXPLORE_CATEGORIES: ExploreCategoryConfig[] = [
  {
    key: 'attraction',
    label: '景点',
    color: '#10b981',
    lightBg: '#ecfdf5',
    borderColor: '#6ee7b7',
    textColor: '#047857',
    ratingOptions: [0, 4.0, 4.5],
    subtypes: [
      { key: 'all', label: '全部景点', keywords: '热门景点 风景名胜 古迹' },
      { key: 'culture', label: '博物馆·古迹', keywords: '博物馆 历史古迹 纪念馆 美术馆' },
      { key: 'nature', label: '自然公园', keywords: '公园 森林公园 风景名胜 湖泊' },
      { key: 'street', label: '古街·夜景', keywords: '历史文化街区 古街 观景台 夜景' },
    ],
  },
  {
    key: 'hotel',
    label: '酒店',
    color: '#3b82f6',
    lightBg: '#eff6ff',
    borderColor: '#93c5fd',
    textColor: '#1d4ed8',
    ratingOptions: [0, 4.5],
    subtypes: [
      { key: 'all', label: '全部档次', keywords: '酒店 宾馆 精品民宿' },
      { key: 'comfort', label: '舒适连锁', keywords: '舒适型酒店 连锁酒店' },
      { key: 'luxury', label: '高星酒店', keywords: '高档酒店 五星级酒店 度假酒店' },
      { key: 'homestay', label: '特色民宿', keywords: '精品民宿 客栈 特色民宿' },
    ],
  },
  {
    key: 'food',
    label: '美食',
    color: '#f97316',
    lightBg: '#fff7ed',
    borderColor: '#fdba74',
    textColor: '#c2410c',
    ratingOptions: [0, 4.2, 4.5],
    subtypes: [
      { key: 'all', label: '全部美食', keywords: '老字号 特色美食 热门餐厅' },
      { key: 'local', label: '本地老字号', keywords: '老字号 本地菜 传统名店' },
      { key: 'snack', label: '特色小吃', keywords: '特色小吃 小吃店 面馆' },
      { key: 'hotpot', label: '火锅烧烤', keywords: '火锅 烧烤 夜宵' },
      { key: 'cafe', label: '咖啡茶馆', keywords: '茶馆 咖啡厅 甜品' },
    ],
  },
  {
    key: 'shopping',
    label: '购物',
    color: '#ec4899',
    lightBg: '#fdf2f8',
    borderColor: '#f9a8d4',
    textColor: '#be185d',
    ratingOptions: [0, 4.0, 4.5],
    subtypes: [
      { key: 'all', label: '全部购物', keywords: '特色商业街 购物中心 特产' },
      { key: 'street', label: '步行街·夜市', keywords: '特色商业街 步行街 夜市' },
      { key: 'mall', label: '商场购物中心', keywords: '购物中心 商场 百货' },
      { key: 'specialty', label: '特产伴手礼', keywords: '特产 伴手礼 文创 市集' },
    ],
  },
];

export function createInitialExploreFilters(): ExploreFilterMap {
  return {
    attraction: { enabled: false, minRating: 4.0, subtypeKey: 'all' },
    hotel: { enabled: false, minRating: 0, subtypeKey: 'all' },
    food: { enabled: false, minRating: 0, subtypeKey: 'all' },
    shopping: { enabled: false, minRating: 0, subtypeKey: 'all' },
  };
}

export function getExploreCategoryConfig(key: ExploreCategoryKey): ExploreCategoryConfig {
  return EXPLORE_CATEGORIES.find((c) => c.key === key) ?? EXPLORE_CATEGORIES[0];
}

export function formatExploreFilterSummary(
  category: ExploreCategoryConfig,
  state: ExploreCategoryFilterState
): string {
  const parts: string[] = [];
  if (state.subtypeKey !== 'all') {
    const sub = category.subtypes.find((s) => s.key === state.subtypeKey);
    if (sub) parts.push(sub.label);
  }
  if (state.minRating > 0) {
    parts.push(`${state.minRating}分+`);
  }
  return parts.length > 0 ? parts.join('·') : '筛选';
}

/**
 * 计算当前地图探索检索的中心锚点：
 * 按当前激活天（或全部天）的路线站点几何中心计算，并用 ~1km 网格生成缓存键避免频繁重复请求
 */
export function computeExploreSearchAnchor(
  plan: TripPlan | null,
  activeDayIndex: 'all' | number
): { city: string; locationStr?: string; cacheGridKey: string; routePoints: Location[] } | null {
  if (!plan || plan.days.length === 0) return null;

  const targetDays =
    activeDayIndex === 'all'
      ? plan.days
      : plan.days.filter((d) => d.day_index === activeDayIndex);

  const routePoints: Location[] = [];
  for (const d of targetDays) {
    for (const s of d.stops) {
      if (isValidGcj02(s.location)) {
        routePoints.push(s.location);
      }
    }
    if (d.hotel && isValidGcj02(d.hotel.location)) {
      routePoints.push(d.hotel.location);
    }
  }

  if (routePoints.length === 0) {
    return {
      city: plan.city,
      locationStr: undefined,
      cacheGridKey: `${plan.city}::citywide`,
      routePoints: [],
    };
  }

  const avgLng = routePoints.reduce((sum, p) => sum + p.lng, 0) / routePoints.length;
  const avgLat = routePoints.reduce((sum, p) => sum + p.lat, 0) / routePoints.length;

  return {
    city: plan.city,
    locationStr: `${avgLng.toFixed(5)},${avgLat.toFixed(5)}`,
    cacheGridKey: `${plan.city}::${avgLng.toFixed(2)},${avgLat.toFixed(2)}`,
    routePoints,
  };
}

/** 收集已在当前行程中的所有 POI ID 与同名键，防止周边探索标与主路线序号标重叠 */
export function collectExistingItineraryKeys(plan: TripPlan | null): {
  poiIds: Set<string>;
  names: Set<string>;
} {
  const poiIds = new Set<string>();
  const names = new Set<string>();
  if (!plan) return { poiIds, names };

  for (const day of plan.days) {
    if (day.hotel) {
      if (day.hotel.poi_id) poiIds.add(day.hotel.poi_id);
      if (day.hotel.name) names.add(day.hotel.name.trim().toLowerCase());
    }
    for (const s of day.stops) {
      if (s.poi_id) poiIds.add(s.poi_id);
      if (s.name) names.add(s.name.trim().toLowerCase());
    }
  }
  for (const u of plan.unassigned_stops ?? []) {
    if (u.poi_id) poiIds.add(u.poi_id);
    if (u.name) names.add(u.name.trim().toLowerCase());
  }
  return { poiIds, names };
}

/** 计算周边点位距离当前激活天路线最近站点的直线距离（米） */
export function computeMinDistanceToRoute(
  loc: Location,
  routePoints: Location[]
): number | null {
  if (!isValidGcj02(loc) || routePoints.length === 0) return null;
  let min = Number.POSITIVE_INFINITY;
  for (const pt of routePoints) {
    const d = estimateDistanceMeters(loc, pt);
    if (d < min) min = d;
  }
  return Number.isFinite(min) ? Math.round(min) : null;
}

/** 将周边探索 POI 顺路加入行程时的默认站点属性推导（严守真实价格契约：未知门票填 0 不臆造） */
export function inferExplorePoiStopDefaults(
  category: ExploreCategoryKey,
  subtypeKey: string,
  poi: POIItem
): {
  kind: StopKind;
  mealType?: MealType;
  visitDuration: number;
  cost: number;
} {
  if (category === 'food') {
    const mealType: MealType =
      subtypeKey === 'snack' || subtypeKey === 'cafe'
        ? 'snack'
        : subtypeKey === 'hotpot'
          ? 'dinner'
          : 'lunch';
    return {
      kind: 'meal',
      mealType,
      visitDuration: mealType === 'snack' ? 45 : 65,
      cost: poi.cost !== undefined && poi.cost > 0 ? Math.round(poi.cost) : 60,
    };
  }

  if (category === 'shopping') {
    return {
      kind: 'attraction',
      visitDuration: 75,
      cost: 0,
    };
  }

  const freeOpenVenue =
    /(步行街|商业街|特色商业街|城市广场|商场|购物中心|综合市场)/.test(poi.category) ||
    (/(步行街|商业街)/.test(poi.name) &&
      !/(景区|乐园|海底|游船|剧场|博物)/.test(poi.name));

  return {
    kind: 'attraction',
    visitDuration: 90,
    cost: freeOpenVenue
      ? 0
      : poi.cost !== undefined && poi.cost >= 0
        ? Math.round(poi.cost)
        : 0,
  };
}

/** 构造供 PoiDetailDrawer 降级展示用的临时 StopItem */
export function buildFallbackStopFromExplorePoi(
  category: ExploreCategoryKey,
  poi: POIItem
): StopItem {
  const defaults = inferExplorePoiStopDefaults(category, 'all', poi);
  return {
    id: `explore_${poi.poi_id}`,
    poi_id: poi.poi_id,
    kind: defaults.kind,
    meal_type: defaults.mealType,
    name: poi.name,
    address: poi.address,
    location: poi.location,
    visit_duration: defaults.visitDuration,
    cost: defaults.cost,
    rating: poi.rating,
    image_url: poi.image_url,
    description: poi.category ? `${poi.category} · 地图周边探索点位` : '地图周边探索点位',
    open_time: poi.open_time,
  };
}
