import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Clock,
  CloudRain,
  ExternalLink,
  Hotel,
  Info,
  Loader2,
  Navigation,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  DayPlan,
  RouteTransferStep,
  TransportMode,
  TripPace,
} from '@/types/protocol';
import { useChatStore } from '@/stores/chatStore';
import { useTripStore } from '@/stores/tripStore';
import {
  formatDistance,
  formatDuration,
  formatMealLabel,
  formatTransportLabel,
  getDayColor,
  makeFallbackCoverSvg,
} from '@/utils/format';
import {
  buildAmapMarkerUri,
  buildAmapNavigationUri,
  buildAmapNavigationToUri,
  estimateDistanceMeters,
  isValidGcj02,
} from '@/utils/geo';
import { computeDayStamina } from '@/utils/stamina';

interface DayTimelineProps {
  day: DayPlan;
}

const PACE_OPTIONS: Array<{ key: TripPace; label: string; tip: string }> = [
  { key: 'relaxed', label: '松弛', tip: '09:30出发 · 精简次优站，轻松不赶路' },
  { key: 'balanced', label: '均衡', tip: '09:00出发 · 恢复标准均衡行程' },
  { key: 'intensive', label: '特种兵', tip: '08:00出发 · 自动顺路插入同片区高分候补点' },
];

function getStepBadgeStyle(kind: RouteTransferStep['kind']): {
  icon: string;
  cls: string;
} {
  switch (kind) {
    case 'subway':
      return {
        icon: '🚇',
        cls: 'bg-violet-50 text-violet-800 border-violet-200/90',
      };
    case 'bus':
      return {
        icon: '🚌',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200/90',
      };
    case 'railway':
      return {
        icon: '🚄',
        cls: 'bg-indigo-50 text-indigo-800 border-indigo-200/90',
      };
    case 'driving':
      return {
        icon: '🚗',
        cls: 'bg-blue-50 text-blue-800 border-blue-200/90',
      };
    case 'walk':
    default:
      return {
        icon: '🚶',
        cls: 'bg-slate-100 text-slate-700 border-slate-200/90',
      };
  }
}

