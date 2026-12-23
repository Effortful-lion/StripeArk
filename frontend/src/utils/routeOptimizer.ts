import type { Location, StopItem, TripPlan } from '@/types/protocol';
import { estimateDistanceMeters, isValidGcj02 } from './geo';

function parseClosingMinutes(openTime?: string): number | null {
  if (!openTime) return null;
  const m = /(\d{1,2}):(\d{2})\s*[-~至到]\s*(\d{1,2}):(\d{2})/.exec(openTime);
  if (!m) return null;
  const endH = Number(m[3]);
  const endM = Number(m[4]);
  if (!Number.isFinite(endH) || !Number.isFinite(endM)) return null;
  if (endH === 0 && endM === 0) return 24 * 60;
  return endH * 60 + endM;
}

function isNightAnchorStop(stop: StopItem): boolean {
  if (stop.kind === 'meal' && stop.meal_type === 'dinner') return true;
  return /(不夜城|夜市|夜游|夜景|音乐喷泉|晚会|演出)/.test(stop.name);
}

function isMorningAnchorStop(stop: StopItem): boolean {
  return stop.kind === 'meal' && stop.meal_type === 'breakfast';
}

function computeChainDistance(stops: StopItem[], anchorStart?: Location): number {
  let total = 0;
  const valid = stops.filter((s) => isValidGcj02(s.location));
  if (valid.length === 0) return 0;
  if (anchorStart && isValidGcj02(anchorStart)) {
    total += estimateDistanceMeters(anchorStart, valid[0].location) * 0.45;
  }
  for (let i = 0; i < valid.length - 1; i++) {
    total += estimateDistanceMeters(valid[i].location, valid[i + 1].location);
  }
  return total;
}

/**
 * 前端零大模型「顺路优化」求解器（最近邻 + 2-Opt 消交叉 + 早闭馆场馆前置微调）
 * 保留早餐在队首、晚餐/夜景演出在队尾的合理作息锚点，消灭折返绕路。
 */
