import type { DayPlan, TripPlan } from '@/types/protocol';
import { formatMealLabel, formatTransportLabel } from './format';

/** 导出「行程长图」PNG：标题 + 天气 + 预算 + 每天站点清单 + 每天路线示意图（纯 canvas 绘制，无外部依赖） */

const W = 1080;
const PAD = 56;
const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",-apple-system,sans-serif';
const INK = '#0f172a';
const INK2 = '#475569';
const INK3 = '#94a3b8';
const BLUE = '#2563eb';
const BG = '#f1f5f9';

interface Ctx extends CanvasRenderingContext2D {}

function wrapText(ctx: Ctx, text: string, maxWidth: number, font: string): string[] {
  ctx.font = font;
  const lines: string[] = [];
  let cur = '';
  for (const ch of text || '') {
    if (ch === '\n') {
      lines.push(cur);
      cur = '';
      continue;
    }
    const next = cur + ch;
    if (ctx.measureText(next).width > maxWidth && cur) {
      lines.push(cur);
      cur = ch;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function dayRoutePoints(day: DayPlan): { lng: number; lat: number }[] {
  const pts: { lng: number; lat: number }[] = [];
  for (const seg of day.route_segments ?? []) {
    for (const p of seg.path ?? []) {
      if (Number.isFinite(p.lng) && Number.isFinite(p.lat)) pts.push(p);
    }
  }
  if (pts.length >= 2) return pts;
  // 无折线时退回站点坐标连线示意
  return day.stops
    .map((s) => s.location)
    .filter((l) => l && Number.isFinite(l.lng) && Number.isFinite(l.lat));
}

function drawDayRouteMini(
  ctx: Ctx,
  day: DayPlan,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  ctx.save();
  roundRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = '#eef2ff';
  ctx.fill();
  ctx.strokeStyle = '#dbe4ff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const pts = dayRoutePoints(day);
  if (pts.length < 2) {
    ctx.fillStyle = INK3;
    ctx.font = `24px ${FONT}`;
    ctx.fillText('该日暂无路线坐标', x + 24, y + h / 2);
    ctx.restore();
    return;
  }
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const p of pts) {
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
  }
  const spanX = Math.max(maxLng - minLng, 1e-6);
  const spanY = Math.max(maxLat - minLat, 1e-6);
  const pad = 26;
  const sx = (w - pad * 2) / spanX;
  const sy = (h - pad * 2) / spanY;
  const s = Math.min(sx, sy);
  const offX = x + pad + (w - pad * 2 - spanX * s) / 2;
  const offY = y + pad + (h - pad * 2 - spanY * s) / 2;
  const toXY = (p: { lng: number; lat: number }) => ({
    x: offX + (p.lng - minLng) * s,
    y: offY + (maxLat - p.lat) * s,
  });

  // 折线
  ctx.beginPath();
  const step = Math.max(1, Math.floor(pts.length / 900));
  for (let i = 0; i < pts.length; i += step) {
    const q = toXY(pts[i]);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  }
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // 站点圆点
  const stops = day.stops ?? [];
  for (let i = 0; i < stops.length; i += 1) {
    const loc = stops[i].location;
    if (!loc) continue;
    const q = toXY(loc);
    ctx.beginPath();
    ctx.arc(q.x, q.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = BLUE;
    ctx.stroke();
    ctx.fillStyle = BLUE;
    ctx.font = `bold 18px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), q.x, q.y + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // 图例
  ctx.fillStyle = INK3;
  ctx.font = `22px ${FONT}`;
  ctx.fillText('路线示意图（按真实经纬度绘制）', x + 24, y + h - 18);
  ctx.restore();
}

/** 在给定 ctx 上绘制整份行程长图，返回实际使用高度 */
function drawPlan(ctx: Ctx, plan: TripPlan): number {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, 12000);

  let y = 0;
  // 顶部色条
  ctx.fillStyle = BLUE;
  ctx.fillRect(0, 0, W, 14);
  y = PAD + 20;

  ctx.fillStyle = INK3;
  ctx.font = `24px ${FONT}`;
  ctx.fillText('行迹 · 国内旅行智能路线台 · 行程长图', PAD, y);
  y += 64;

  ctx.fillStyle = INK;
  ctx.font = `bold 58px ${FONT}`;
  ctx.fillText(`${plan.city} · ${plan.travel_days}天行程`, PAD, y);
  y += 56;

  ctx.fillStyle = INK2;
  ctx.font = `28px ${FONT}`;
  ctx.fillText(`${plan.start_date}  ~  ${plan.end_date}  ·  plan_id: ${plan.plan_id}`, PAD, y);
  y += 56;

  // 出行贴士
  if (plan.overall_suggestions) {
    const lines = wrapText(ctx, `出行贴士：${plan.overall_suggestions}`, W - PAD * 2 - 40, `26px ${FONT}`).slice(0, 8);
    const boxH = lines.length * 40 + 34;
    ctx.fillStyle = '#dbeafe';
    roundRect(ctx, PAD, y, W - PAD * 2, boxH, 18);
    ctx.fill();
    ctx.fillStyle = '#1e3a8a';
    ctx.font = `26px ${FONT}`;
    lines.forEach((line, i) => ctx.fillText(line, PAD + 20, y + 40 + i * 40));
    y += boxH + 28;
  }

  // 天气
  if (plan.weather_info?.length) {
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, PAD, y, W - PAD * 2, 150, 18);
    ctx.fill();
    ctx.fillStyle = INK2;
    ctx.font = `bold 24px ${FONT}`;
    ctx.fillText('天气预报', PAD + 20, y + 42);
    const n = Math.min(plan.weather_info.length, 4);
    const cw = (W - PAD * 2 - 40) / n;
    plan.weather_info.slice(0, n).forEach((w, i) => {
      const cx = PAD + 20 + i * cw;
      ctx.fillStyle = INK;
      ctx.font = `bold 28px ${FONT}`;
      ctx.fillText(`${w.date.slice(5)}  ${w.day_weather}`, cx, y + 84);
      ctx.fillStyle = INK2;
      ctx.font = `24px ${FONT}`;
      ctx.fillText(`${w.day_temp}° ~ ${w.night_temp}°  ${w.wind_direction ?? ''}`, cx, y + 120);
    });
    y += 172;
  }

  // 预算
  if (plan.budget) {
    const b = plan.budget;
    const items = [
      ['景点门票', b.total_attractions],
      ['酒店住宿', b.total_hotels],
      ['地道餐饮', b.total_meals],
      ['市内交通', b.total_transportation],
    ];
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, PAD, y, W - PAD * 2, 138, 18);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = `bold 26px ${FONT}`;
    ctx.fillText('预算明细（单人）', PAD + 20, y + 44);
    ctx.fillStyle = '#047857';
    ctx.font = `bold 30px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`总计 ¥${b.total}`, W - PAD - 20, y + 46);
    ctx.textAlign = 'left';
    items.forEach(([label, val], i) => {
      const cx = PAD + 20 + i * ((W - PAD * 2 - 40) / 4);
      ctx.fillStyle = INK2;
      ctx.font = `24px ${FONT}`;
      ctx.fillText(String(label), cx, y + 88);
      ctx.fillStyle = INK;
      ctx.font = `bold 28px ${FONT}`;
      ctx.fillText(`¥${val}`, cx, y + 122);
    });
    y += 160;
  }

  // 每日
  for (const day of plan.days) {
    const cardX = PAD;
    const cardW = W - PAD * 2;
    const startY = y;

    // 先画内部内容（稍后画卡片背景覆盖？） —— 改为：先画卡片背景与边框，再画文字
    // 计算卡片高度：先退出绘制到临时变量；这里直接预估算：内容逐步 stage
    // 用一个临时数组记录绘制命令来测量文本高度
    const descLines = wrapText(ctx, day.description || '', cardW - 44, `26px ${FONT}`);
    let h = 24 + 44 + descLines.length * 38 + 16; // 标题行 + 描述
    if (day.hotel) h += 64;
    h += 16;
    for (const s of day.stops) {
      h += 48; // name line
      if (s.address) h += 34;
      if (s.description) {
        const dl = wrapText(ctx, s.description, cardW - 130, `22px ${FONT}`).slice(0, 2);
        h += dl.length * 30;
      }
      h += 30; // meta
      h += 14;
    }
    h += 36; // route mini title spacing
    const miniH = 260;
    h += miniH + 24;

    ctx.fillStyle = '#ffffff';
    roundRect(ctx, cardX, startY, cardW, h, 22);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    let cy = startY + 24 + 34;
    // Day 标题
    ctx.fillStyle = BLUE;
    ctx.font = `bold 34px ${FONT}`;
    ctx.fillText(`Day ${day.day_index}`, cardX + 22, cy);
    ctx.fillStyle = INK2;
    ctx.font = `26px ${FONT}`;
    ctx.fillText(`  ${day.date} · ${formatTransportLabel(day.transportation)}`, cardX + 120, cy);
    cy += 24;
    // description
    ctx.fillStyle = INK2;
    ctx.font = `26px ${FONT}`;
    descLines.forEach((line) => {
      cy += 38;
      ctx.fillText(line, cardX + 22, cy);
    });
    cy += 10;

    if (day.hotel) {
      ctx.fillStyle = '#f1f5f9';
      roundRect(ctx, cardX + 22, cy, cardW - 44, 50, 12);
      ctx.fill();
      ctx.fillStyle = INK2;
      ctx.font = `24px ${FONT}`;
      const hotelName = day.hotel.name.length > 28 ? `${day.hotel.name.slice(0, 28)}…` : day.hotel.name;
      ctx.fillText(`🏨 ${hotelName}  ¥${day.hotel.price_per_night}/晚`, cardX + 34, cy + 34);
      cy += 64;
    }

    for (let i = 0; i < day.stops.length; i += 1) {
      const s = day.stops[i];
      const t = s.start_time || '--:--';
      ctx.fillStyle = INK3;
      ctx.font = `bold 24px ${FONT}`;
      ctx.fillText(t, cardX + 24, cy + 32);

      ctx.fillStyle = INK;
      ctx.font = `bold 28px ${FONT}`;
      const tag = s.kind === 'meal' ? ` [${formatMealLabel(s.meal_type)}]` : '';
      ctx.fillText(`${i + 1}. ${s.name}${tag}`, cardX + 122, cy + 32);
      cy += 46;

      if (s.address) {
        ctx.fillStyle = INK2;
        ctx.font = `22px ${FONT}`;
        ctx.fillText(`📍 ${s.address}`, cardX + 122, cy + 26);
        cy += 32;
      }
      if (s.description) {
        ctx.fillStyle = INK2;
        ctx.font = `22px ${FONT}`;
        const dl = wrapText(ctx, s.description, cardW - 144, `22px ${FONT}`).slice(0, 2);
        dl.forEach((line) => {
          cy += 30;
          ctx.fillText(line, cardX + 122, cy);
        });
      }
      ctx.fillStyle = INK3;
      ctx.font = `22px ${FONT}`;
      cy += 30;
      ctx.fillText(`停留 ${s.visit_duration} 分钟 · ¥${s.cost}${s.rating != null ? ` · ★ ${s.rating}` : ''}`, cardX + 122, cy);
      cy += 16;
    }

    // 路线示意图
    cy += 10;
    cy += 30;
    ctx.fillStyle = INK2;
    ctx.font = `bold 24px ${FONT}`;
    ctx.fillText('路线示意', cardX + 22, cy);
    cy += 10;
    drawDayRouteMini(ctx, day, cardX + 22, cy, cardW - 44, miniH);
    cy += miniH + 16;

    y = startY + Math.max(h, cy - startY) + 28;
  }

  // 底部
  ctx.fillStyle = INK3;
  ctx.font = `22px ${FONT}`;
  ctx.fillText(`生成时间：${new Date().toLocaleString('zh-CN')} · 行迹旅游规划`, PAD, y + 10);
  y += 50;

  return y + PAD;
}

/** 渲染行程长图到画布（PNG / PDF 导出共用） */
export function renderTripPlanCanvas(plan: TripPlan): HTMLCanvasElement {
  const scratch = document.createElement('canvas');
  scratch.width = W;
  scratch.height = 8000;
  const sctx = scratch.getContext('2d');
  if (!sctx) throw new Error('当前浏览器不支持 Canvas 导出');
  const usedHeight = Math.ceil(drawPlan(sctx, plan));

  const final = document.createElement('canvas');
  final.width = W;
  final.height = Math.max(usedHeight, 400);
  const fctx = final.getContext('2d');
  if (!fctx) throw new Error('当前浏览器不支持 Canvas 导出');
  fctx.drawImage(scratch, 0, 0, W, Math.min(usedHeight, 8000), 0, 0, W, Math.min(usedHeight, 8000));
  return final;
}

export function renderTripPlanPngDataUrl(plan: TripPlan): string {
  return renderTripPlanCanvas(plan).toDataURL('image/png');
}

export function exportTripPlanPng(plan: TripPlan): void {
  void (async () => {
    try {
      const dataUrl = renderTripPlanPngDataUrl(plan);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `行迹-${plan.city}-${plan.travel_days}天行程.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      alert(`导出长图失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  })();
}
