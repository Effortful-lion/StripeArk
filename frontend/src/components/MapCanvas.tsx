import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronUp,
  Compass,
  Info,
  KeyRound,
  LocateFixed,
  MapPin,
  Maximize2,
  Navigation,
} from 'lucide-react';
import { AmapLoadError, loadAmapSdk } from '@/map/amapLoader';
import { MapController } from '@/map/MapController';
import { searchPois } from '@/services/api';
import { useTripStore } from '@/stores/tripStore';
import type { POIItem } from '@/types/protocol';
import {
  formatDistance,
  formatDuration,
  getDayColor,
} from '@/utils/format';
import {
  buildAmapMarkerUri,
  buildAmapNavigationToUri,
  isValidGcj02,
} from '@/utils/geo';
import {
  collectExistingItineraryKeys,
  computeExploreSearchAnchor,
  computeMinDistanceToRoute,
  createInitialExploreFilters,
  EXPLORE_CATEGORIES,
  getExploreCategoryConfig,
  type ExploreCategoryKey,
  type ExploreFilterMap,
  type ExplorePoiEntry,
} from '@/utils/mapExplore';
import { ExplorePoiActionCard, MapExploreFilterBar } from './MapExploreBar';

// 会话级周边探索 POI 缓存（同一城市 1km 网格 + 分类子类不重复发高德请求）
const exploreSearchCache = new Map<string, POIItem[]>();

/**
 * 边界 #14 & #2：React.memo 物理隔离聊天流，StrictMode 双次挂载安全销毁防 WebGL 泄漏，并支持半屏/全屏弹性尺寸自校准
 */
