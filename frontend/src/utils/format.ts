import type { MealType, TransportMode } from '@/types/protocol';

/** 边界 #7：多日路线高对比度专属配色板（按 day_index 循环取色） */
export const DAY_PALETTE = [
  { main: '#2563eb', light: '#dbeafe', text: '#1d4ed8', name: '靛蓝' }, // Day 1
  { main: '#ea580c', light: '#ffedd5', text: '#c2410c', name: '琥珀橙' }, // Day 2
  { main: '#059669', light: '#d1fae5', text: '#047857', name: '翡翠绿' }, // Day 3
  { main: '#7c3aed', light: '#ede9fe', text: '#6d28d9', name: '紫罗兰' }, // Day 4
  { main: '#db2777', light: '#fce7f3', text: '#be185d', name: '玫红' }, // Day 5
  { main: '#0891b2', light: '#cffafe', text: '#0e7490', name: '青碧' }, // Day 6
] as const;

export function getDayColor(dayIndex: number) {
  const safeIdx = Math.max(0, (dayIndex - 1) % DAY_PALETTE.length);
  return DAY_PALETTE[safeIdx];
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '约 1 分钟';
  const totalMins = Math.max(1, Math.round(seconds / 60));
  if (totalMins < 60) return `${totalMins} 分钟`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hours} 小时 ${mins} 分` : `${hours} 小时`;
}

export function formatTransportLabel(mode: TransportMode): string {
  switch (mode) {
    case 'walking':
      return '步行漫游';
    case 'subway':
      return '地铁优先';
    case 'bus':
      return '纯公交';
    case 'transit':
      return '公共交通';
    case 'driving':
    default:
      return '打车/自驾';
  }
}

export function formatMealLabel(type?: MealType): string {
  switch (type) {
    case 'breakfast':
      return '早餐';
    case 'lunch':
      return '午餐';
    case 'dinner':
      return '晚餐';
    case 'snack':
      return '小吃/茶歇';
    default:
      return '餐饮';
  }
}

/** 边界 #18：日期与 1~14 天跨度双向合法计算 */
export const MIN_TRAVEL_DAYS = 1;
export const MAX_TRAVEL_DAYS = 14;

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDate(dateStr: string, offsetDays: number): string {
  const dt = new Date(`${dateStr}T00:00:00`);
  const base = Number.isNaN(dt.getTime()) ? new Date() : dt;
  base.setDate(base.getDate() + offsetDays);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function clampTravelDays(days: number): number {
  if (!Number.isFinite(days)) return 2;
  return Math.min(MAX_TRAVEL_DAYS, Math.max(MIN_TRAVEL_DAYS, Math.round(days)));
}

export function diffTravelDays(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00`).getTime();
  const e = new Date(`${endDate}T00:00:00`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return 2;
  const raw = Math.round((e - s) / 86_400_000) + 1;
  return clampTravelDays(raw);
}

/** 边界 #13：高德图片裂图/无图时的本地渐变 SVG Data URI 兜底 */
export function makeFallbackCoverSvg(title: string, seed = 0): string {
  const gradients = [
    ['#2563eb', '#0ea5e9'],
    ['#ea580c', '#f59e0b'],
    ['#059669', '#14b8a6'],
    ['#7c3aed', '#ec4899'],
  ];
  const [c1, c2] = gradients[Math.abs(seed) % gradients.length];
  const label = (title || '景点').slice(0, 8).replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="320" height="200" fill="url(#g)"/><text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-size="20" font-weight="600">${label}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
