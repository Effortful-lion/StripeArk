import React from 'react';
import {
  ArrowRight,
  Bookmark,
  Hotel,
  MapPin,
  NotebookPen,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { TripPlan } from '@/types/protocol';
import { useTripStore } from '@/stores/tripStore';
import {
  formatMealLabel,
  getDayColor,
  makeFallbackCoverSvg,
} from '@/utils/format';

/**
 * 「≡ 总览」视图（对标携程线路总览）：
 * 用紧凑箭头链串联每天完整路线 + 酒店落脚点 + 待安排暂存概览 + 全局随手备注
 */
export const TripOverviewPanel: React.FC<{ plan: TripPlan }> = ({ plan }) => {
  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);
  const setItinerarySubView = useTripStore((s) => s.setItinerarySubView);
  const setSelectedStopId = useTripStore((s) => s.setSelectedStopId);
  const setInspectingPoi = useTripStore((s) => s.setInspectingPoi);
  const updateTripNotes = useTripStore((s) => s.updateTripNotes);

  const unassigned = plan.unassigned_stops ?? [];

  return (
    <div className="space-y-3">
      {plan.days.map((day) => {
        const color = getDayColor(day.day_index);
        return (
          <section
            key={day.day_index}
            className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold text-white shrink-0"
                  style={{ backgroundColor: color.main }}
                >
                  第{day.day_index}天
                </span>
                <h3 className="text-xs font-bold text-slate-900 truncate">
                  {day.description || `${plan.city}第${day.day_index}天路线`}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveDayIndex(day.day_index);
                  setItinerarySubView('days');
                }}
                className="text-[11px] font-semibold text-blue-600 hover:underline shrink-0"
              >
                展开细览 →
              </button>
            </div>

            {/* 路线串联箭头链（点击任意站直接联动地图定位） */}
            {day.stops.length > 0 ? (
              <div className="flex flex-wrap items-center gap-y-1.5 gap-x-1 text-xs text-slate-700 leading-relaxed">
                {day.stops.map((stop, idx) => (
                  <React.Fragment key={stop.id}>
                    {idx > 0 && (
                      <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setActiveDayIndex(day.day_index);
                        setSelectedStopId(stop.id);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-xs font-medium transition ${
                        stop.kind === 'meal'
                          ? 'bg-orange-50/70 border-orange-200/80 text-orange-800 hover:bg-orange-100/80'
                          : 'bg-slate-50 border-slate-200/90 text-slate-800 hover:border-blue-300 hover:text-blue-700'
                      }`}
                    >
                      <span>{stop.kind === 'meal' ? '🍜' : '📍'}</span>
                      <span>{stop.name}</span>
                    </button>
                  </React.Fragment>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-400">当日暂未安排站点</div>
            )}

            {/* 当晚落脚酒店简条 */}
            {day.hotel && (
              <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5 truncate font-medium text-blue-700">
                  <Hotel className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="truncate">住在：{day.hotel.name}</span>
                </span>
                <span className="text-slate-400 shrink-0">
                  参考 ¥{day.hotel.price_per_night}/晚
                </span>
              </div>
            )}
          </section>
        );
      })}

      {/* 待安排心愿单速览块 */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Bookmark className="w-3.5 h-3.5 text-amber-500" />
            待安排（{unassigned.length}）
          </span>
          <button
            type="button"
            onClick={() => setItinerarySubView('unassigned')}
            className="text-[11px] font-semibold text-blue-600 hover:underline"
          >
            管理与一键排入 →
          </button>
        </div>
        {unassigned.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {unassigned.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() =>
                  setInspectingPoi({ poiId: u.poi_id || u.id, fallbackStop: u })
                }
                className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200/80 text-xs font-medium text-amber-900 hover:bg-amber-100/70 transition"
              >
                {u.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-slate-400">
            在地图周边探索或灵感页看到心动但还没想好排哪天的地点，可先暂存到这里。
          </p>
        )}
      </section>

      {/* 全局自由随手记备注 */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm space-y-2">
        <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
          <NotebookPen className="w-3.5 h-3.5 text-blue-600" />
          行程随手备注
        </label>
        <textarea
          rows={3}
          value={plan.trip_notes ?? ''}
          onChange={(e) => updateTripNotes(e.target.value)}
          placeholder="在此添加备注（如：高铁车次时间、必买伴手礼、亲友汇合点...自动随行程保存）"
          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2 text-xs text-slate-700 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </section>
    </div>
  );
};

/**
 * 「待安排」心愿单暂存池视图（对标视频 02:04 ~ 02:09 待安排 + 一键规划）
 */
export const UnassignedWishlistPanel: React.FC<{ plan: TripPlan }> = ({
  plan,
}) => {
  const setAddingPoiForDayIndex = useTripStore((s) => s.setAddingPoiForDayIndex);
  const assignUnassignedStopToDay = useTripStore(
    (s) => s.assignUnassignedStopToDay
  );
  const autoAssignAllUnassignedStops = useTripStore(
    (s) => s.autoAssignAllUnassignedStops
  );
  const removeUnassignedStop = useTripStore((s) => s.removeUnassignedStop);
  const setInspectingPoi = useTripStore((s) => s.setInspectingPoi);

  const unassigned = plan.unassigned_stops ?? [];

  return (
    <div className="space-y-3">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Bookmark className="w-3.5 h-3.5 text-amber-500" />
            待安排心愿单（{unassigned.length} 个地点）
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            可手动指派到某一天，或点右侧「一键顺路规划」按最近片区自动插入
          </p>
        </div>

        {unassigned.length > 0 && (
          <button
            type="button"
            onClick={autoAssignAllUnassignedStops}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shrink-0 transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            一键顺路规划
          </button>
        )}
      </div>

      {unassigned.length > 0 ? (
        <div className="space-y-2.5">
          {unassigned.map((item, idx) => (
            <div
              key={item.id}
              className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-sm space-y-2.5"
            >
              <div className="flex items-start gap-3">
                <img
                  src={item.image_url || makeFallbackCoverSvg(item.name, idx)}
                  alt={item.name}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onClick={() =>
                    setInspectingPoi({
                      poiId: item.poi_id || item.id,
                      fallbackStop: item,
                    })
                  }
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = makeFallbackCoverSvg(item.name, idx);
                  }}
                  className="w-16 h-16 rounded-xl object-cover shrink-0 bg-slate-100 border border-slate-200/70 cursor-pointer"
                />

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <h4
                        onClick={() =>
                          setInspectingPoi({
                            poiId: item.poi_id || item.id,
                            fallbackStop: item,
                          })
                        }
                        className="text-sm font-bold text-slate-900 truncate cursor-pointer hover:text-blue-600"
                      >
                        {item.name}
                      </h4>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                          item.kind === 'meal'
                            ? 'bg-orange-50 text-orange-700 border border-orange-200/70'
                            : 'bg-blue-50 text-blue-700 border border-blue-200/70'
                        }`}
                      >
                        {item.kind === 'meal'
                          ? `🍜 ${formatMealLabel(item.meal_type)}`
                          : '📍 景点'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeUnassignedStop(item.id)}
                      className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                      title="移除此待安排地点"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="mt-0.5 text-[11px] text-slate-500 flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{item.address || item.description}</span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span>建议玩 {item.visit_duration} 分钟</span>
                    {item.rating !== undefined && item.rating > 0 && (
                      <span className="text-amber-600 font-bold">★ {item.rating}</span>
                    )}
                    <span>
                      {item.cost > 0 ? `参考 ¥${item.cost}` : '免费 / 丰俭由人'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 一键指派到具体某一天 */}
              <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span className="text-[11px] text-slate-500 font-medium shrink-0">
                  顺路排入：
                </span>
                {plan.days.map((d) => (
                  <button
                    key={d.day_index}
                    type="button"
                    onClick={() => assignUnassignedStopToDay(item.id, d.day_index)}
                    className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white border border-blue-200/80 text-[11px] font-semibold shrink-0 transition"
                  >
                    + 第{d.day_index}天
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center space-y-2">
          <div className="text-xs font-bold text-slate-700">
            暂未收藏待安排的备选地点
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed max-w-xs mx-auto">
            点击下方按钮搜索高德地点，或在「地图周边探索」「周边灵感」里点「待安排」先存进来，再一键顺路分配到各天。
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={() => setAddingPoiForDayIndex('unassigned')}
        className="w-full py-2.5 rounded-xl border border-dashed border-blue-300 bg-blue-50/40 hover:bg-blue-50 text-xs font-semibold text-blue-700 flex items-center justify-center gap-1.5 transition"
      >
        <Plus className="w-3.5 h-3.5" />
        添加待安排的地点
      </button>
    </div>
  );
};
