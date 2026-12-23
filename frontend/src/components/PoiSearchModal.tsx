import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, PlusCircle, Search, X } from 'lucide-react';
import type { MealType, POIItem, StopKind } from '@/types/protocol';
import { searchPois } from '@/services/api';
import { ApiRequestError } from '@/services/http';
import { useTripStore } from '@/stores/tripStore';
import { isValidGcj02 } from '@/utils/geo';

export const PoiSearchModal: React.FC = () => {
  const dayIndex = useTripStore((s) => s.addingPoiForDayIndex);
  const tripPlan = useTripStore((s) => s.tripPlan);
  const selectedStopId = useTripStore((s) => s.selectedStopId);
  const setAddingPoiForDayIndex = useTripStore((s) => s.setAddingPoiForDayIndex);
  const addStopFromPoi = useTripStore((s) => s.addStopFromPoi);
  const addUnassignedStopFromPoi = useTripStore(
    (s) => s.addUnassignedStopFromPoi
  );

  const [keywords, setKeywords] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [aroundSelected, setAroundSelected] = useState(false);
  const [kind, setKind] = useState<StopKind>('attraction');
  const [mealType, setMealType] = useState<MealType>('lunch');

  const [results, setResults] = useState<POIItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 边界 #11：中文输入法 IME 合成保护，拼音未上屏期间绝不发搜索消耗高德配额
  const isComposingRef = useRef(false);

  const selectedStop = tripPlan?.days
    .flatMap((d) => d.stops)
    .find((s) => s.id === selectedStopId);

  useEffect(() => {
    if (dayIndex === null) {
      setKeywords('');
      setDebouncedQuery('');
      setResults([]);
      setError(null);
      return;
    }
    // 初次打开默认拉取当地热门候选
    setDebouncedQuery('特色');
  }, [dayIndex]);

  useEffect(() => {
    if (dayIndex === null || isComposingRef.current) return;
    const timer = window.setTimeout(() => {
      if (keywords.trim()) {
        setDebouncedQuery(keywords.trim());
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [keywords, dayIndex]);

  useEffect(() => {
    if (dayIndex === null || !tripPlan || !debouncedQuery) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const locParam =
      aroundSelected && selectedStop && isValidGcj02(selectedStop.location)
        ? `${selectedStop.location.lng},${selectedStop.location.lat}`
        : undefined;

    searchPois(
      {
        keywords: debouncedQuery,
        city: tripPlan.city,
        location: locParam,
        limit: 10,
      },
      controller.signal
    )
      .then((items) => {
        setResults(items);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof ApiRequestError && err.isCancelled) return;
        setError(err instanceof Error ? err.message : '搜索失败');
        setLoading(false);
      });

    return () => controller.abort();
  }, [debouncedQuery, aroundSelected, dayIndex, tripPlan, selectedStop]);

  if (dayIndex === null || !tripPlan) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[88dvh] sm:max-h-[85vh] flex flex-col overflow-hidden pb-safe">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {dayIndex === 'unassigned'
                ? `搜索高德地点暂存至「待安排」（${tripPlan.city}）`
                : `搜索高德真实地点加入 Day ${dayIndex}（${tripPlan.city}）`}
            </h3>
            <p className="text-[11px] text-slate-500">
              {dayIndex === 'unassigned'
                ? '先收藏进心愿单，之后可随时一键顺路分配到各天日程'
                : '加入后自动顺路插入、更新预算并重绘真实道路折线'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAddingPoiForDayIndex(null)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              autoFocus={typeof window !== 'undefined' && window.innerWidth >= 640}
              value={keywords}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                const v = e.currentTarget.value.trim();
                if (v) setDebouncedQuery(v);
              }}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder={`输入${tripPlan.city}景点、博物馆、老字号小吃...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium">作为：</span>
              <button
                type="button"
                onClick={() => setKind('attraction')}
                className={`px-2.5 py-1 rounded-lg border font-medium ${
                  kind === 'attraction'
                    ? 'bg-blue-50 border-blue-500 text-blue-700'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                📍 景点
              </button>
              <button
                type="button"
                onClick={() => setKind('meal')}
                className={`px-2.5 py-1 rounded-lg border font-medium ${
                  kind === 'meal'
                    ? 'bg-orange-50 border-orange-500 text-orange-700'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                🍜 餐饮
              </button>
              {kind === 'meal' && (
                <select
                  value={mealType}
                  onChange={(e) => setMealType(e.target.value as MealType)}
                  className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                >
                  <option value="breakfast">早餐</option>
                  <option value="lunch">午餐</option>
                  <option value="dinner">晚餐</option>
                  <option value="snack">小吃/茶歇</option>
                </select>
              )}
            </div>

            {selectedStop && isValidGcj02(selectedStop.location) && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aroundSelected}
                  onChange={(e) => setAroundSelected(e.target.checked)}
                />
                <span>搜「{selectedStop.name.slice(0, 6)}」周边</span>
              </label>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loading && (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              正在检索高德真实地点...
            </div>
          )}

          {!loading && error && (
            <div className="py-6 text-center text-xs text-red-600">{error}</div>
          )}

          {!loading && !error && results.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-400">
              未找到匹配地点，请换个关键词试试
            </div>
          )}

          {!loading &&
            results.map((poi) => (
              <div
                key={poi.poi_id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200/80 hover:border-blue-300 hover:bg-blue-50/20 transition"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {poi.name}
                    </span>
                    {poi.rating && (
                      <span className="text-[11px] font-bold text-amber-600 shrink-0">
                        ★ {poi.rating}
                      </span>
                    )}
                    {poi.cost !== undefined && (
                      <span className="text-[11px] text-slate-500 shrink-0">
                        约 ¥{poi.cost}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                    <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">
                      {poi.category} · {poi.address}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (dayIndex === 'unassigned') {
                      addUnassignedStopFromPoi(poi, {
                        kind,
                        mealType: kind === 'meal' ? mealType : undefined,
                        cost: poi.cost ?? 0,
                        visitDuration: kind === 'meal' ? 60 : 90,
                      });
                    } else {
                      addStopFromPoi(dayIndex, poi, {
                        kind,
                        mealType: kind === 'meal' ? mealType : undefined,
                        cost: poi.cost ?? 0,
                        visitDuration: kind === 'meal' ? 60 : 90,
                        smartInsert: true,
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0 transition"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  {dayIndex === 'unassigned' ? '暂存' : '顺路加入'}
                </button>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
};
