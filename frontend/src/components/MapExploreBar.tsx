import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  Bookmark,
  Check,
  ChevronDown,
  Compass,
  Info,
  Loader2,
  MapPin,
  Mountain,
  Navigation,
  Plus,
  ShoppingBag,
  Star,
  Utensils,
  X,
} from 'lucide-react';
import type { TripPlan } from '@/types/protocol';
import { useTripStore } from '@/stores/tripStore';
import { formatDistance, makeFallbackCoverSvg } from '@/utils/format';
import { buildAmapNavigationToUri, isValidGcj02 } from '@/utils/geo';
import {
  buildFallbackStopFromExplorePoi,
  EXPLORE_CATEGORIES,
  formatExploreFilterSummary,
  getExploreCategoryConfig,
  inferExplorePoiStopDefaults,
  type ExploreCategoryConfig,
  type ExploreCategoryKey,
  type ExploreFilterMap,
  type ExplorePoiEntry,
} from '@/utils/mapExplore';

function CategoryIcon({
  category,
  className = 'w-3.5 h-3.5',
}: {
  category: ExploreCategoryKey;
  className?: string;
}) {
  if (category === 'hotel') return <BedDouble className={className} />;
  if (category === 'food') return <Utensils className={className} />;
  if (category === 'shopping') return <ShoppingBag className={className} />;
  return <Mountain className={className} />;
}

interface MapExploreFilterBarProps {
  filters: ExploreFilterMap;
  loadingMap: Partial<Record<ExploreCategoryKey, boolean>>;
  countsMap: Partial<Record<ExploreCategoryKey, number>>;
  onToggleCategory: (cat: ExploreCategoryKey) => void;
  onUpdateFilter: (
    cat: ExploreCategoryKey,
    patch: { minRating?: number; subtypeKey?: string }
  ) => void;
  onClearAll: () => void;
}

/**
 * 地图左上角浮动分类探索开关（景点 / 酒店 / 美食 / 购物 双段胶囊 + 二级筛选浮层）
 */
