import type { TripPlan } from '@/types/protocol';
import {
  formatDistance,
  formatDuration,
  formatMealLabel,
  formatTransportLabel,
} from '@/utils/format';
import { buildAmapMarkerUri, isValidGcj02 } from '@/utils/geo';

export function buildTripMarkdown(plan: TripPlan): string {
  const lines: string[] = [];
  lines.push(`# ${plan.city} ${plan.travel_days} 日旅行路线攻略`);
  lines.push('');
  lines.push(`- **出行日期**：${plan.start_date} 至 ${plan.end_date}（共 ${plan.travel_days} 天）`);
  lines.push(
    `- **预估总预算**：¥${plan.budget.total}（门票 ¥${plan.budget.total_attractions} / 住宿 ¥${plan.budget.total_hotels} / 餐饮 ¥${plan.budget.total_meals} / 交通 ¥${plan.budget.total_transportation}）`
  );
  if (plan.overall_suggestions) {
    lines.push(`- **出行建议**：${plan.overall_suggestions}`);
  }
  lines.push('');

  if (plan.weather_info.length > 0) {
    lines.push('## 天气参考');
    for (const w of plan.weather_info) {
      lines.push(
        `- **${w.date}**：白天 ${w.day_weather} ${w.day_temp}°C / 夜间 ${w.night_weather} ${w.night_temp}°C（${w.wind_direction} ${w.wind_power}）`
      );
    }
    lines.push('');
  }

  for (const day of plan.days) {
    lines.push(
      `## Day ${day.day_index}（${day.date}）· ${day.description} [${formatTransportLabel(
        day.transportation
      )}]`
    );
    if (day.hotel) {
      lines.push(
        `- 🏨 **当晚住宿**：${day.hotel.name}（${day.hotel.address} · 约 ¥${day.hotel.price_per_night}/晚）`
      );
    }
    lines.push('');

    day.stops.forEach((stop, idx) => {
      const badge =
        stop.kind === 'meal' ? `🍜 ${formatMealLabel(stop.meal_type)}` : '📍 景点';
      const timeStr = stop.start_time ? `${stop.start_time} ` : '';
      const navLink = isValidGcj02(stop.location)
        ? ` · [高德导航](${buildAmapMarkerUri(stop.location, stop.name)})`
        : '';
      lines.push(
        `### ${idx + 1}. ${timeStr}${stop.name}（${badge} · 停留 ${stop.visit_duration} 分钟 · ¥${stop.cost}）`
      );
      lines.push(`- 地址：${stop.address}${navLink}`);
      if (stop.description) {
        lines.push(`- 看点/推荐：${stop.description}`);
      }

      const seg = day.route_segments?.find(
        (s) => s.from_index === idx && s.to_index === idx + 1
      );
      if (seg && idx < day.stops.length - 1) {
        const stepChain =
          seg.steps && seg.steps.length > 0
            ? seg.steps
                .map((st) => {
                  const stopsNote =
                    st.from_stop || st.to_stop
                      ? ` [${st.from_stop || ''}${st.to_stop ? ` → ${st.to_stop}` : ''}${
                          st.stop_count ? ` · ${st.stop_count}站` : ''
                        }]`
                      : '';
                  return `${st.label}${stopsNote}`;
                })
                .join(' → ')
            : seg.instruction || '';
        lines.push(
          `  > 🧭 前往下一站：${formatDistance(seg.distance)}，约 ${formatDuration(
            seg.duration
          )}${stepChain ? `（${stepChain}）` : ''}`
        );
        if (seg.fallback_reason) {
          lines.push(`  > ⚠️ 路线跳转提示：${seg.fallback_reason}`);
        }
      }
      lines.push('');
    });
  }

  return lines.join('\n');
}

export async function copyTripMarkdown(plan: TripPlan): Promise<boolean> {
  const md = buildTripMarkdown(plan);
  try {
    await navigator.clipboard.writeText(md);
    return true;
  } catch {
    // 剪贴板 API 不可用（非安全上下文 / 权限受限）时，退回传统复制命令
    try {
      const ta = document.createElement('textarea');
      ta.value = md;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function downloadTripMarkdown(plan: TripPlan): void {
  const md = buildTripMarkdown(plan);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${plan.city}_${plan.travel_days}日旅行攻略.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