export function optimizeDayStopsOrder(
  stops: StopItem[],
  hotelLoc?: Location
): { stops: StopItem[]; savedMeters: number; changed: boolean } {
  if (stops.length <= 1) {
    return { stops: [...stops], savedMeters: 0, changed: false };
  }

  const origIds = stops.map((s) => s.id).join('>');
  const origDist = computeChainDistance(stops, hotelLoc);

  // 仅 2 站时：若第 2 站是下午 17:30 前闭馆场馆而第 1 站是全天开放街区，自动前置早闭馆场馆
  if (stops.length === 2) {
    const c0 = parseClosingMinutes(stops[0].open_time);
    const c1 = parseClosingMinutes(stops[1].open_time);
    if (
      c1 !== null &&
      c1 <= 17 * 60 + 30 &&
      (c0 === null || c0 >= 20 * 60) &&
      !isMorningAnchorStop(stops[0]) &&
      !isNightAnchorStop(stops[0])
    ) {
      return {
        stops: [stops[1], stops[0]],
        savedMeters: 0,
        changed: true,
      };
    }
    return { stops: [...stops], savedMeters: 0, changed: false };
  }

  let headFixed: StopItem[] = [];
  let tailFixed: StopItem[] = [];
  let middle = [...stops];

  if (middle.length > 0 && isMorningAnchorStop(middle[0])) {
    headFixed = [middle[0]];
    middle = middle.slice(1);
  }
  while (middle.length > 1 && isNightAnchorStop(middle[middle.length - 1])) {
    tailFixed = [middle[middle.length - 1], ...tailFixed];
    middle = middle.slice(0, -1);
  }

  if (middle.length <= 1) {
    return { stops: [...stops], savedMeters: 0, changed: false };
  }

  const startAnchor: Location | undefined =
    headFixed[0]?.location && isValidGcj02(headFixed[0].location)
      ? headFixed[0].location
      : hotelLoc && isValidGcj02(hotelLoc)
        ? hotelLoc
        : middle[0]?.location;

  // 1. 贪心最近邻构造初始顺路序列（兼顾早闭馆场馆轻微优先权）
  const remaining = [...middle];
  const orderedMiddle: StopItem[] = [];
  let cursor = startAnchor;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestCost = Number.POSITIVE_INFINITY;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const dist =
        cursor && isValidGcj02(cursor) && isValidGcj02(cand.location)
          ? estimateDistanceMeters(cursor, cand.location)
          : i * 500;
      const closeMin = parseClosingMinutes(cand.open_time);
      const earlyBonus =
        orderedMiddle.length === 0 && closeMin !== null && closeMin <= 17 * 60 + 30
          ? -450
          : 0;
      const score = dist + earlyBonus;
      if (score < bestCost) {
        bestCost = score;
        bestIdx = i;
      }
    }
    const picked = remaining.splice(bestIdx, 1)[0];
    orderedMiddle.push(picked);
    if (isValidGcj02(picked.location)) {
      cursor = picked.location;
    }
  }

  // 2. 2-Opt 消除路径交叉折返
  const endAnchor: Location | undefined =
    tailFixed[0]?.location && isValidGcj02(tailFixed[0].location)
      ? tailFixed[0].location
      : undefined;

  const evalCandidateOrder = (arr: StopItem[]): number => {
    const full = [...headFixed, ...arr, ...tailFixed];
    let d = computeChainDistance(full, hotelLoc);
    if (endAnchor && arr.length > 0 && isValidGcj02(arr[arr.length - 1].location)) {
      d += estimateDistanceMeters(arr[arr.length - 1].location, endAnchor) * 0.2;
    }
    return d;
  };

  let bestMiddle = orderedMiddle;
  let bestScore = evalCandidateOrder(bestMiddle);
  let improved = true;
  let guard = 0;

  while (improved && guard < 24) {
    improved = false;
    guard += 1;
    for (let i = 0; i < bestMiddle.length - 1; i++) {
      for (let k = i + 1; k < bestMiddle.length; k++) {
        const candidate = [
          ...bestMiddle.slice(0, i),
          ...bestMiddle.slice(i, k + 1).reverse(),
          ...bestMiddle.slice(k + 1),
        ];
        const candScore = evalCandidateOrder(candidate);
        if (candScore + 35 < bestScore) {
          bestMiddle = candidate;
          bestScore = candScore;
          improved = true;
        }
      }
    }
  }

  // 3. 若优化后距离并不优于原顺序（且无闭馆倒置），保持原顺序不折腾
  const candidateFull = [...headFixed, ...bestMiddle, ...tailFixed];
  const nextDist = computeChainDistance(candidateFull, hotelLoc);
  const nextIds = candidateFull.map((s) => s.id).join('>');

  if (nextIds === origIds || nextDist > origDist + 50) {
    return { stops: [...stops], savedMeters: 0, changed: false };
  }

  return {
    stops: candidateFull,
    savedMeters: Math.max(0, Math.round(origDist - nextDist)),
    changed: true,
  };
}

/**
 * 为「待安排」池中的地点挑选最顺路且负载合理的日程 day_index
 */
export function pickBestDayForUnassignedStop(
  plan: TripPlan,
  stop: StopItem
): number {
  if (plan.days.length === 0) return 1;
  if (!isValidGcj02(stop.location)) return plan.days[0].day_index;

  let bestDay = plan.days[0].day_index;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const day of plan.days) {
    const pts: Location[] = day.stops
      .map((s) => s.location)
      .filter(isValidGcj02);
    if (day.hotel && isValidGcj02(day.hotel.location)) {
      pts.push(day.hotel.location);
    }

    let dist = 3000;
    if (pts.length > 0) {
      dist = Math.min(
        ...pts.map((p) => estimateDistanceMeters(p, stop.location))
      );
    }
    // 兼顾每天站点均衡度：超过 4 站时每多 1 站附加 1.6km 软惩罚，避免全部扎堆到同一天
    const loadPenalty = Math.max(0, day.stops.length - 4) * 1600;
    const score = dist + loadPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestDay = day.day_index;
    }
  }

  return bestDay;
}
