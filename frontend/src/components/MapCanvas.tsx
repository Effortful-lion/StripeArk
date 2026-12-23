import React, { useEffect, useRef, useState } from 'react';
import { Compass, KeyRound, LocateFixed, MapPin, Navigation } from 'lucide-react';
import { AmapLoadError, loadAmapSdk } from '@/map/amapLoader';
import { MapController } from '@/map/MapController';
import { useTripStore } from '@/stores/tripStore';
import {
  formatDistance,
  formatDuration,
  getDayColor,
} from '@/utils/format';
import { buildAmapMarkerUri, isValidGcj02 } from '@/utils/geo';

/**
 * 边界 #14 & #2：React.memo 物理隔离聊天流，StrictMode 双次挂载安全销毁防 WebGL 泄漏
 */
export const MapCanvas: React.FC = React.memo(function MapCanvasInner() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<MapController | null>(null);

  const [mapLoadError, setMapLoadError] = useState<AmapLoadError | null>(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [previewing, setPreviewing] = useState(false);

  const tripPlan = useTripStore((s) => s.tripPlan);
  const activeDayIndex = useTripStore((s) => s.activeDayIndex);
  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);

  // 初始化高德地图实例并通过 subscribe 驱动命令式更新
  useEffect(() => {
    let disposed = false;
    let unsubStore: (() => void) | null = null;

    async function boot() {
      try {
        const AMap = await loadAmapSdk();
        if (disposed || !containerRef.current) return;

        const ctrl = new MapController(AMap, containerRef.current, {
          onSelectStop: (stop) => {
            useTripStore.getState().setSelectedStopId(stop.id);
          },
          onInspectPoi: (poiId, stop) => {
            useTripStore.getState().setInspectingPoi({ poiId, fallbackStop: stop });
          },
        });
        controllerRef.current = ctrl;
        setIsMapReady(true);
        setMapLoadError(null);

        // 首次同步
        const initState = useTripStore.getState();
        ctrl.syncScene({
          plan: initState.tripPlan,
          activeDayIndex: initState.activeDayIndex,
          selectedStopId: initState.selectedStopId,
          hoveredStopId: initState.hoveredStopId,
        });

        let prevSelected = initState.selectedStopId;

        // 瞬态订阅 tripStore，不重新挂载 WebGL 画布
        unsubStore = useTripStore.subscribe((state) => {
          ctrl.syncScene({
            plan: state.tripPlan,
            activeDayIndex: state.activeDayIndex,
            selectedStopId: state.selectedStopId,
            hoveredStopId: state.hoveredStopId,
          });
          if (state.selectedStopId && state.selectedStopId !== prevSelected) {
            prevSelected = state.selectedStopId;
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
            : new AmapLoadError('AUTH_OR_NETWORK', err instanceof Error ? err.message : '地图加载失败');
        setMapLoadError(wrapped);
      }
    }

    void boot();

    return () => {
      disposed = true;
      if (unsubStore) unsubStore();
      if (controllerRef.current) {
        controllerRef.current.destroy();
        controllerRef.current = null;
      }
    };
  }, []);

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

  // 切换天数 / 切换行程时停止路线预览
  useEffect(() => {
    controllerRef.current?.stopRoutePreview();
    setPreviewing(false);
  }, [activeDayIndex, tripPlan?.plan_id]);

  const visibleDays =
    !tripPlan
      ? []
      : activeDayIndex === 'all'
        ? tripPlan.days
        : tripPlan.days.filter((d) => d.day_index === activeDayIndex);

  return (
    <div className="relative h-full w-full bg-slate-100 overflow-hidden select-none no-print">
      {/* 顶部悬浮天数过滤与视野重置栏 */}
      {tripPlan && tripPlan.days.length > 0 && (
        <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="flex flex-wrap items-center gap-1.5 bg-white/95 backdrop-blur shadow-md border border-slate-200/80 rounded-full px-2 py-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={() => setActiveDayIndex('all')}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                activeDayIndex === 'all'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              全部路线 ({tripPlan.days.length}天)
            </button>
            {tripPlan.days.map((d) => {
              const c = getDayColor(d.day_index);
              const isSelected = activeDayIndex === d.day_index;
              return (
                <button
                  key={d.day_index}
                  type="button"
                  onClick={() => setActiveDayIndex(d.day_index)}
                  style={
                    isSelected
                      ? { backgroundColor: c.main, color: '#ffffff' }
                      : undefined
                  }
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition ${
                    isSelected ? 'shadow-sm' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: isSelected ? '#ffffff' : c.main }}
                  />
                  Day {d.day_index}
                </button>
              );
            })}
          </div>

          {isMapReady && !mapLoadError && (
            <div className="flex items-center gap-1.5 pointer-events-auto flex-wrap justify-end">
              <button
                type="button"
                onClick={handleToggle3D}
                className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur hover:bg-white text-slate-700 border border-slate-200 shadow-md rounded-full px-3 py-1.5 text-xs font-medium transition"
                title="切换 3D 倾斜视角 / 2D 俯视视角"
              >
                {is3D ? '3D 倾斜' : '2D 俯视'}
              </button>
              <button
                type="button"
                onClick={handlePreview}
                disabled={!tripPlan || tripPlan.days.length === 0}
                className={`inline-flex items-center gap-1.5 backdrop-blur border shadow-md rounded-full px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                  previewing
                    ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                    : 'bg-white/95 hover:bg-white text-slate-700 border-slate-200'
                }`}
                title="沿当天站点顺序飞行预览路线"
              >
                {previewing ? '■ 停止预览' : '▶ 路线预览'}
              </button>
              <button
                type="button"
                onClick={handleResetView}
                className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur hover:bg-white text-slate-700 border border-slate-200 shadow-md rounded-full px-3 py-1.5 text-xs font-medium transition"
                title="缩放适应当前路线视野"
              >
                <LocateFixed className="w-3.5 h-3.5 text-blue-600" />
                适应视野
              </button>
            </div>
          )}
        </div>
      )}

      {/* 高德 WebGL 挂载容器 */}
      <div ref={containerRef} className="h-full w-full" />

      {/* 底部图例条 */}
      {isMapReady && !mapLoadError && tripPlan && (
        <div className="absolute bottom-4 left-3 z-20 flex items-center gap-3 bg-white/90 backdrop-blur border border-slate-200/80 shadow-sm rounded-lg px-3 py-1.5 text-[11px] text-slate-600 pointer-events-none">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-1 bg-blue-600 rounded-full inline-block" />
            驾车/公交贴路实线
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-orange-500 inline-block" />
            步行贴路虚线
          </span>
          <span className="inline-flex items-center gap-1">🏨 推荐住宿</span>
        </div>
      )}

      {/* 边界 #1：未配置或填错高德 JS Key 时的优雅排障与路线拓扑预览视图（绝不白屏崩溃） */}
      {mapLoadError && (
        <div className="absolute inset-0 z-10 bg-slate-50/95 backdrop-blur-sm overflow-y-auto p-6 pt-16 flex flex-col items-center justify-start">
          <div className="max-w-xl w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-5 mb-5">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600 shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="text-sm">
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
                  <p className="text-slate-500">重启 <code className="bg-slate-200/70 px-1 rounded">npm run dev</code> 即可渲染 3D 底图；下方已为你实时呈现当前路线拓扑与一键跳高德网页导航。</p>
                </div>
              </div>
            </div>
          </div>

          {/* 路线可视化拓扑降级预览（即便没填前端 Key 也能直观查看所有站点连线与高德外跳导航） */}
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
                                    {seg ? ` · 含 ${seg.path.length} 个道路折线点` : ''}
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
                                  {seg.instruction ? `（${seg.instruction}）` : ''}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {day.stops.length === 0 && (
                        <div className="text-xs text-slate-400 py-3 text-center flex items-center justify-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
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
