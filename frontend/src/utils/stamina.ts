import type {
  DayPlan,
  RouteSegment,
  StopItem,
  TripPace,
} from '@/types/protocol';

const PUBLIC_MUSEUM_RE =
  /(博物院|博物馆|纪念馆|美术馆|科技馆|规划馆|艺术馆|陈列馆|考古)/;
const COMMERCIAL_EXEMPT_MUSEUM_RE =
  /(失恋|星空|错觉|幻觉|蜡像|巧克力|啤酒|泰迪|猫|狗|3D|奇幻)/i;

export interface DayStaminaMetrics {
  /** 0 ~ 100 综合体力消耗评分 */
  score: number;
  /** 预估全天步行步数（按 100 步取整） */
  estimatedSteps: number;
  /** 预估全天总步行距离（公里，保留 1 位小数） */
  walkKm: string;
  /** 公共交通换乘次数 */
  transferCount: number;
  /** 总在途通勤分钟数 */
  transitMinutes: number;
  /** 强度分级 */
  level: TripPace;
  /** 直观标签 */
  label: string;
  /** Tailwind 徽章样式 */
  badgeCls: string;
}

/**
 * 基于当日真实高德路网折线分段与各站停留时长，零延迟计算全天体力消耗指数与预估步数
 */
export function computeDayStamina(day: DayPlan): DayStaminaMetrics {
  let routeWalkMeters = 0;
  let transferCount = 0;
  let transitSeconds = 0;

  for (const seg of day.route_segments ?? []) {
    transitSeconds += Number.isFinite(seg.duration) ? Math.max(0, seg.duration) : 0;

    if (seg.mode === 'walking') {
      routeWalkMeters += Number.isFinite(seg.distance) ? Math.max(0, seg.distance) : 0;
      continue;
    }

    const steps = seg.steps ?? [];
    if (steps.length > 0) {
      let publicHopCount = 0;
      for (const st of steps) {
        if (st.kind === 'walk') {
          routeWalkMeters += Number.isFinite(st.distance) ? Math.max(0, st.distance!) : 260;
        } else if (st.kind === 'subway' || st.kind === 'bus' || st.kind === 'railway') {
          publicHopCount += 1;
        }
      }
      if (publicHopCount > 0) {
        transferCount += publicHopCount;
      }
    } else if (seg.mode === 'subway' || seg.mode === 'bus' || seg.mode === 'transit') {
      routeWalkMeters += 450;
      transferCount += 1;
    } else {
      // 打车/自驾上下车停车场短距步行
      routeWalkMeters += 130;
    }
  }

  let venueWalkMeters = 0;
  for (const stop of day.stops) {
    const mins = Math.max(15, stop.visit_duration || 60);
    if (stop.kind === 'meal') {
      venueWalkMeters += mins * 5;
    } else if (stop.is_indoor) {
      venueWalkMeters += mins * 25;
    } else {
      venueWalkMeters += mins * 36;
    }
  }

  const totalWalkMeters = routeWalkMeters + venueWalkMeters;
  const rawSteps = totalWalkMeters / 0.72;
  const estimatedSteps = Math.max(800, Math.round(rawSteps / 100) * 100);
  const transitMinutes = Math.round(transitSeconds / 60);

  const rawScore =
    estimatedSteps / 260 +
    transferCount * 4.5 +
    Math.max(0, transitMinutes - 50) * 0.25;
  const score = Math.max(12, Math.min(99, Math.round(rawScore)));

  if (score < 48) {
    return {
      score,
      estimatedSteps,
      walkKm: (totalWalkMeters / 1000).toFixed(1),
      transferCount,
      transitMinutes,
      level: 'relaxed',
      label: '轻松漫游',
      badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (score < 74) {
    return {
      score,
      estimatedSteps,
      walkKm: (totalWalkMeters / 1000).toFixed(1),
      transferCount,
      transitMinutes,
      level: 'balanced',
      label: '充实均衡',
      badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    score,
    estimatedSteps,
    walkKm: (totalWalkMeters / 1000).toFixed(1),
    transferCount,
    transitMinutes,
    level: 'intensive',
    label: '特种兵拉练',
    badgeCls: 'bg-rose-50 text-rose-700 border-rose-200',
  };
}

function getUtcWeekday(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test((dateStr || '').trim())) return null;
  const [y, m, d] = dateStr.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt.getUTCDay();
}

function fmtHm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function parseClientOpenWindow(stop: StopItem): {
  isAllDay: boolean;
  openMin: number;
  closeMin: number;
  lastEntryMin?: number;
  closedOnMonday: boolean;
  rawLabel: string;
} {
  const raw = (stop.open_time || '').trim();
  const combined = `${stop.name};${stop.description}`;
  const noCloseMon = /(周一不闭馆|全年无休|无休|每天开放)/.test(raw);
  const explicitMon =
    !noCloseMon && /周一\s*(?:闭馆|不开放|休息|停业)/.test(raw);
  const implicitMon =
    !noCloseMon &&
    !/(周一至周日|周一-周日|每天)/.test(raw) &&
    PUBLIC_MUSEUM_RE.test(combined) &&
    !COMMERCIAL_EXEMPT_MUSEUM_RE.test(stop.name);
  const closedOnMonday = explicitMon || implicitMon;

  if (!raw || /(全天|24小时|00:00\s*[-~至–—]\s*24:00)/.test(raw)) {
    if (
      !raw &&
      PUBLIC_MUSEUM_RE.test(combined) &&
      !COMMERCIAL_EXEMPT_MUSEUM_RE.test(stop.name)
    ) {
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
  const entryMatch = raw.match(
    /(\d{1,2})[:：](\d{2})\s*(?:停止(?:入园|入场|入馆|售票|检票)|最晚入园)/
  );
  if (entryMatch) {
    lastEntryMin = Number(entryMatch[1]) * 60 + Number(entryMatch[2]);
  }

  const spanRegex =
    /(\d{1,2})[:：](\d{2})\s*[-~至–—]\s*(\d{1,2})[:：](\d{2})/g;
  const spans: Array<{ open: number; close: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = spanRegex.exec(raw)) !== null) {
    const open = Number(m[1]) * 60 + Number(m[2]);
    let close = Number(m[3]) * 60 + Number(m[4]);
    if (close <= open) close += 24 * 60;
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

  const openMin = Math.min(...spans.map((s) => s.open));
  const closeMin = Math.max(...spans.map((s) => s.close));
  return {
    isAllDay: openMin === 0 && closeMin >= 24 * 60,
    openMin,
    closeMin,
    lastEntryMin,
    closedOnMonday,
    rawLabel: raw.length > 26 ? `${raw.slice(0, 26)}...` : raw,
  };
}

/**
 * 前端在调序、切换交通方式、热切 Plan B 或切换节奏滑块后，实时按最新路网耗时刷新每站到达时间与闭馆预警
 */
export function recomputeFrontendStopTimes(
  stops: StopItem[],
  routeSegments: RouteSegment[],
  dateStr: string,
  pace: TripPace = 'balanced'
): StopItem[] {
  if (stops.length === 0) return [];
  const isMonday = getUtcWeekday(dateStr) === 1;
  const baseStart =
    pace === 'relaxed' ? 9 * 60 + 30 : pace === 'intensive' ? 8 * 60 : 9 * 60;
  let cursorMin =
    stops[0]?.kind === 'meal' && stops[0]?.meal_type === 'breakfast'
      ? Math.max(7 * 60 + 30, baseStart - 30)
      : baseStart;

  const out: StopItem[] = [];

  for (let i = 0; i < stops.length; i++) {
    const stop = { ...stops[i] };
    const warnings: string[] = [];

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

    if (stop.kind === 'attraction') {
      const win = parseClientOpenWindow(stop);
      if (isMonday && win.closedOnMonday) {
        warnings.push('周一例行闭馆风险：建议与相邻日期对调或一键切室内/街区备选');
      }
      if (!win.isAllDay) {
        if (cursorMin < win.openMin) {
          if (win.openMin - cursorMin <= 45) {
            cursorMin = win.openMin;
          } else {
            warnings.push(
              `预计 ${fmtHm(cursorMin)} 抵达，早于 ${fmtHm(win.openMin)} 开放时间`
            );
          }
        }
        const cutoffMin =
          win.lastEntryMin ??
          win.closeMin - Math.min(45, Math.max(20, Math.round(stop.visit_duration * 0.35)));
        if (cursorMin > cutoffMin) {
          warnings.push(
            `预计 ${fmtHm(cursorMin)} 抵达，可能晚于 ${fmtHm(
              cutoffMin
            )} 最晚入场时间（${win.rawLabel}）`
          );
        } else if (cursorMin + stop.visit_duration > win.closeMin + 15) {
          warnings.push(
            `游览结束约 ${fmtHm(
              cursorMin + stop.visit_duration
            )}，超出 ${fmtHm(win.closeMin)} 闭馆时间，建议缩短停留或上移`
          );
        }
      }
    }

    stop.start_time = fmtHm(cursorMin);
    stop.time_warning = warnings.length > 0 ? warnings.join('；') : undefined;
    out.push(stop);

    if (i < stops.length - 1) {
      const seg =
        routeSegments.find((s) => s.from_index === i && s.to_index === i + 1) ??
        routeSegments[i];
      const travelMins = seg ? Math.max(3, Math.ceil(seg.duration / 60)) : 20;
      const bufferMins = pace === 'relaxed' ? 15 : pace === 'intensive' ? 5 : 10;
      cursorMin += (stop.visit_duration || 60) + travelMins + bufferMins;
    }
  }

  return out;
}
