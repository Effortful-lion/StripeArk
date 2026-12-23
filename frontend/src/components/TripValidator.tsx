import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, ShieldAlert } from 'lucide-react';
import type { TripPlan } from '@/types/protocol';
import { useChatStore } from '@/stores/chatStore';
import { useTripStore } from '@/stores/tripStore';

export interface TripWarning {
  id: string;
  level: 'warn' | 'info';
  title: string;
  detail: string;
}

const MUSEUM_KEYWORDS = ['博物馆', '纪念馆', '博物院'];

function parseHm(hm?: string): number | null {
  if (!hm) return null;
  const m = hm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  return h * 60 + min;
}

function isMonday(dateStr: string): boolean {
  const dt = new Date(`${dateStr}T00:00:00`);
  return !Number.isNaN(dt.getTime()) && dt.getDay() === 1;
}

/** 行程智能校验：闭馆日 / 单段通勤过长 / 同日多馆 / 时间重叠（纯前端规则校验） */
export function validateTripPlan(plan: TripPlan): TripWarning[] {
  const warnings: TripWarning[] = [];
  const weatherByDate = new Map((plan.weather_info ?? []).map((w) => [w.date, w]));

  for (const day of plan.days) {
    const dayLabel = `第 ${day.day_index} 天（${day.date}）`;
    const stops = day.stops;

    // 1) 单段通勤 > 60 分钟
    for (const seg of day.route_segments || []) {
      if (seg.distance === 0 && seg.duration === 0) continue;
      if (seg.duration > 3600) {
        const from = stops[seg.from_index]?.name ?? `站点${seg.from_index + 1}`;
        const to = stops[seg.to_index]?.name ?? `站点${seg.to_index + 1}`;
        const mins = Math.round(seg.duration / 60);
        warnings.push({
          id: `long-commute-${day.day_index}-${seg.from_index}`,
          level: 'warn',
          title: `${dayLabel}通勤较长`,
          detail: `「${from}」→「${to}」约 ${mins} 分钟，超过 60 分钟，可考虑调整顺序或换交通方式。`,
        });
      }
    }

    // 2) 同一天多个博物馆（同类大馆）
    const museums = stops.filter(
      (s) => s.kind === 'attraction' && MUSEUM_KEYWORDS.some((k) => s.name.includes(k))
    );
    if (museums.length >= 2) {
      warnings.push({
        id: `multi-museum-${day.day_index}`,
        level: 'info',
        title: `${dayLabel}安排了 ${museums.length} 个博物馆/纪念馆`,
        detail: `「${museums.map((m) => m.name).join('」「')}」同一天参观容易疲劳，可考虑分散到不同天。`,
      });
    }

    // 3) 周一 + 博物馆 → 常见闭馆日提醒
    if (isMonday(day.date)) {
      for (const s of museums) {
        warnings.push({
          id: `monday-museum-${day.day_index}-${s.id}`,
          level: 'warn',
          title: `周一参观「${s.name}」请核实开放`,
          detail: '国内多数博物馆/纪念馆周一闭馆，出发前请确认当日开放时间，避免白跑。',
        });
      }
    }

    // 4) 时间重叠：start_time + visit_duration > 下一站 start_time
    const timed = stops
      .map((s, i) => ({ stop: s, start: parseHm(s.start_time), idx: i }))
      .filter((x) => x.start !== null) as { stop: (typeof stops)[number]; start: number; idx: number }[];
    for (let i = 0; i < timed.length - 1; i++) {
      const cur = timed[i];
      const next = timed[i + 1];
      const endMin = cur.start + Math.max(0, cur.stop.visit_duration || 0);
      if (endMin > next.start) {
        warnings.push({
          id: `overlap-${day.day_index}-${cur.idx}`,
          level: 'warn',
          title: `${dayLabel}时间可能重叠`,
          detail: `「${cur.stop.name}」停留 ${cur.stop.visit_duration} 分钟（${cur.stop.start_time} 起）会超过下一站「${next.stop.name}」的建议到达时间 ${next.stop.start_time}。`,
        });
      }
    }

    // 5) 当天有雨：提醒带伞，并可一键改用室内行程
    const w = weatherByDate.get(day.date);
    if (w && /雨|雪|雷/.test(`${w.day_weather ?? ''}${w.night_weather ?? ''}`)) {
      warnings.push({
        id: `rain-${day.day_index}`,
        level: 'info',
        title: `${dayLabel}有雨（${w.day_weather}/${w.night_weather}）`,
        detail: `记得带伞；若户外景点偏多，可一键改成以室内活动为主的行程。`,
      });
    }
  }

  return warnings;
}

export const TripValidator: React.FC<{ plan: TripPlan }> = ({ plan }) => {
  const [expanded, setExpanded] = useState(false);
  const warnings = useMemo(() => validateTripPlan(plan), [plan]);
  if (warnings.length === 0) return null;

  const warnCount = warnings.filter((w) => w.level === 'warn').length;
  // 有雨这类可一键处理的提醒排在前面，保证折叠状态下也能看到
  const orderedWarnings = [...warnings].sort(
    (a, b) => Number(b.id.startsWith('rain-')) - Number(a.id.startsWith('rain-'))
  );
  const visible = expanded ? orderedWarnings : orderedWarnings.slice(0, 2);
  const hasMore = orderedWarnings.length > visible.length;

  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3 text-xs no-print">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-amber-800">
          <ShieldAlert className="w-4 h-4 text-amber-600" />
          <span>行程小助手提醒（{warnings.length} 条，其中需注意 {warnCount} 条）</span>
        </div>
        {warnings.length > 2 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 hover:text-amber-900"
          >
            {expanded ? '收起' : `展开全部 ${warnings.length} 条`}
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        )}
      </div>
      <ul className="mt-2 space-y-1.5">
        {visible.map((w) => {
          const isRain = w.id.startsWith('rain-');
          const dayIndex = isRain ? Number(w.id.slice('rain-'.length)) : 0;
          return (
            <li key={w.id} className="flex items-start gap-1.5 text-amber-900/90 leading-relaxed">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <span className="font-semibold">{w.title}</span>
                <span className="text-amber-800/80">：{w.detail}</span>
                {isRain && (
                  <button
                    type="button"
                    onClick={() => {
                      const st = useTripStore.getState();
                      if (!st.tripPlan) return;
                      const day = st.tripPlan.days.find((d) => d.day_index === dayIndex);
                      const msg = `第 ${dayIndex} 天${day ? `（${day.date}）` : ''}有雨，请把第 ${dayIndex} 天改成以室内活动为主的行程（如博物馆、美术馆、室内街区），保留三餐和交通方式安排。`;
                      void useChatStore.getState().sendMessage(msg);
                    }}
                    className="ml-2 inline-flex items-center px-2 py-0.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold"
                  >
                    一键改室内
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {hasMore && (
        <div className="mt-1 text-[11px] text-amber-700/80">还有 {warnings.length - visible.length} 条未展开…</div>
      )}
    </section>
  );
};