export const MapCanvas: React.FC = React.memo(function MapCanvasInner() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<MapController | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);

  const [mapLoadError, setMapLoadError] = useState<AmapLoadError | null>(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [mapEpoch, setMapEpoch] = useState(0);

  // 周边四分类探索图层状态
  const [exploreFilters, setExploreFilters] = useState<ExploreFilterMap>(() =>
    createInitialExploreFilters()
  );
  const [rawExplorePois, setRawExplorePois] = useState<
    Partial<Record<ExploreCategoryKey, POIItem[]>>
  >({});
  const [exploreLoading, setExploreLoading] = useState<
    Partial<Record<ExploreCategoryKey, boolean>>
  >({});
  const [selectedExplorePoiId, setSelectedExplorePoiId] = useState<
    string | null
  >(null);

  const tripPlan = useTripStore((s) => s.tripPlan);
  const activeDayIndex = useTripStore((s) => s.activeDayIndex);
  const selectedStopId = useTripStore((s) => s.selectedStopId);
  const mobileSheetSnap = useTripStore((s) => s.mobileSheetSnap);
  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);
  const setItinerarySubView = useTripStore((s) => s.setItinerarySubView);
  const setSelectedStopId = useTripStore((s) => s.setSelectedStopId);
  const setInspectingPoi = useTripStore((s) => s.setInspectingPoi);
  const setMobileSheetSnap = useTripStore((s) => s.setMobileSheetSnap);
  const setToastNotice = useTripStore((s) => s.setToastNotice);

  // 移动端全屏地图模式标志（桌面端 lg 以上始终在 CSS 中展示完整控件）
  const isMobileFullMap = mobileSheetSnap === 'map';

  // 切换目的地城市或清空行程时重置周边探索图层，保持新行程地图清爽
  const currentCity = tripPlan?.city ?? '';
  useEffect(() => {
    setExploreFilters(createInitialExploreFilters());
    setRawExplorePois({});
    setExploreLoading({});
    setSelectedExplorePoiId(null);
  }, [currentCity]);

  // 初始化高德地图实例并通过 subscribe 驱动命令式更新
  useEffect(() => {
    let disposed = false;
    let unsubStore: (() => void) | null = null;
    let contextLostFlag = false;
    let resizeRaf = 0;

    const containerEl = containerRef.current;
    const handleContextLost = () => {
      contextLostFlag = true;
      if (document.visibilityState === 'visible' && !disposed) {
        window.setTimeout(() => {
          if (!disposed) setMapEpoch((n) => n + 1);
        }, 300);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !disposed) {
        if (contextLostFlag) {
          setMapEpoch((n) => n + 1);
        } else {
          controllerRef.current?.resize();
        }
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && containerEl
        ? new ResizeObserver(() => {
            window.cancelAnimationFrame(resizeRaf);
            resizeRaf = window.requestAnimationFrame(() => {
              controllerRef.current?.resize();
            });
          })
        : null;
    if (containerEl && resizeObserver) {
      resizeObserver.observe(containerEl);
    }

    containerEl?.addEventListener('webglcontextlost', handleContextLost, true);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    async function boot() {
      try {
        const AMap = await loadAmapSdk();
        if (disposed || !containerRef.current) return;

        const ctrl = new MapController(AMap, containerRef.current, {
          onSelectStop: (stop) => {
            setSelectedExplorePoiId(null);
            useTripStore.getState().setSelectedStopId(stop.id);
          },
          onInspectPoi: (poiId, stop) => {
            useTripStore.getState().setInspectingPoi({ poiId, fallbackStop: stop });
          },
          onSelectExplorePoi: (entry) => {
            setSelectedExplorePoiId(entry ? entry.poi.poi_id : null);
          },
        });
        controllerRef.current = ctrl;
        setIsMapReady(true);
        setMapLoadError(null);

        const initState = useTripStore.getState();
        ctrl.syncScene({
          plan: initState.tripPlan,
          activeDayIndex: initState.activeDayIndex,
          selectedStopId: initState.selectedStopId,
          hoveredStopId: initState.hoveredStopId,
        });

        let prevSelected = initState.selectedStopId;

        unsubStore = useTripStore.subscribe((state) => {
          ctrl.syncScene({
            plan: state.tripPlan,
            activeDayIndex: state.activeDayIndex,
            selectedStopId: state.selectedStopId,
            hoveredStopId: state.hoveredStopId,
          });
          if (state.selectedStopId && state.selectedStopId !== prevSelected) {
            prevSelected = state.selectedStopId;
            setSelectedExplorePoiId(null);
            ctrl.focusStop(state.selectedStopId, state.tripPlan);
          } else if (!state.selectedStopId) {
            prevSelected = null;
          }
        });
      } catch (err) {
        if (disposed) return;
        const wrapped =
          err instanceof AmapLoadError
            ? err
            : new AmapLoadError(
                'AUTH_OR_NETWORK',
                err instanceof Error ? err.message : '地图加载失败'
              );
        setMapLoadError(wrapped);
      }
    }

    void boot();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(resizeRaf);
      resizeObserver?.disconnect();
      containerEl?.removeEventListener('webglcontextlost', handleContextLost, true);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (unsubStore) unsubStore();
      if (controllerRef.current) {
        controllerRef.current.destroy();
        controllerRef.current = null;
      }
    };
  }, [mapEpoch]);

  // 移动端半屏/全屏抽屉高度档位切换后，校准画布并自动将当前路线/焦点站居中到可见视窗
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ctrl = controllerRef.current;
      if (!ctrl) return;
      ctrl.resize();
      const st = useTripStore.getState();
      if (st.selectedStopId && st.tripPlan) {
        ctrl.focusStop(st.selectedStopId, st.tripPlan);
      } else {
        ctrl.fitCurrentScene();
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [mobileSheetSnap]);

  const exploreAnchor = useMemo(
    () => computeExploreSearchAnchor(tripPlan, activeDayIndex),
    [tripPlan, activeDayIndex]
  );

  const anchorCacheKey = exploreAnchor?.cacheGridKey ?? '';
  const anchorCity = exploreAnchor?.city ?? '';
  const anchorLocationStr = exploreAnchor?.locationStr;

  useEffect(() => {
    if (!anchorCity || !anchorCacheKey) return;

    const controllers: AbortController[] = [];

    for (const catCfg of EXPLORE_CATEGORIES) {
      const catKey = catCfg.key;
      const st = exploreFilters[catKey];
      if (!st.enabled) continue;

      const sub =
        catCfg.subtypes.find((s) => s.key === st.subtypeKey) ??
        catCfg.subtypes[0];
      const fullCacheKey = `${anchorCacheKey}::${catKey}::${sub.key}`;
      const cached = exploreSearchCache.get(fullCacheKey);
      if (cached) {
        setRawExplorePois((prev) =>
          prev[catKey] === cached ? prev : { ...prev, [catKey]: cached }
        );
        setExploreLoading((prev) =>
          prev[catKey] ? { ...prev, [catKey]: false } : prev
        );
        continue;
      }

      const ac = new AbortController();
      controllers.push(ac);
      setExploreLoading((prev) => ({ ...prev, [catKey]: true }));

      searchPois(
        {
          keywords: sub.keywords,
          city: anchorCity,
          location: anchorLocationStr,
          limit: 18,
        },
        ac.signal
      )
        .then((items) => {
          exploreSearchCache.set(fullCacheKey, items);
          setRawExplorePois((prev) => ({ ...prev, [catKey]: items }));
          setExploreLoading((prev) => ({ ...prev, [catKey]: false }));
        })
        .catch((err) => {
          if (ac.signal.aborted) return;
          setExploreLoading((prev) => ({ ...prev, [catKey]: false }));
          setToastNotice(
            `加载周边${catCfg.label}失败：${
              err instanceof Error ? err.message : '请稍后重试'
            }`
          );
        });
    }

    return () => {
      for (const ac of controllers) ac.abort();
    };
  }, [
    anchorCacheKey,
    anchorCity,
    anchorLocationStr,
    exploreFilters.attraction.enabled,
    exploreFilters.attraction.subtypeKey,
    exploreFilters.hotel.enabled,
    exploreFilters.hotel.subtypeKey,
    exploreFilters.food.enabled,
    exploreFilters.food.subtypeKey,
    exploreFilters.shopping.enabled,
    exploreFilters.shopping.subtypeKey,
    setToastNotice,
  ]);

  const { visibleExploreEntries, categoryCounts } = useMemo(() => {
    const counts: Partial<Record<ExploreCategoryKey, number>> = {};
    const entries: ExplorePoiEntry[] = [];
    if (!tripPlan || !exploreAnchor) {
      return { visibleExploreEntries: entries, categoryCounts: counts };
    }

    const existing = collectExistingItineraryKeys(tripPlan);
    const seenAcrossCats = new Set<string>();

    for (const catCfg of EXPLORE_CATEGORIES) {
      const catKey = catCfg.key;
      const st = exploreFilters[catKey];
      if (!st.enabled) continue;

      const rawList = rawExplorePois[catKey] ?? [];
      let catValidCount = 0;

      for (const poi of rawList) {
        if (!poi.poi_id || !isValidGcj02(poi.location)) continue;
        if (
          existing.poiIds.has(poi.poi_id) ||
          existing.names.has(poi.name.trim().toLowerCase())
        ) {
          continue;
        }
        if (st.minRating > 0 && (poi.rating ?? 0) < st.minRating) {
          continue;
        }
        if (seenAcrossCats.has(poi.poi_id)) continue;

        seenAcrossCats.add(poi.poi_id);
        catValidCount += 1;
        entries.push({
          category: catKey,
          poi,
          distanceToRouteMeters: computeMinDistanceToRoute(
            poi.location,
            exploreAnchor.routePoints
          ),
        });
      }
      counts[catKey] = catValidCount;
    }

    return { visibleExploreEntries: entries, categoryCounts: counts };
  }, [tripPlan, exploreAnchor, exploreFilters, rawExplorePois]);

  const activeExploreEntry = useMemo(
    () =>
      selectedExplorePoiId
        ? visibleExploreEntries.find(
            (e) => e.poi.poi_id === selectedExplorePoiId
          ) ?? null
        : null,
    [selectedExplorePoiId, visibleExploreEntries]
  );

  useEffect(() => {
    if (!isMapReady || !controllerRef.current) return;
    controllerRef.current.syncExplorePois(
      visibleExploreEntries,
      activeExploreEntry ? activeExploreEntry.poi.poi_id : null
    );
  }, [isMapReady, visibleExploreEntries, activeExploreEntry, mapEpoch]);

  const handleToggleExploreCategory = useCallback((cat: ExploreCategoryKey) => {
    setExploreFilters((prev) => {
      const nextEnabled = !prev[cat].enabled;
      return {
        ...prev,
        [cat]: { ...prev[cat], enabled: nextEnabled },
      };
    });
  }, []);

  const handleUpdateExploreFilter = useCallback(
    (
      cat: ExploreCategoryKey,
      patch: { minRating?: number; subtypeKey?: string }
    ) => {
      setExploreFilters((prev) => ({
        ...prev,
        [cat]: {
          ...prev[cat],
          ...patch,
          enabled: true,
        },
      }));
    },
    []
  );

  const handleClearAllExplore = useCallback(() => {
    setSelectedExplorePoiId(null);
    setExploreFilters((prev) => ({
      attraction: { ...prev.attraction, enabled: false },
      hotel: { ...prev.hotel, enabled: false },
      food: { ...prev.food, enabled: false },
      shopping: { ...prev.shopping, enabled: false },
    }));
  }, []);

  useEffect(() => {
    if (!selectedStopId || !carouselRef.current) return;
    const card = carouselRef.current.querySelector<HTMLElement>(
      `[data-carousel-stop="${CSS.escape(selectedStopId)}"]`
    );
    card?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [selectedStopId]);

  const handleResetView = () => {
    controllerRef.current?.fitCurrentScene();
  };

  const handleToggle3D = () => {
    const next = !is3D;
    setIs3D(next);
    controllerRef.current?.set3DView(next);
  };

  const handlePreview = () => {
    const ctrl = controllerRef.current;
    if (!ctrl || !tripPlan) return;
    if (previewing) {
      ctrl.stopRoutePreview();
      setPreviewing(false);
      return;
    }
    const day =
      activeDayIndex === 'all'
        ? tripPlan.days[0]
        : tripPlan.days.find((d) => d.day_index === activeDayIndex);
    if (!day) return;
    setPreviewing(true);
    ctrl.startRoutePreview(day, () => setPreviewing(false));
  };

  useEffect(() => {
    controllerRef.current?.stopRoutePreview();
    setPreviewing(false);
  }, [activeDayIndex, tripPlan?.plan_id]);

  const visibleDays = !tripPlan
    ? []
    : activeDayIndex === 'all'
      ? tripPlan.days
      : tripPlan.days.filter((d) => d.day_index === activeDayIndex);

  const flatCarouselStops = visibleDays.flatMap((d) =>
    d.stops.map((stop, idx) => ({
      day: d,
      stop,
      order: idx + 1,
      showDayPrefix: activeDayIndex === 'all' && (tripPlan?.days.length ?? 0) > 1,
    }))
  );

  return (
    <div className="relative h-full w-full bg-slate-100 overflow-hidden select-none no-print">
      {/* 手机半屏迷你地图态（!isMobileFullMap）：仅在右上角留一枚清爽「全屏地图·周边探索」胶囊，把 36% 迷你地图视野完全让给路线 */}
      {tripPlan && !isMobileFullMap && isMapReady && !mapLoadError && (
        <div className="lg:hidden absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-white/95 backdrop-blur border border-slate-200 shadow text-blue-600"
            title="居中当前路线"
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMobileSheetSnap('map')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 backdrop-blur border border-slate-200 shadow text-[11px] font-bold text-slate-800"
          >
            <Maximize2 className="w-3 h-3 text-blue-600" />
            <span>大地图·周边探索</span>
          </button>
        </div>
      )}

      {/* 完整悬浮控件区（桌面端 >= lg 常驻展示；手机端在全屏大地图态展示） */}
      {tripPlan && tripPlan.days.length > 0 && (
        <div
          className={`${
            isMobileFullMap ? 'flex' : 'hidden lg:flex'
          } absolute top-2.5 sm:top-3 left-2.5 sm:left-3 right-2.5 sm:right-3 z-20 flex-col gap-2 pointer-events-none`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="max-w-full overflow-x-auto no-scrollbar flex items-center gap-1.5 bg-white/95 backdrop-blur shadow-md border border-slate-200/80 rounded-full px-2 py-1.5 pointer-events-auto">
              <button
                type="button"
                onClick={() => {
                  setItinerarySubView('days');
                  setActiveDayIndex('all');
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  activeDayIndex === 'all'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                全部 ({tripPlan.days.length}天)
              </button>
              {tripPlan.days.map((d) => {
                const c = getDayColor(d.day_index);
                const isSelected = activeDayIndex === d.day_index;
                return (
                  <button
                    key={d.day_index}
                    type="button"
                    onClick={() => {
                      setItinerarySubView('days');
                      setActiveDayIndex(d.day_index);
                    }}
                    style={
                      isSelected
                        ? { backgroundColor: c.main, color: '#ffffff' }
                        : undefined
                    }
                    className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                      isSelected ? 'shadow-sm' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: isSelected ? '#ffffff' : c.main }}
                    />
                    Day {d.day_index}
                  </button>
                );
              })}
            </div>

            {isMapReady && !mapLoadError && (
              <div className="hidden sm:flex items-center gap-1.5 pointer-events-auto shrink-0">
                <button
                  type="button"
                  onClick={handleToggle3D}
                  className="inline-flex items-center gap-1 bg-white/95 backdrop-blur hover:bg-white text-slate-700 border border-slate-200 shadow-md rounded-full px-3 py-1.5 text-xs font-medium transition"
                  title="切换 3D 倾斜视角 / 2D 俯视视角"
                >
                  {is3D ? '3D 倾斜' : '2D 俯视'}
                </button>
                <button
                  type="button"
                  onClick={handlePreview}
                  disabled={!tripPlan || tripPlan.days.length === 0}
                  className={`inline-flex items-center gap-1 backdrop-blur border shadow-md rounded-full px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                    previewing
                      ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                      : 'bg-white/95 hover:bg-white text-slate-700 border-slate-200'
                  }`}
                  title="沿当天站点顺序飞行预览路线"
                >
                  {previewing ? '■ 停止' : '▶ 预览'}
                </button>
                <button
                  type="button"
                  onClick={handleResetView}
                  className="inline-flex items-center gap-1 bg-white/95 backdrop-blur hover:bg-white text-slate-700 border border-slate-200 shadow-md rounded-full px-3 py-1.5 text-xs font-medium transition"
                  title="缩放适应当前路线视野"
                >
                  <LocateFixed className="w-3.5 h-3.5 text-blue-600" />
                  <span>适应视野</span>
                </button>
              </div>
            )}
          </div>

          {isMapReady && !mapLoadError && (
            <div className="flex items-start justify-between gap-2">
              <MapExploreFilterBar
                filters={exploreFilters}
                loadingMap={exploreLoading}
                countsMap={categoryCounts}
                onToggleCategory={handleToggleExploreCategory}
                onUpdateFilter={handleUpdateExploreFilter}
                onClearAll={handleClearAllExplore}
              />

              <div className="flex sm:hidden items-center gap-1.5 pointer-events-auto shrink-0">
                <button
                  type="button"
                  onClick={handleToggle3D}
                  className="inline-flex items-center gap-1 bg-white/95 backdrop-blur text-slate-700 border border-slate-200 shadow-md rounded-full px-2.5 py-1.5 text-xs font-medium"
                >
                  {is3D ? '3D' : '2D'}
                </button>
                <button
                  type="button"
                  onClick={handlePreview}
                  disabled={!tripPlan || tripPlan.days.length === 0}
                  className={`inline-flex items-center gap-1 backdrop-blur border shadow-md rounded-full px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 ${
                    previewing
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white/95 text-slate-700 border-slate-200'
                  }`}
                >
                  {previewing ? '■ 停止' : '▶ 预览'}
                </button>
                <button
                  type="button"
                  onClick={handleResetView}
                  className="inline-flex items-center gap-1 bg-white/95 backdrop-blur text-slate-700 border border-slate-200 shadow-md rounded-full px-2.5 py-1.5 text-xs font-medium"
                >
                  <LocateFixed className="w-3.5 h-3.5 text-blue-600" />
                  <span>全览</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 高德 WebGL 挂载容器 */}
      <div ref={containerRef} className="h-full w-full" />

      {/* 点击周边探索钉弹出的操作卡（顺路加站 / 待安排 / 更换住宿 / 查看详情） */}
      {isMapReady && !mapLoadError && tripPlan && activeExploreEntry && (
        <ExplorePoiActionCard
          entry={activeExploreEntry}
          plan={tripPlan}
          activeDayIndex={activeDayIndex}
          subtypeKey={exploreFilters[activeExploreEntry.category].subtypeKey}
          onClose={() => setSelectedExplorePoiId(null)}
        />
      )}

      {/* 移动端全屏地图态专属：底部横向跟手站点滑卡 + 返回半屏攻略胶囊 */}
      {isMapReady &&
        !mapLoadError &&
        isMobileFullMap &&
        !activeExploreEntry && (
          <div className="lg:hidden absolute bottom-3 left-0 right-0 z-20 space-y-2 pb-safe">
            <div className="flex justify-center px-3">
              <button
                type="button"
                onClick={() => setMobileSheetSnap('half')}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-slate-900/90 text-white text-xs font-bold shadow-lg backdrop-blur"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                <span>上拉返回行程与攻略</span>
              </button>
            </div>

            {flatCarouselStops.length > 0 && (
              <div
                ref={carouselRef}
                className="flex items-stretch gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar px-3"
              >
                {flatCarouselStops.map(({ day, stop, order, showDayPrefix }) => {
                  const c = getDayColor(day.day_index);
                  const active = selectedStopId === stop.id;
                  const coordOk = isValidGcj02(stop.location);
                  return (
                    <div
                      key={stop.id}
                      data-carousel-stop={stop.id}
                      onClick={() => setSelectedStopId(stop.id)}
                      className={`snap-center shrink-0 w-[268px] rounded-2xl bg-white/95 backdrop-blur shadow-lg border p-3 transition cursor-pointer ${
                        active
                          ? 'border-blue-500 ring-2 ring-blue-200'
                          : 'border-slate-200/90'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="px-1.5 py-0.5 rounded-full text-[10px] font-bold text-white shrink-0"
                            style={{ backgroundColor: c.main }}
                          >
                            {showDayPrefix ? `D${day.day_index}·${order}` : order}
                          </span>
                          {stop.start_time && (
                            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                              {stop.start_time}
                            </span>
                          )}
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {stop.name}
                          </span>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-500 truncate mt-1">
                        {stop.address || stop.description}
                      </p>

                      <div
                        className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-slate-100 text-[11px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setInspectingPoi({
                              poiId: stop.poi_id || stop.id,
                              fallbackStop: stop,
                            })
                          }
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-600 font-medium py-0.5"
                        >
                          <Info className="w-3.5 h-3.5" />
                          详情与实拍
                        </button>

                        {coordOk && (
                          <a
                            href={buildAmapNavigationToUri(
                              stop.location,
                              stop.name,
                              day.transportation
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold shadow-sm"
                          >
                            <Navigation className="w-3 h-3" />
                            一键导航
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

      {/* 桌面端底部图例条 */}
      {isMapReady && !mapLoadError && tripPlan && (
        <div className="hidden lg:flex absolute bottom-4 left-3 z-20 items-center gap-3 bg-white/90 backdrop-blur border border-slate-200/80 shadow-sm rounded-lg px-3 py-1.5 text-[11px] text-slate-600 pointer-events-none">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-1 bg-blue-600 rounded-full inline-block" />
            驾车/公交贴路实线
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-orange-500 inline-block" />
            步行贴路虚线
          </span>
          <span className="inline-flex items-center gap-1">🏨 推荐住宿</span>
          {visibleExploreEntries.length > 0 && (
            <span className="inline-flex items-center gap-1.5 pl-1 border-l border-slate-200">
              {EXPLORE_CATEGORIES.filter((c) => exploreFilters[c.key].enabled).map(
                (c) => (
                  <span key={c.key} className="inline-flex items-center gap-1">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: c.color }}
                    />
                    周边{getExploreCategoryConfig(c.key).label}
                  </span>
                )
              )}
            </span>
          )}
        </div>
      )}

      {/* 边界 #1：未配置或填错高德 JS Key 时的优雅排障与路线拓扑预览视图 */}
      {mapLoadError && (
        <div className="absolute inset-0 z-10 bg-slate-50/95 backdrop-blur-sm overflow-y-auto p-4 sm:p-6 pt-14 flex flex-col items-center justify-start">
          <div className="max-w-xl w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-5 mb-5">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600 shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="text-sm min-w-0">
                <h3 className="font-bold text-slate-900 text-base">
                  待填入高德前端 JS API Key 解锁 3D 交互底图
                </h3>
                <p className="text-slate-600 mt-1 text-xs leading-relaxed">
                  {mapLoadError.message}
                </p>
                <div className="mt-3 bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs text-slate-700 space-y-1.5">
                  <p className="font-semibold text-slate-900">本地 1 分钟配置步骤（个人认证 0 元）：</p>
                  <p>1. 登录高德开放平台控制台，添加 Key 时服务平台务必选 <strong>Web端 (JS API)</strong>。</p>
                  <p>2. 在项目根目录新建 <code className="bg-slate-200/70 px-1.5 py-0.5 rounded">.env.local</code> 并填入：</p>
                  <pre className="bg-slate-900 text-slate-100 p-2.5 rounded-lg overflow-x-auto text-[11px] leading-relaxed">
{`VITE_AMAP_JS_KEY=你的Web端JS_API_Key
VITE_AMAP_SECURITY_CODE=你的安全密钥securityJsCode`}
                  </pre>
                </div>
              </div>
            </div>
          </div>

          {tripPlan && visibleDays.length > 0 && (
            <div className="max-w-xl w-full space-y-4">
              {visibleDays.map((day) => {
                const c = getDayColor(day.day_index);
                return (
                  <div
                    key={day.day_index}
                    className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span
                        className="text-xs font-bold px-2.5 py-1 rounded-full text-white"
                        style={{ backgroundColor: c.main }}
                      >
                        Day {day.day_index} 路线拓扑预览
                      </span>
                      <span className="text-xs text-slate-500">{day.date}</span>
                    </div>
                    <div className="space-y-2">
                      {day.stops.map((stop, idx) => {
                        const seg = day.route_segments?.find(
                          (s) => s.from_index === idx && s.to_index === idx + 1
                        );
                        return (
                          <div key={stop.id}>
                            <div className="flex items-center justify-between bg-slate-50 hover:bg-slate-100/80 border border-slate-200/70 rounded-xl px-3 py-2 transition">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="w-5 h-5 rounded-full text-[11px] font-bold text-white flex items-center justify-center shrink-0"
                                  style={{ backgroundColor: c.main }}
                                >
                                  {idx + 1}
                                </span>
                                <div className="truncate">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {stop.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {isValidGcj02(stop.location)
                                      ? `GCJ-02 (${stop.location.lng.toFixed(4)}, ${stop.location.lat.toFixed(4)})`
                                      : '坐标待确认'}
                                  </div>
                                </div>
                              </div>
                              {isValidGcj02(stop.location) && (
                                <a
                                  href={buildAmapMarkerUri(stop.location, stop.name)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 shrink-0 ml-2"
                                >
                                  <Navigation className="w-3.5 h-3.5" />
                                  高德查看
                                </a>
                              )}
                            </div>
                            {seg && (
                              <div className="pl-5 py-1 text-[11px] text-slate-500 flex items-center gap-1.5">
                                <Compass className="w-3 h-3 text-slate-400" />
                                <span>
                                  {formatDistance(seg.distance)} · 约 {formatDuration(seg.duration)}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {day.stops.length === 0 && (
                        <div className="text-xs text-slate-400 py-3 text-center flex items-center justify-center gap-1">
                          <MapPin className="w-3 h-3" />
                          当日暂无站点
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
