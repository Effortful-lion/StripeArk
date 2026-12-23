import type {
  RouteSegment,
  StopItem,
  TripPace,
} from '../../../shared/protocol.ts';
import { haversineMeters } from './tspOptimizer.ts';

const INDOOR_VENUE_RE =
  /(博物|美术|展览|科技馆|纪念馆|规划馆|艺术馆|天文馆|海洋馆|水族馆|海底世界|非遗|文化馆|图书馆|书店|书局|茶馆|茶楼|茶室|咖啡|剧院|剧场|演艺|音乐厅|电影|温泉|商场|购物中心|百货|综合市场|故居|陈列馆)/;

const OUTDOOR_OVERRIDE_RE =
  /(遗址公园|森林公园|湿地公园|国家公园|植物园|动物园|野生动物|步行街|古镇|古村|风景区|索道|游船|山|峰|湖|海滩|海滨|湾|峡谷|瀑布|草原|沙漠|岛)/;

const PUBLIC_MUSEUM_RE =
  /(博物院|博物馆|纪念馆|美术馆|科技馆|规划馆|艺术馆|陈列馆|考古)/;

const COMMERCIAL_EXEMPT_MUSEUM_RE =
  /(失恋|星空|错觉|幻觉|蜡像|巧克力|啤酒|泰迪|猫|狗|3D|奇幻)/i;

export interface ParsedOpenWindow {
  isAllDay: boolean;
  openMin: number;
  closeMin: number;
  lastEntryMin?: number;
  closedOnMonday: boolean;
  rawLabel: string;
}

/**
 * 判定 POI 是否属于雨天/高温友好的室内场馆
 */
export function isIndoorPoi(name: string, category: string): boolean {
  const combined = `${name};${category}`;
  if (OUTDOOR_OVERRIDE_RE.test(name)) return false;
  return INDOOR_VENUE_RE.test(combined);
}

/**
 * 解析 YYYY-MM-DD 对应的星期几（0 = 周日, 1 = 周一 ... 6 = 周六，基于 UTC 防止本地时区偏移）
 */
export function getUtcWeekday(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) return null;
  const [y, m, d] = dateStr.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt.getUTCDay();
}

export function formatMinutesToHm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function parseHmToMinutes(hh: string, mm: string): number {
  const h = Number(hh);
  const m = Number(mm);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

/**
 * 将高德 `open_time / opentime2` 原始字符串与场馆类型归一化为结构化营业时间窗
 */
export function parseOpenWindow(
  name: string,
  category: string,
  rawOpenTime?: string
): ParsedOpenWindow {
  const raw = (rawOpenTime || '').trim();
  const explicitNoCloseMonday = /(周一不闭馆|全年无休|无休|每天开放)/.test(raw);
  const explicitMondayClosed =
    !explicitNoCloseMonday &&
    /周一\s*(?:闭馆|不开放|休息|停业)/.test(raw);
  const implicitMondayClosed =
    !explicitNoCloseMonday &&
    !/(周一至周日|周一-周日|每天)/.test(raw) &&
    PUBLIC_MUSEUM_RE.test(`${name};${category}`) &&
    !COMMERCIAL_EXEMPT_MUSEUM_RE.test(name);

  const closedOnMonday = explicitMondayClosed || implicitMondayClosed;

  if (!raw || /(全天|24小时|00:00\s*[-~至–—]\s*24:00)/.test(raw)) {
    // 对缺省营业时间的公立博物馆给出常见默认时间窗 09:00-17:00（16:30停止入馆）以便拦截排在傍晚的明显冲突
    if (!raw && PUBLIC_MUSEUM_RE.test(`${name};${category}`) && !COMMERCIAL_EXEMPT_MUSEUM_RE.test(name)) {
      return {
        isAllDay: false,
        openMin: 9 * 60,
        closeMin: 17 * 60,
        lastEntryMin: 16 * 60 + 30,
        closedOnMonday,
        rawLabel: '常规 09:00-17:00',
      };
    }
    return {
      isAllDay: true,
      openMin: 0,
      closeMin: 24 * 60,
      closedOnMonday,
      rawLabel: raw || '全天开放',
    };
  }

  let lastEntryMin: number | undefined;
  const stopEntryMatch = raw.match(
    /(\d{1,2})[:：](\d{2})\s*(?:停止(?:入园|入场|入馆|售票|检票)|最晚入园)/
  );
  if (stopEntryMatch) {
    lastEntryMin = parseHmToMinutes(stopEntryMatch[1], stopEntryMatch[2]);
  }

  const spanRegex =
    /(\d{1,2})[:：](\d{2})\s*[-~至–—]\s*(\d{1,2})[:：](\d{2})/g;
  const spans: Array<{ open: number; close: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = spanRegex.exec(raw)) !== null) {
    const open = parseHmToMinutes(match[1], match[2]);
    let close = parseHmToMinutes(match[3], match[4]);
    if (close <= open) {
      close += 24 * 60;
    }
    spans.push({ open, close });
  }

  if (spans.length === 0) {
    return {
      isAllDay: true,
      openMin: 0,
      closeMin: 24 * 60,
      closedOnMonday,
      rawLabel: raw,
    };
  }

  // 若含上午/下午分段（如 08:30-12:00,14:00-17:30）或淡旺季多段，取最早开门与最晚闭馆包络
  const openMin = Math.min(...spans.map((s) => s.open));
  const closeMin = Math.max(...spans.map((s) => s.close));
  const isAllDay = openMin === 0 && closeMin >= 24 * 60;

  return {
    isAllDay,
    openMin,
    closeMin,
    lastEntryMin,
    closedOnMonday,
    rawLabel: raw.length > 28 ? `${raw.slice(0, 28)}...` : raw,
  };
}

