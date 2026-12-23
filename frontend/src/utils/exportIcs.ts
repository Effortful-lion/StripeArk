import type { DayPlan, StopItem, TripPlan } from '@/types/protocol';

/** 导出 iCalendar (.ics)：把行程每天各站点的建议时间写入手机日历，可一键导入 */

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function escapeIcsText(s: string): string {
  return (s || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** 按 RFC5545 折行（每行 ≤74 字符加 CRLF+空格） */
function foldLine(line: string): string {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  let cur = line;
  while (cur.length > 74) {
    parts.push(cur.slice(0, 74));
    cur = cur.slice(74);
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

function fmtLocal(date: string, minutesOfDay: number): string {
  const d = new Date(`${date}T00:00:00`);
  const base = new Date(d.getTime() + minutesOfDay * 60000);
  const y = base.getFullYear();
  const mo = pad2(base.getMonth() + 1);
  const da = pad2(base.getDate());
  const h = pad2(base.getHours());
  const mi = pad2(base.getMinutes());
  return `${y}${mo}${da}T${h}${mi}00`;
}

function parseHm(hm?: string): number | null {
  if (!hm) return null;
  const m = hm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(mi)) return null;
  return h * 60 + mi;
}

function addDaysStr(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

interface StopEvent {
  start: string;
  end: string;
  title: string;
  location: string;
  desc: string;
  uid: string;
}

function eventsForDay(plan: TripPlan, day: DayPlan): StopEvent[] {
  const out: StopEvent[] = [];
  const stops: StopItem[] = day.stops || [];
  // 计算每站开始时间（缺失 start_time 时从 09:00 顺延）
  let cursor: number | null = null;
  for (let i = 0; i < stops.length; i += 1) {
    const s = stops[i];
    const parsedStart = parseHm(s.start_time);
    const startMin: number = parsedStart !== null ? parsedStart : cursor !== null ? cursor : 9 * 60;
    const dur: number = Math.max(15, Number.isFinite(s.visit_duration) ? s.visit_duration : 60);
    const endMin: number = startMin + dur;
    cursor = endMin;
    const tag = s.kind === 'meal' ? '（用餐）' : '';
    const descParts: string[] = [];
    if (s.address) descParts.push(`地址：${s.address}`);
    if (s.description) descParts.push(s.description);
    if (s.cost != null) descParts.push(`费用：¥${s.cost}`);
    out.push({
      start: fmtLocal(day.date, startMin),
      end: fmtLocal(day.date, endMin),
      title: `${s.name}${tag}`,
      location: s.address || '',
      desc: descParts.join('\n'),
      uid: `${plan.plan_id}-d${day.day_index}-s${i}@xingji-trip`,
    });
  }
  return out;
}

export function buildTripPlanIcs(plan: TripPlan): string {
  const lines: string[] = [];
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;

  const push = (s: string) => lines.push(foldLine(s));

  push('BEGIN:VCALENDAR');
  push('VERSION:2.0');
  push('PRODID:-//Xingji Trip Planner//CN');
  push('CALSCALE:GREGORIAN');
  push('METHOD:PUBLISH');
  push(`X-WR-CALNAME:${escapeIcsText(`行迹 · ${plan.city} ${plan.travel_days}天行程`)}`);

  for (const day of plan.days) {
    // 当天概要（全天事件）
    const dayDesc = [day.description || '', day.hotel ? `住宿：${day.hotel.name}` : ''].filter(Boolean).join('\n');
    push('BEGIN:VEVENT');
    push(`UID:${plan.plan_id}-d${day.day_index}-day@xingji-trip`);
    push(`DTSTAMP:${stamp}`);
    push(`DTSTART;VALUE=DATE:${day.date.replace(/-/g, '')}`);
    push(`DTEND;VALUE=DATE:${addDaysStr(day.date, 1).replace(/-/g, '')}`);
    push(`SUMMARY:${escapeIcsText(`Day ${day.day_index} · ${plan.city}（${day.stops.length}站）`)}`);
    if (dayDesc) push(`DESCRIPTION:${escapeIcsText(dayDesc)}`);
    push('END:VEVENT');

    // 每个站点一个带时间的事件
    for (const ev of eventsForDay(plan, day)) {
      push('BEGIN:VEVENT');
      push(`UID:${ev.uid}`);
      push(`DTSTAMP:${stamp}`);
      push(`DTSTART:${ev.start}`);
      push(`DTEND:${ev.end}`);
      push(`SUMMARY:${escapeIcsText(ev.title)}`);
      if (ev.location) push(`LOCATION:${escapeIcsText(ev.location)}`);
      if (ev.desc) push(`DESCRIPTION:${escapeIcsText(ev.desc)}`);
      push('BEGIN:VALARM');
      push('ACTION:DISPLAY');
      push('TRIGGER:-PT20M');
      push(`DESCRIPTION:${escapeIcsText(`${ev.title} 即将开始`)}`);
      push('END:VALARM');
      push('END:VEVENT');
    }
  }

  push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function exportTripPlanIcs(plan: TripPlan): void {
  const ics = buildTripPlanIcs(plan);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `行迹-${plan.city}-${plan.travel_days}天行程.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
