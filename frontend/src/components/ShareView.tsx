import React, { useEffect, useRef } from 'react';
import { Calendar, Compass, MapPin, Navigation, Save, X } from 'lucide-react';
import type { TripPlan } from '@/types/protocol';
import { useTripStore } from '@/stores/tripStore';
import { MapCanvas } from './MapCanvas';
import { formatDuration, formatMealLabel, formatTransportLabel, getDayColor } from '@/utils/format';
import { buildAmapNavigationToUri } from '@/utils/geo';

/** 好友分享的只读行程查看页：展示完整行程 + 地图，不能编辑 */
export const ShareView: React.FC<{ plan: TripPlan; onExit: () => void }> = ({ plan, onExit }) => {
  const activeDayIndex = useTripStore((s) => s.activeDayIndex);
  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);
  const importSharedPlan = useTripStore((s) => s.importSharedPlan);
  const prevRef = useRef<{ plan: TripPlan | null; active: 'all' | number } | null>(null);
  const keepRef = useRef(false);

  useEffect(() => {
    const st = useTripStore.getState();
    prevRef.current = { plan: st.tripPlan, active: st.activeDayIndex };
    keepRef.current = false;
    useTripStore.setState({ tripPlan: plan, activeDayIndex: 'all' });
    return () => {
      if (keepRef.current) return;
      const prev = prevRef.current;
      if (prev) useTripStore.setState({ tripPlan: prev.plan, activeDayIndex: prev.active });
    };
  }, [plan]);

  const handleSave = () => {
    keepRef.current = true;
    importSharedPlan(plan);
    useTripStore.setState({ tripPlan: plan, activeDayIndex: 'all' });
    onExit();
  };

  const visibleDays =
    activeDayIndex === 'all'
      ? plan.days
      : plan.days.filter((d) => d.day_index === activeDayIndex);

  const budget = plan.budget;

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-slate-50">
      {/* 只读分享顶栏 */}
      <header className="h-[52px] sm:h-14 bg-white border-b border-slate-200 px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <span className="font-bold text-sm text-slate-900 truncate">行迹 · 分享的行程</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
            只读
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">保存到我的行程</span>
            <span className="sm:hidden">保存</span>
          </button>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold"
            title="退出分享查看"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">退出</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* 左侧只读行程 */}
        <div className="w-full lg:w-[470px] xl:w-[510px] h-[55vh] lg:h-full border-b lg:border-b-0 lg:border-r border-slate-200 overflow-y-auto p-4 space-y-3.5 shrink-0 min-h-0 bg-slate-50/70">
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              {plan.city} · {plan.travel_days}天行程
            </h1>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              {plan.start_date} ~ {plan.end_date} · 更新于 {plan.updated_at?.slice(0, 16).replace('T', ' ')}
            </p>
          </div>

          {plan.overall_suggestions && (
            <div className="bg-blue-50/70 border border-blue-200/70 rounded-2xl p-3 text-xs text-slate-700 leading-relaxed">
              <span className="font-bold text-blue-800">出行贴士：</span>
              {plan.overall_suggestions}
            </div>
          )}

          {/* 天气 */}
          {plan.weather_info?.length > 0 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-3">
              <div className="text-xs font-bold text-slate-800 mb-1.5">天气预报</div>
              <div className="flex gap-2 overflow-x-auto">
                {plan.weather_info.map((w) => (
                  <div key={w.date} className="shrink-0 rounded-xl bg-slate-50 border border-slate-200/60 px-2.5 py-1.5 text-center text-[11px]">
                    <div className="text-slate-500">{w.date.slice(5)}</div>
                    <div className="font-semibold text-slate-800">{w.day_weather}</div>
                    <div className="text-slate-500">{w.day_temp}°~{w.night_temp}°</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 预算 */}
          {budget && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-3 text-xs">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-bold text-slate-800">预算明细（单人）</span>
                <span className="font-extrabold text-emerald-700">总计 ¥{budget.total}</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {[
                  ['景点门票', budget.total_attractions],
                  ['酒店住宿', budget.total_hotels],
                  ['地道餐饮', budget.total_meals],
                  ['市内交通', budget.total_transportation],
                ].map(([label, val]) => (
                  <div key={String(label)} className="bg-slate-50 border border-slate-200/60 rounded-xl px-2 py-1.5 text-center">
                    <div className="text-[10px] text-slate-500">{label}</div>
                    <div className="font-bold text-slate-900">¥{val}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 天数切换 */}
          <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
            <button
              type="button"
              onClick={() => setActiveDayIndex('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                activeDayIndex === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              全部 ({plan.days.length}天)
            </button>
            {plan.days.map((d) => {
              const c = getDayColor(d.day_index);
              const active = activeDayIndex === d.day_index;
              return (
                <button
                  key={d.day_index}
                  type="button"
                  onClick={() => setActiveDayIndex(d.day_index)}
                  style={active ? { backgroundColor: c.main, color: '#fff' } : undefined}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                    active ? 'shadow-sm' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  Day {d.day_index} · {d.stops.length}站
                </button>
              );
            })}
          </div>

          {/* 每日只读卡 */}
          <div className="space-y-4">
            {visibleDays.map((day) => (
              <section key={day.day_index} className="bg-white border border-slate-200/90 rounded-2xl p-3.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-bold text-white"
                    style={{ backgroundColor: getDayColor(day.day_index).main }}
                  >
                    Day {day.day_index}
                  </span>
                  <span className="text-xs font-semibold text-slate-700">{day.date}</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium">
                    {formatTransportLabel(day.transportation)}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{day.description}</p>

                {day.hotel && (
                  <div className="mt-2 rounded-xl bg-slate-50 border border-slate-200/60 px-2.5 py-1.5 text-[11px] text-slate-600 flex items-center justify-between gap-2">
                    <span className="truncate">🏨 {day.hotel.name}</span>
                    <span className="shrink-0 font-semibold text-slate-800">¥{day.hotel.price_per_night}/晚</span>
                  </div>
                )}

                <ol className="mt-2.5 space-y-2">
                  {day.stops.map((s) => (
                    <li key={s.id} className="flex gap-2 text-xs">
                      <span className="w-10 shrink-0 text-[11px] font-semibold text-slate-400 pt-0.5">
                        {s.start_time || '--:--'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900">{s.name}</span>
                          {s.kind === 'meal' && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-semibold">
                              {formatMealLabel(s.meal_type)}
                            </span>
                          )}
                          {s.rating != null && (
                            <span className="text-[10px] text-amber-600">★ {s.rating}</span>
                          )}
                          <a
                            href={buildAmapNavigationToUri(s.location, s.name, day.transportation)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 text-[10px] font-semibold"
                            title="一键导航到这一站（高德地图）"
                          >
                            <Navigation className="w-2.5 h-2.5" />
                            导航
                          </a>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span className="truncate">{s.address}</span>
                        </div>
                        {s.description && (
                          <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">{s.description}</div>
                        )}
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          停留 {s.visit_duration} 分钟 · ¥{s.cost}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>

                {day.route_segments?.length > 0 && (
                  <div className="mt-2 text-[10px] text-slate-400 flex flex-wrap gap-x-2 gap-y-0.5">
                    {day.route_segments.map((seg, i) => (
                      <span key={i}>
                        {seg.from_index + 1}→{seg.to_index + 1} {formatDuration(seg.duration)}
                      </span>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>

        {/* 右侧地图（只读查看，复用 MapCanvas） */}
        <div className="flex-1 h-[45vh] lg:h-full min-h-0 relative">
          <MapCanvas />
        </div>
      </main>
    </div>
  );
};
