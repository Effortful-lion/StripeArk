import type { Location, TransportMode } from '@/types/protocol';

/**
 * 边界 #3：严格校验 GCJ-02 经纬度合法性，排除 NaN、越界及 (0, 0) 几内亚湾零值异常坐标
 */
export function isValidGcj02(loc?: Location | null): loc is Location {
  if (!loc) return false;
  const { lng, lat } = loc;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  if (Math.abs(lng) > 180 || Math.abs(lat) > 90) return false;
  if (Math.abs(lng) < 0.001 && Math.abs(lat) < 0.001) return false;
  return true;
}

/**
 * 计算两点间球面直线距离（米），用于同坐标重叠检测（<15m）与路线降级直线估算
 */
export function estimateDistanceMeters(a: Location, b: Location): number {
  if (!isValidGcj02(a) || !isValidGcj02(b)) return 0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** 生成高德官方单点标注唤起链接（PC 跳网页版，手机唤起高德 App） */
export function buildAmapMarkerUri(loc: Location, name: string): string {
  if (!isValidGcj02(loc)) {
    return `https://uri.amap.com/search?keyword=${encodeURIComponent(name)}`;
  }
  return `https://uri.amap.com/marker?position=${loc.lng},${loc.lat}&name=${encodeURIComponent(
    name
  )}&coordinate=gaode&callnative=1`;
}

/** 生成高德官方两点导航唤起链接 */
export function buildAmapNavigationUri(
  from: Location,
  fromName: string,
  to: Location,
  toName: string,
  mode: TransportMode
): string {
  if (!isValidGcj02(from) || !isValidGcj02(to)) {
    return buildAmapMarkerUri(to, toName);
  }
  const amapMode =
    mode === 'walking'
      ? 'walk'
      : mode === 'subway' || mode === 'bus' || mode === 'transit'
        ? 'bus'
        : 'car';
  return `https://uri.amap.com/navigation?from=${from.lng},${from.lat},${encodeURIComponent(
    fromName
  )}&to=${to.lng},${to.lat},${encodeURIComponent(
    toName
  )}&mode=${amapMode}&policy=1&coordinate=gaode&callnative=1`;
}

/**
 * 站点一键导航：只传终点（不传 from）→ 高德默认以用户当前位置为起点；
 * 手机唤起高德 App 导航，PC 打开高德网页版路线规划（callnative=1）
 */
export function buildAmapNavigationToUri(
  to: Location,
  toName: string,
  mode: TransportMode = 'driving'
): string {
  if (!isValidGcj02(to)) {
    return `https://uri.amap.com/search?keyword=${encodeURIComponent(toName)}`;
  }
  const amapMode =
    mode === 'walking'
      ? 'walk'
      : mode === 'subway' || mode === 'bus' || mode === 'transit'
        ? 'bus'
        : 'car';
  return `https://uri.amap.com/navigation?to=${to.lng},${to.lat},${encodeURIComponent(
    toName
  )}&mode=${amapMode}&policy=1&coordinate=gaode&callnative=1`;
}