export const MapExploreFilterBar: React.FC<MapExploreFilterBarProps> = ({
  filters,
  loadingMap,
  countsMap,
  onToggleCategory,
  onUpdateFilter,
  onClearAll,
}) => {
  const [openDropdownCat, setOpenDropdownCat] =
    useState<ExploreCategoryKey | null>(null);
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const activeCategories = EXPLORE_CATEGORIES.filter(
    (c) => filters[c.key].enabled
  );
  const activeCount = activeCategories.length;

  const openConfig: ExploreCategoryConfig | null = openDropdownCat
    ? getExploreCategoryConfig(openDropdownCat)
    : null;

  return (
    <div className="relative flex flex-col items-start gap-1.5 pointer-events-auto select-none">
      {/* 手机端（< sm）防挡视野收合开关：默认紧凑单胶囊，点开展示完整四分类双段胶囊 */}
      <div className="sm:hidden flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setMobileExpanded((v) => !v);
            setOpenDropdownCat(null);
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold shadow-md border backdrop-blur transition ${
            activeCount > 0
              ? 'bg-slate-900/95 text-white border-slate-800'
              : 'bg-white/95 text-slate-700 border-slate-200/90'
          }`}
        >
          <Compass className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          <span>周边探索</span>
          {activeCount > 0 && (
            <span className="inline-flex items-center gap-0.5 pl-0.5">
              {activeCategories.map((c) => (
                <span
                  key={c.key}
                  className="w-2 h-2 rounded-full border border-white/80"
                  style={{ backgroundColor: c.color }}
                />
              ))}
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${
              mobileExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        {activeCount > 0 && !mobileExpanded && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-full text-[11px] font-semibold bg-white/95 text-slate-600 border border-slate-200 shadow-md backdrop-blur"
            title="清空周边探索标"
          >
            <X className="w-3 h-3" />
            清空
          </button>
        )}
      </div>

      {/* 四类双段胶囊栈（桌面端常驻展示，手机端展开时展示） */}
      <div
        className={`${
          mobileExpanded ? 'flex' : 'hidden'
        } sm:flex flex-col items-start gap-1.5`}
      >
        {EXPLORE_CATEGORIES.map((cat) => {
          const st = filters[cat.key];
          const isLoading = Boolean(loadingMap[cat.key]);
          const count = countsMap[cat.key];
          const summary = formatExploreFilterSummary(cat, st);
          const dropdownOpen = openDropdownCat === cat.key;

          return (
            <div
              key={cat.key}
              style={
                st.enabled
                  ? {
                      borderColor: cat.borderColor,
                      backgroundColor: 'rgba(255,255,255,0.97)',
                    }
                  : undefined
              }
              className={`inline-flex items-stretch rounded-xl shadow-md border backdrop-blur transition overflow-hidden ${
                st.enabled
                  ? 'ring-1 ring-black/5'
                  : 'bg-white/92 border-slate-200/90 hover:bg-white'
              }`}
            >
              {/* 左段：开关该分类图层 */}
              <button
                type="button"
                onClick={() => onToggleCategory(cat.key)}
                style={
                  st.enabled
                    ? { backgroundColor: cat.lightBg, color: cat.textColor }
                    : undefined
                }
                className={`relative flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 text-xs font-bold transition ${
                  st.enabled
                    ? ''
                    : 'text-slate-700 hover:bg-slate-50/90'
                }`}
                title={`点击${st.enabled ? '关闭' : '开启'}周边${cat.label}图层`}
              >
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: st.enabled ? cat.color : cat.lightBg,
                    color: st.enabled ? '#ffffff' : cat.color,
                  }}
                >
                  {isLoading ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <CategoryIcon category={cat.key} className="w-3 h-3" />
                  )}
                </span>
                <span>{cat.label}</span>
                {st.enabled && count !== undefined && !isLoading && (
                  <span className="text-[10px] font-semibold opacity-80">
                    {count}
                  </span>
                )}
                {st.enabled && (
                  <span
                    className="w-3.5 h-3.5 rounded-tl-md flex items-center justify-center text-white absolute bottom-0 right-0"
                    style={{ backgroundColor: cat.color }}
                  >
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                )}
              </button>

              {/* 右段：二级评分与品类筛选触发器 */}
              <button
                type="button"
                onClick={() =>
                  setOpenDropdownCat((prev) =>
                    prev === cat.key ? null : cat.key
                  )
                }
                className={`flex items-center gap-0.5 px-2.5 py-1.5 text-[11px] font-medium border-l border-slate-200/80 transition ${
                  dropdownOpen
                    ? 'bg-slate-100 text-slate-900 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
                title={`筛选周边${cat.label}`}
              >
                <span className="max-w-[74px] truncate">{summary}</span>
                <ChevronDown
                  className={`w-3 h-3 text-slate-400 shrink-0 transition-transform ${
                    dropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          );
        })}

        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => {
              onClearAll();
              setOpenDropdownCat(null);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-900/85 hover:bg-slate-900 text-white shadow backdrop-blur transition"
          >
            <X className="w-3 h-3" />
            收起全部周边标 ({activeCount}类)
          </button>
        )}
      </div>

      {/* 二级筛选弹出面板（评分门槛 + 细分子类，选择即自动点亮对应图层） */}
      {openConfig && (
        <div className="mt-0.5 w-64 rounded-2xl bg-white/98 backdrop-blur-md shadow-xl border border-slate-200 p-3 space-y-2.5 text-xs z-30">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900 flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: openConfig.color }}
              />
              周边{openConfig.label}筛选
            </span>
            <button
              type="button"
              onClick={() => setOpenDropdownCat(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
              细分类别
            </div>
            <div className="flex flex-wrap gap-1.5">
              {openConfig.subtypes.map((sub) => {
                const active =
                  filters[openConfig.key].subtypeKey === sub.key;
                return (
                  <button
                    key={sub.key}
                    type="button"
                    onClick={() => {
                      onUpdateFilter(openConfig.key, { subtypeKey: sub.key });
                    }}
                    style={
                      active
                        ? {
                            backgroundColor: openConfig.color,
                            color: '#ffffff',
                            borderColor: openConfig.color,
                          }
                        : undefined
                    }
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                      active
                        ? 'shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {sub.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
              高德评分门槛
            </div>
            <div className="flex flex-wrap gap-1.5">
              {openConfig.ratingOptions.map((r) => {
                const active = filters[openConfig.key].minRating === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onUpdateFilter(openConfig.key, { minRating: r });
                    }}
                    style={
                      active
                        ? {
                            backgroundColor: openConfig.color,
                            color: '#ffffff',
                            borderColor: openConfig.color,
                          }
                        : undefined
                    }
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                      active
                        ? 'shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {r <= 0 ? '不限评分' : `${r}分以上`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface ExplorePoiActionCardProps {
  entry: ExplorePoiEntry;
  plan: TripPlan;
  activeDayIndex: 'all' | number;
  subtypeKey: string;
  onClose: () => void;
}

/**
 * 点击地图上周边探索小圆标后弹出的详情与一键加站/换酒店悬浮卡
 */
export const ExplorePoiActionCard: React.FC<ExplorePoiActionCardProps> = ({
  entry,
  plan,
  activeDayIndex,
  subtypeKey,
  onClose,
}) => {
  const addStopFromPoi = useTripStore((s) => s.addStopFromPoi);
  const addUnassignedStopFromPoi = useTripStore(
    (s) => s.addUnassignedStopFromPoi
  );
  const setDayHotelFromPoi = useTripStore((s) => s.setDayHotelFromPoi);
  const setInspectingPoi = useTripStore((s) => s.setInspectingPoi);

  const defaultDay =
    activeDayIndex === 'all'
      ? plan.days[0]?.day_index ?? 1
      : activeDayIndex;
  const [targetDayIndex, setTargetDayIndex] = useState<number>(defaultDay);

  useEffect(() => {
    setTargetDayIndex(
      activeDayIndex === 'all'
        ? plan.days[0]?.day_index ?? 1
        : activeDayIndex
    );
  }, [activeDayIndex, plan.days]);

  const { poi, category, distanceToRouteMeters } = entry;
  const cfg = getExploreCategoryConfig(category);
  const coverSrc = poi.image_url || makeFallbackCoverSvg(poi.name);
  const targetDayObj =
    plan.days.find((d) => d.day_index === targetDayIndex) ?? plan.days[0];
  const coordOk = isValidGcj02(poi.location);

  const handleInspect = () => {
    setInspectingPoi({
      poiId: poi.poi_id,
      fallbackStop: buildFallbackStopFromExplorePoi(category, poi),
    });
  };

  const handleSmartAddStop = () => {
    const defaults = inferExplorePoiStopDefaults(category, subtypeKey, poi);
    addStopFromPoi(targetDayIndex, poi, {
      ...defaults,
      smartInsert: true,
    });
    onClose();
  };

  const handleSaveToWishlist = () => {
    const defaults = inferExplorePoiStopDefaults(category, subtypeKey, poi);
    addUnassignedStopFromPoi(poi, defaults);
    onClose();
  };

  const handleSetHotel = (scope: number | 'all') => {
    const sub = cfg.subtypes.find((s) => s.key === subtypeKey);
    const typeHint =
      sub && sub.key !== 'all' ? sub.label : poi.category || '精选住宿';
    setDayHotelFromPoi(scope, poi, typeHint);
    onClose();
  };

  return (
    <div className="absolute bottom-3 lg:bottom-5 left-3 right-3 lg:left-auto lg:right-14 lg:w-[356px] z-30 rounded-2xl bg-white/98 backdrop-blur-md shadow-2xl border border-slate-200/95 p-3.5 pointer-events-auto">
      <div className="flex items-start gap-3">
        <div className="relative w-18 h-18 sm:w-20 sm:h-20 shrink-0">
          <img
            src={coverSrc}
            alt={poi.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = makeFallbackCoverSvg(poi.name);
            }}
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover bg-slate-100 border border-slate-200/70"
          />
          <span
            className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[10px] font-bold text-white shadow-sm"
            style={{ backgroundColor: cfg.color }}
          >
            周边{cfg.label}
          </span>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-1.5">
            <h4 className="text-sm font-bold text-slate-900 leading-snug truncate">
              {poi.name}
            </h4>
            <button
              type="button"
              onClick={onClose}
              className="p-1 -mr-1 -mt-0.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0"
              title="关闭卡片"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
            {poi.rating !== undefined && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-bold border border-amber-200/70">
                <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                {poi.rating}分
              </span>
            )}
            {poi.cost !== undefined && poi.cost > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200/70">
                {category === 'hotel'
                  ? `参考 ¥${Math.round(poi.cost)}/晚`
                  : category === 'food'
                    ? `参考人均 ¥${Math.round(poi.cost)}`
                    : `门票参考 ¥${Math.round(poi.cost)}`}
              </span>
            )}
            {distanceToRouteMeters !== null && (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                距路线 {formatDistance(distanceToRouteMeters)}
              </span>
            )}
          </div>

          <div className="mt-1.5 text-[11px] text-slate-500 flex items-center gap-1 truncate">
            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
            <span className="truncate">{poi.address || poi.category}</span>
          </div>
          {poi.open_time && (
            <div className="mt-0.5 text-[10px] text-slate-400 truncate">
              开放时间：{poi.open_time}
            </div>
          )}
        </div>
      </div>

      {/* 全览态（全部路线）且多日行程时，支持点选要加入或替换哪一天 */}
      {activeDayIndex === 'all' && plan.days.length > 1 && (
        <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span className="text-[11px] text-slate-500 font-medium shrink-0">
            目标日程：
          </span>
          {plan.days.map((d) => {
            const active = targetDayIndex === d.day_index;
            return (
              <button
                key={d.day_index}
                type="button"
                onClick={() => setTargetDayIndex(d.day_index)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 transition ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Day {d.day_index}
              </button>
            );
          })}
        </div>
      )}

      {/* 底部动作栏：详情实拍 / 高德导航 / 顺路加入行程或替换酒店 */}
      <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleInspect}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            <Info className="w-3.5 h-3.5 text-slate-500" />
            详情
          </button>

          {coordOk && (
            <a
              href={buildAmapNavigationToUri(
                poi.location,
                poi.name,
                targetDayObj?.transportation ?? 'driving'
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              <Navigation className="w-3.5 h-3.5 text-blue-600" />
              导航
            </a>
          )}
        </div>

        {category === 'hotel' ? (
          <div className="flex items-center gap-1.5">
            {plan.days.length > 1 && (
              <button
                type="button"
                onClick={() => handleSetHotel('all')}
                className="px-2.5 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition"
              >
                设为全程
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSetHotel(targetDayIndex)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition"
            >
              <BedDouble className="w-3.5 h-3.5" />
              设为 Day {targetDayIndex} 住宿
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSaveToWishlist}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold transition"
              title="先暂存进待安排心愿单"
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-500" />
              待安排
            </button>
            <button
              type="button"
              onClick={handleSmartAddStop}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition"
            >
              <Plus className="w-3.5 h-3.5" />
              加入 Day {targetDayIndex}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