function getBaseDepartureMinutes(pace: TripPace = 'balanced', firstStop?: StopItem): number {
  const base =
    pace === 'relaxed' ? 9 * 60 + 30 : pace === 'intensive' ? 8 * 60 : 9 * 60;
  if (firstStop?.kind === 'meal' && firstStop.meal_type === 'breakfast') {
    return Math.max(7 * 60 + 30, base - 30);
  }
  return base;
}

function totalStraightMeters(stops: StopItem[]): number {
  let sum = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    sum += haversineMeters(stops[i].location, stops[i + 1].location);
  }
  return sum;
}

/**
 * 算路前轻量级同日时序纠偏：
 * 若下午排了早闭馆场馆（如 17:00 闭馆的博物馆），而上午排了全天/夜间开放街区（如步行街/江滩），
 * 且对调两者不会导致当日直线总路程恶化超过 35%，自动将早闭馆场馆前移，从源头消除闭馆吃闭门羹。
 */
export function trySwapStopsForTimeWindows(stops: StopItem[]): StopItem[] {
  if (stops.length < 3) return stops;
  const copy = stops.map((s) => ({ ...s }));
  const baseDist = Math.max(1000, totalStraightMeters(copy));

  for (let lateIdx = 1; lateIdx < copy.length; lateIdx++) {
    const lateStop = copy[lateIdx];
    if (lateStop.kind !== 'attraction') continue;
    const lateWin = parseOpenWindow(lateStop.name, lateStop.description, lateStop.open_time);
    if (lateWin.isAllDay || lateWin.closeMin > 18 * 60) continue;

    // 只在预计处于下午后半段（前面累计停留已 >= 180 分钟）时尝试往前换
    const priorVisitSum = copy
      .slice(0, lateIdx)
      .reduce((acc, s) => acc + (s.visit_duration || 60) + 25, 0);
    if (priorVisitSum < 180) continue;

    for (let earlyIdx = 0; earlyIdx < lateIdx; earlyIdx++) {
      const earlyStop = copy[earlyIdx];
      if (earlyStop.kind !== 'attraction') continue;
      const earlyWin = parseOpenWindow(
        earlyStop.name,
        earlyStop.description,
        earlyStop.open_time
      );
      if (!earlyWin.isAllDay && earlyWin.closeMin < 20 * 60 + 30) continue;

      const candidate = [...copy];
      candidate[earlyIdx] = lateStop;
      candidate[lateIdx] = earlyStop;
      if (totalStraightMeters(candidate) <= baseDist * 1.35) {
        return candidate;
      }
    }
  }

  return copy;
}