export const DayTimeline: React.FC<DayTimelineProps> = ({ day }) => {
  const selectedStopId = useTripStore((s) => s.selectedStopId);
  const isGeneratingPlan = useTripStore((s) => s.isGeneratingPlan);
  const recalculating = useTripStore(
    (s) => Boolean(s.recalculatingDays[day.day_index])
  );
  const routeError = useTripStore((s) => s.routeErrors[day.day_index]);
  const isChatSending = useChatStore((s) => s.isSending);

  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);
  const setSelectedStopId = useTripStore((s) => s.setSelectedStopId);
  const setHoveredStopId = useTripStore((s) => s.setHoveredStopId);
  const setInspectingPoi = useTripStore((s) => s.setInspectingPoi);
  const setAddingPoiForDayIndex = useTripStore((s) => s.setAddingPoiForDayIndex);
  const moveStop = useTripStore((s) => s.moveStop);
  const removeStop = useTripStore((s) => s.removeStop);
  const updateStopMeta = useTripStore((s) => s.updateStopMeta);
  const changeDayTransportMode = useTripStore((s) => s.changeDayTransportMode);
  const toggleDayPlanB = useTripStore((s) => s.toggleDayPlanB);
  const changeDayPace = useTripStore((s) => s.changeDayPace);
  const recalculateDayRoute = useTripStore((s) => s.recalculateDayRoute);

  const editLocked = isGeneratingPlan || isChatSending;
  const color = getDayColor(day.day_index);
  const stamina = computeDayStamina(day);
  const currentPace: TripPace = day.pace ?? 'balanced';
  const isPlanBActive = day.plan_variant === 'indoor_plan_b';
  const hasIndoorBackup = day.stops.some((s) => Boolean(s.alt_indoor_stop));
  const showPlanBToggle =
    isPlanBActive || hasIndoorBackup || Boolean(day.weather_alert);

  return (
    <article className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-3">
      {/* 当日标题与独立拆分的 4 类交通方式切换 */}
      <div className="space-y-2 pb-2.5 border-b border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="px-2.5 py-1 rounded-full text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: color.main }}
            >
              Day {day.day_index}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                {day.description || `第 ${day.day_index} 天行程`}
              </h3>
              <p className="text-[11px] text-slate-500">{day.date}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 no-print">
            {recalculating && (
              <span className="inline-flex items-center gap-1 text-[11px] text-blue-600 font-medium">
                <Loader2 className="w-3 h-3 animate-spin" />
                算路中
              </span>
            )}
            <select
              disabled={editLocked}
              value={day.transportation}
              onChange={(e) =>
                changeDayTransportMode(
                  day.day_index,
                  e.target.value as TransportMode
                )
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
              title="切换当日交通方式并自动重算真实道路折线与换乘步骤"
            >
              <option value="driving">打车 / 自驾</option>
              <option value="subway">地铁优先</option>
              <option value="bus">纯公交</option>
              <option value="walking">步行漫游</option>
              {day.transportation === 'transit' && (
                <option value="transit">公共交通(综合)</option>
              )}
            </select>
          </div>
        </div>

        {/* 第二行控制条：实时体力步数量化徽章 + 三档节奏秒切滑块 + 室内 Plan B 开关 */}
        {day.stops.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${stamina.badgeCls}`}
              title={`预计全天步行 ${stamina.walkKm}km · 公共交通乘坐/换乘 ${stamina.transferCount} 次 · 在途通勤约 ${stamina.transitMinutes} 分钟`}
            >
              <Activity className="w-3 h-3 shrink-0" />
              <span>
                {stamina.label} · 约 {stamina.estimatedSteps.toLocaleString()} 步 (
                {stamina.score}分)
              </span>
            </span>

            <div className="flex flex-wrap items-center gap-1.5 no-print">
              <div
                className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200/80"
                title="零等待按天调整行程松紧度（自动增减站点并重算折线）"
              >
                {PACE_OPTIONS.map((opt) => {
                  const active = currentPace === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={editLocked || recalculating}
                      onClick={() => changeDayPace(day.day_index, opt.key)}
                      title={opt.tip}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition disabled:opacity-40 ${
                        active
                          ? 'bg-white text-blue-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {showPlanBToggle && (
                <button
                  type="button"
                  disabled={editLocked || recalculating}
                  onClick={() => toggleDayPlanB(day.day_index)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition disabled:opacity-40 ${
                    isPlanBActive
                      ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                      : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                  }`}
                  title={
                    isPlanBActive
                      ? '当前为室内雨天/避暑 Plan B，点击无损切回原主方案 Plan A'
                      : '一键将当日户外景点替换为同片区室内场馆 Plan B 并重绘折线'
                  }
                >
                  {isPlanBActive ? (
                    <>
                      <Sun className="w-3 h-3" />
                      <span>切回户外 Plan A</span>
                    </>
                  ) : (
                    <>
                      <CloudRain className="w-3 h-3" />
                      <span>室内 Plan B</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 恶劣天气 / 高温预警与双轨一键切换横幅 */}
      {day.weather_alert && (
        <div className="no-print rounded-xl bg-sky-50 border border-sky-200/90 px-3 py-2 flex items-center justify-between gap-2 text-xs text-sky-900">
          <div className="flex items-center gap-1.5 min-w-0">
            <CloudRain className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            <span className="truncate font-medium">{day.weather_alert}</span>
          </div>
          {(hasIndoorBackup || isPlanBActive) && (
            <button
              type="button"
              disabled={editLocked || recalculating}
              onClick={() => toggleDayPlanB(day.day_index)}
              className="px-2 py-0.5 rounded-md bg-white border border-sky-300 text-[11px] font-semibold text-sky-800 hover:bg-sky-100/60 shrink-0"
            >
              {isPlanBActive ? '恢复原方案' : '一键切室内'}
            </button>
          )}
        </div>
      )}

      {/* 算路失败保留站点顺序，提供非破坏性一键重试条 */}
      {routeError && (
        <div className="no-print rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-800">
          <span className="truncate">
            路线重算暂未成功（{routeError}），已保留你的站点修改并以虚线连接
          </span>
          <button
            type="button"
            onClick={() => void recalculateDayRoute(day.day_index)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-amber-300 font-semibold hover:bg-amber-100/50 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            重试算路
          </button>
        </div>
      )}

      {/* 当晚住宿酒店卡片 */}
      {day.hotel && (
        <div className="rounded-xl bg-slate-900 text-white p-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <Hotel className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold truncate">{day.hotel.name}</span>
                <span className="text-[11px] text-amber-300 font-semibold shrink-0">
                  ¥{day.hotel.price_per_night}/晚
                </span>
              </div>
              <div className="text-[11px] text-slate-300 truncate">
                {day.hotel.type} · {day.hotel.address}
              </div>
            </div>
          </div>
          {isValidGcj02(day.hotel.location) && (
            <a
              href={buildAmapMarkerUri(day.hotel.location, day.hotel.name)}
              target="_blank"
              rel="noopener noreferrer"
              className="no-print text-[11px] font-semibold bg-white/15 hover:bg-white/25 px-2.5 py-1 rounded-lg shrink-0 transition"
            >
              定位
            </a>
          )}
        </div>
      )}

      {/* 有序站点时间轴列表 */}
      <div className="space-y-1">
        {day.stops.map((stop, idx) => {
          const isSelected = selectedStopId === stop.id;
          const coordValid = isValidGcj02(stop.location);
          const nextStop = day.stops[idx + 1];
          const matchedSeg = day.route_segments?.find(
            (s) => s.from_index === idx && s.to_index === idx + 1
          );
          const modeChanged =
            matchedSeg &&
            matchedSeg.mode !== day.transportation &&
            !(
              day.transportation === 'transit' &&
              (matchedSeg.mode === 'subway' || matchedSeg.mode === 'bus')
            );

          return (
            <React.Fragment key={stop.id}>
              <div
                onMouseEnter={() => setHoveredStopId(stop.id)}
                onMouseLeave={() => setHoveredStopId(null)}
                onClick={() => {
                  setActiveDayIndex(day.day_index);
                  setSelectedStopId(stop.id);
                }}
                className={`group rounded-xl border p-3 transition cursor-pointer ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/40 ring-2 ring-blue-100'
                    : 'border-slate-200/80 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex gap-3">
                  <img
                    src={stop.image_url || makeFallbackCoverSvg(stop.name, idx)}
                    alt={stop.name}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      target.onerror = null;
                      target.src = makeFallbackCoverSvg(stop.name, idx);
                    }}
                    className="w-20 h-20 rounded-lg object-cover shrink-0 bg-slate-100 border border-slate-200/60"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span
                          className="w-5 h-5 rounded-full text-[11px] font-bold text-white inline-flex items-center justify-center shrink-0"
                          style={{ backgroundColor: color.main }}
                        >
                          {idx + 1}
                        </span>
                        {stop.start_time && (
                          <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                            {stop.start_time}
                          </span>
                        )}
                        <h4 className="text-sm font-bold text-slate-900 truncate">
                          {stop.name}
                        </h4>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            stop.kind === 'meal'
                              ? 'bg-orange-50 text-orange-700 border border-orange-200/70'
                              : 'bg-blue-50 text-blue-700 border border-blue-200/70'
                          }`}
                        >
                          {stop.kind === 'meal'
                            ? `🍜 ${formatMealLabel(stop.meal_type)}`
                            : '📍 景点'}
                        </span>
                        {stop.kind === 'attraction' && stop.is_indoor && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/70">
                            🏛️ 室内
                          </span>
                        )}
                        {!coordValid && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            <AlertTriangle className="w-3 h-3" />
                            坐标异常
                          </span>
                        )}
                      </div>

                      {stop.rating !== undefined && stop.rating > 0 && (
                        <span className="text-xs font-bold text-amber-600 shrink-0">
                          ★ {stop.rating}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 mt-0.5">
                      <span className="truncate">{stop.address}</span>
                      {stop.open_time && (
                        <span className="text-slate-500 shrink-0">
                          · 🕒 开放：{stop.open_time.slice(0, 28)}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-700 line-clamp-2 mt-1 leading-relaxed">
                      {stop.description}
                    </p>

                    {/* 营业时间窗 / 周一闭馆实时预警条 */}
                    {stop.time_warning && (
                      <div className="mt-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-900 flex items-start gap-1.5 leading-snug">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span>{stop.time_warning}</span>
                      </div>
                    )}

                    {/* 户外站点已绑定的同片区室内 Plan B 备选提示 */}
                    {!isPlanBActive && stop.alt_indoor_stop && (
                      <div className="mt-1 text-[11px] text-sky-700 flex items-center gap-1 truncate">
                        <CloudRain className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          雨天/避暑备选：<strong>{stop.alt_indoor_stop.name}</strong>
                        </span>
                      </div>
                    )}

                    {/* 底部时长/花费微调与操作按钮栏 */}
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-3 text-[11px] text-slate-600">
                        <label className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <input
                            type="number"
                            min={10}
                            max={600}
                            step={10}
                            disabled={editLocked}
                            value={stop.visit_duration}
                            onChange={(e) =>
                              updateStopMeta(day.day_index, stop.id, {
                                visit_duration: Math.max(
                                  10,
                                  Number(e.target.value) || 30
                                ),
                              })
                            }
                            className="w-12 rounded border border-slate-200 px-1 py-0.5 text-center text-[11px] font-semibold"
                          />
                          <span>分钟</span>
                        </label>

                        <label className="inline-flex items-center gap-1">
                          <span>¥</span>
                          <input
                            type="number"
                            min={0}
                            max={99999}
                            disabled={editLocked}
                            value={stop.cost}
                            onChange={(e) =>
                              updateStopMeta(day.day_index, stop.id, {
                                cost: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-14 rounded border border-slate-200 px-1 py-0.5 text-center text-[11px] font-semibold"
                          />
                        </label>
                      </div>

                      <div className="flex items-center gap-1 no-print">
                        {coordValid && (
                          <a
                            href={buildAmapNavigationToUri(stop.location, stop.name, day.transportation)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-semibold transition"
                            title="一键导航到这一站（高德地图，默认从你当前位置出发）"
                          >
                            <Navigation className="w-3 h-3" />
                            导航
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setInspectingPoi({
                              poiId: stop.poi_id || stop.id,
                              fallbackStop: stop,
                            })
                          }
                          className="p-1 rounded hover:bg-slate-100 text-slate-500 hover:text-blue-600"
                          title="查看高德 POI 详情与大图"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                        {coordValid && (
                          <a
                            href={buildAmapMarkerUri(stop.location, stop.name)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 rounded hover:bg-slate-100 text-slate-500 hover:text-blue-600"
                            title="打开高德地图查看此站"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={editLocked || idx === 0}
                          onClick={() => moveStop(day.day_index, idx, 'up')}
                          className="p-1 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-30"
                          title="上移一站（自动重算路线与到达时间）"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={editLocked || idx === day.stops.length - 1}
                          onClick={() => moveStop(day.day_index, idx, 'down')}
                          className="p-1 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-30"
                          title="下移一站（自动重算路线与到达时间）"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={editLocked}
                          onClick={() => removeStop(day.day_index, idx)}
                          className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 disabled:opacity-30"
                          title="移除此站"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 相邻两站之间的路线、分段换乘步骤链与跨交通方式跳转提示 */}
              {nextStop && (
                <div className="ml-5 pl-3.5 border-l-2 border-dashed border-slate-200 py-2 space-y-1.5 text-[11px] text-slate-600">
                  {matchedSeg && matchedSeg.path && matchedSeg.path.length >= 2 ? (
                    <>
                      {/* 第一行：总距离、总耗时、实际方式角标与外部导航 */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <Navigation className="w-3 h-3 text-blue-500 shrink-0" />
                          <span>
                            <strong className="text-slate-800">
                              {formatDistance(matchedSeg.distance)}
                            </strong>{' '}
                            · 约{' '}
                            <strong className="text-slate-800">
                              {formatDuration(matchedSeg.duration)}
                            </strong>
                          </span>
                          {modeChanged && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold text-[10px]">
                              已跳转：{formatTransportLabel(matchedSeg.mode)}
                            </span>
                          )}
                          {(!matchedSeg.steps || matchedSeg.steps.length === 0) &&
                            matchedSeg.instruction && (
                              <span className="text-slate-500 truncate">
                                · {matchedSeg.instruction}
                              </span>
                            )}
                        </div>
                        {coordValid && isValidGcj02(nextStop.location) && (
                          <a
                            href={buildAmapNavigationUri(
                              stop.location,
                              stop.name,
                              nextStop.location,
                              nextStop.name,
                              matchedSeg.mode
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="no-print text-blue-600 hover:underline font-medium shrink-0"
                          >
                            导航此段
                          </a>
                        )}
                      </div>

                      {/* 第二行（条件显示）：无地铁/远郊无公交/跨县无接驳等跨方式自动跳转原因高亮条 */}
                      {matchedSeg.fallback_reason && (
                        <div className="rounded-lg bg-amber-50 border border-amber-200/90 px-2.5 py-1.5 text-[11px] text-amber-900 flex items-start gap-1.5 leading-snug">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>{matchedSeg.fallback_reason}</span>
                        </div>
                      )}

                      {/* 第三行：可视化分段换乘/接驳跳转链路 */}
                      {matchedSeg.steps && matchedSeg.steps.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          {matchedSeg.steps.map((st, sIdx) => {
                            const badge = getStepBadgeStyle(st.kind);
                            const hasStations = Boolean(st.from_stop || st.to_stop);
                            return (
                              <React.Fragment key={`${st.kind}_${st.label}_${sIdx}`}>
                                {sIdx > 0 && (
                                  <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                )}
                                <div
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] leading-tight ${badge.cls}`}
                                >
                                  <span>{badge.icon}</span>
                                  <span className="font-semibold">{st.label}</span>
                                  {hasStations && (
                                    <span className="opacity-85">
                                      ({st.from_stop || '起点'}
                                      {st.to_stop ? ` → ${st.to_stop}` : ''}
                                      {st.stop_count ? ` · ${st.stop_count}站` : ''})
                                    </span>
                                  )}
                                </div>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex items-center justify-between w-full text-slate-500">
                      <span>
                        直线距离约{' '}
                        {formatDistance(
                          estimateDistanceMeters(stop.location, nextStop.location)
                        )}
                        （待算真实道路）
                      </span>
                      <button
                        type="button"
                        disabled={recalculating}
                        onClick={() => void recalculateDayRoute(day.day_index)}
                        className="no-print text-blue-600 hover:underline font-medium"
                      >
                        重算道路
                      </button>
                    </div>
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}

        {day.stops.length === 0 && (
          <div className="text-xs text-slate-400 text-center py-6 border border-dashed border-slate-200 rounded-xl">
            当日暂无站点，可点击下方按钮手动搜索添加或让 AI 推荐
          </div>
        )}
      </div>

      {/* 手动搜点加站入口 */}
      <button
        type="button"
        disabled={editLocked}
        onClick={() => setAddingPoiForDayIndex(day.day_index)}
        className="no-print w-full py-2 rounded-xl border border-dashed border-slate-300 hover:border-blue-400 hover:bg-blue-50/40 text-xs font-semibold text-slate-600 hover:text-blue-700 flex items-center justify-center gap-1.5 disabled:opacity-40 transition"
      >
        <Plus className="w-3.5 h-3.5" />
        搜索高德地点加入 Day {day.day_index}
      </button>
    </article>
  );
};
