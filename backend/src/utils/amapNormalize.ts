import type { Location } from '../../../shared/protocol.ts';

/**
 * 边界 #4-A：清洗高德 Web服务 v3 API 经典的“无值对象字段返回空数组 []”陷阱
 * 在 JS 中 typeof [] === 'object' 且 Boolean([]) === true，必须显式排除 Array
 */
export function cleanObj(val: unknown): Record<string, unknown> | undefined {
  if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return undefined;
}

/**
 * 边界 #4-B：安全提取数组字段（非数组或空值统一返回类型安全的空数组）
 */
export function cleanArr<T = Record<string, unknown>>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

/**
 * 边界 #4-C：清洗高德 Web服务 v3 API 无值字符串/数字字段返回 [] 的陷阱
 */
export function cleanStr(val: unknown): string {
  if (Array.isArray(val) || val === null || val === undefined) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '[]' ? '' : trimmed;
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  return '';
}

export function cleanOptionalStr(val: unknown): string | undefined {
  const s = cleanStr(val);
  return s ? s : undefined;
}

export function cleanOptionalNum(val: unknown): number | undefined {
  const s = cleanStr(val);
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** 边界 #5：温度清洗为纯整数摄氏度 */
export function cleanIntTemp(val: unknown, fallback = 20): number {
  const s = cleanStr(val).replace(/°C|℃|°/gi, '').trim();
  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function isValidCoord(loc?: Location | null): loc is Location {
  if (!loc) return false;
  return (
    Number.isFinite(loc.lng) &&
    Number.isFinite(loc.lat) &&
    Math.abs(loc.lng) <= 180 &&
    Number.isFinite(loc.lat) &&
    Math.abs(loc.lat) <= 90 &&
    !(Math.abs(loc.lng) < 0.001 && Math.abs(loc.lat) < 0.001)
  );
}

/** 解析高德 "118.583551,24.913672" 经纬度字符串 */
export function parseLngLatPair(raw: unknown): Location | null {
  const s = cleanStr(raw);
  if (!s) return null;
  const parts = s.split(',');
  if (parts.length < 2) return null;
  const lng = Number(parts[0]);
  const lat = Number(parts[1]);
  const loc = { lng, lat };
  return isValidCoord(loc) ? loc : null;
}

/**
 * 边界 #7：解析多个路段 polyline 字符串，合并去重并对超长折线做首尾锁定的道格拉斯-普克保形抽稀
 */
export function parseAndSimplifyPolyline(
  polylineStrings: string[],
  maxPoints = 360
): Location[] {
  const pts: Location[] = [];

  for (const chunk of polylineStrings) {
    if (!chunk) continue;
    for (const pair of chunk.split(';')) {
      const loc = parseLngLatPair(pair);
      if (!loc) continue;
      const prev = pts[pts.length - 1];
      if (
        !prev ||
        Math.abs(prev.lng - loc.lng) > 1e-6 ||
        Math.abs(prev.lat - loc.lat) > 1e-6
      ) {
        pts.push(loc);
      }
    }
  }

  return simplifyLocationsWithCap(pts, maxPoints);
}

/** 对已解析的 Location[] 合并相邻重复点并执行保形抽稀（用于枢纽两段式折线无缝拼接） */
export function simplifyLocationsWithCap(
  rawPts: Location[],
  maxPoints = 380
): Location[] {
  const pts: Location[] = [];
  for (const loc of rawPts) {
    if (!isValidCoord(loc)) continue;
    const prev = pts[pts.length - 1];
    if (
      !prev ||
      Math.abs(prev.lng - loc.lng) > 1e-6 ||
      Math.abs(prev.lat - loc.lat) > 1e-6
    ) {
      pts.push(loc);
    }
  }

  if (pts.length <= maxPoints) {
    return pts;
  }
  return simplifyDouglasPeuckerWithCap(pts, maxPoints);
}

function perpendicularDistSq(p: Location, a: Location, b: Location): number {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  if (dx === 0 && dy === 0) {
    const px = p.lng - a.lng;
    const py = p.lat - a.lat;
    return px * px + py * py;
  }
  const t = Math.max(
    0,
    Math.min(1, ((p.lng - a.lng) * dx + (p.lat - a.lat) * dy) / (dx * dx + dy * dy))
  );
  const projLng = a.lng + t * dx;
  const projLat = a.lat + t * dy;
  const ex = p.lng - projLng;
  const ey = p.lat - projLat;
  return ex * ex + ey * ey;
}

function douglasPeucker(pts: Location[], epsilonSq: number): Location[] {
  if (pts.length <= 2) return pts;
  let maxDistSq = 0;
  let index = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];

  for (let i = 1; i < pts.length - 1; i++) {
    const dSq = perpendicularDistSq(pts[i], first, last);
    if (dSq > maxDistSq) {
      maxDistSq = dSq;
      index = i;
    }
  }

  if (maxDistSq > epsilonSq) {
    const left = douglasPeucker(pts.slice(0, index + 1), epsilonSq);
    const right = douglasPeucker(pts.slice(index), epsilonSq);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function simplifyDouglasPeuckerWithCap(pts: Location[], maxPoints: number): Location[] {
  let eps = 0.00003;
  let current = pts;
  for (let iter = 0; iter < 8 && current.length > maxPoints; iter++) {
    current = douglasPeucker(pts, eps * eps);
    eps *= 2.2;
  }
  if (current.length <= maxPoints) return current;

  const sampled: Location[] = [current[0]];
  const step = (current.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    sampled.push(current[Math.round(i * step)]);
  }
  sampled.push(current[current.length - 1]);
  return sampled;
}