/**
 * 算路后确定性时间轴顺推与闭馆/晚到风险标注：
 * 基于真实高德 `route_segments[i].duration` 推算每站到达时间 `start_time`，并写入 `time_warning`。
 */
export function recomputeDayTimelineAndWarnings(
  stops: StopItem[],
  routeSegments: RouteSegment[],
  dateStr: string,
  pace: TripPace = 'balanced'
): StopItem[] {
  if (stops.length === 0) return [];
  const weekday = getUtcWeekday(dateStr);
  const isMonday = weekday === 1;

  let cursorMin = getBaseDepartureMinutes(pace, stops[0]);
  const updated: StopItem[] = [];

  for (let i = 0; i < stops.length; i++) {
    const stop = { ...stops[i] };
    const warnings: string[] = [];

    // 正餐时段自然对齐（避免 10:30 吃午饭或 15:40 吃晚饭）
    if (stop.kind === 'meal') {
      if (stop.meal_type === 'lunch' && cursorMin < 11 * 60 + 15 && cursorMin >= 10 * 60 + 20) {
        cursorMin = 11 * 60 + 30;
      } else if (
        stop.meal_type === 'dinner' &&
        cursorMin < 17 * 60 + 15 &&
        cursorMin >= 16 * 60 + 15
      ) {
        cursorMin = 17 * 60 + 30;
      }
    }

    const win =
      stop.kind === 'attraction'
        ? parseOpenWindow(stop.name, stop.description, stop.open_time)
        : null;

    if (win) {
      if (isMonday && win.closedOnMonday) {
        warnings.push('周一例行闭馆风险：建议与相邻非周一日期对调，或一键切换室内/街区备选');
      }

      if (!win.isAllDay) {
        // 早到 <= 45 分钟时自动顺延至开门时刻；早到过多则给出提示
        if (cursorMin < win.openMin) {
          if (win.openMin - cursorMin <= 45) {
            cursorMin = win.openMin;
          } else {
            warnings.push(
              `预计 ${formatMinutesToHm(cursorMin)} 抵达，早于 ${formatMinutesToHm(
                win.openMin
              )} 开放时间`
            );
          }
        }

        const cutoffMin =
          win.lastEntryMin ??
          win.closeMin - Math.min(45, Math.max(20, Math.round(stop.visit_duration * 0.35)));

        if (cursorMin > cutoffMin) {
          warnings.push(
            `预计 ${formatMinutesToHm(cursorMin)} 抵达，可能晚于 ${formatMinutesToHm(
              cutoffMin
            )} 最晚入场时间（${win.rawLabel}）`
          );
        } else if (cursorMin + stop.visit_duration > win.closeMin + 15) {
          warnings.push(
            `游览结束约 ${formatMinutesToHm(
              cursorMin + stop.visit_duration
            )}，超出 ${formatMinutesToHm(win.closeMin)} 闭馆时间，建议缩短停留或前移`
          );
        }
      }
    }

    stop.start_time = formatMinutesToHm(cursorMin);
    stop.time_warning = warnings.length > 0 ? warnings.join('；') : undefined;
    updated.push(stop);

    if (i < stops.length - 1) {
      const seg =
        routeSegments.find((s) => s.from_index === i && s.to_index === i + 1) ??
        routeSegments[i];
      const travelMins = seg
        ? Math.max(3, Math.ceil(seg.duration / 60))
        : 20;
      const bufferMins = pace === 'relaxed' ? 15 : pace === 'intensive' ? 5 : 10;
      cursorMin += (stop.visit_duration || 60) + travelMins + bufferMins;
    }
  }

  return updated;
}
