import type {
  AMapInfoWindowInstance,
  AMapMapInstance,
  AMapMarkerInstance,
  AMapPolylineInstance,
  AMapSDK,
} from '@/types/amap';
import type { DayPlan, Location, StopItem, TripPlan } from '@/types/protocol';
import {
  formatDistance,
  formatDuration,
  formatMealLabel,
  getDayColor,
} from '@/utils/format';
import { buildAmapMarkerUri, estimateDistanceMeters, isValidGcj02 } from '@/utils/geo';
import {
  getExploreCategoryConfig,
  type ExploreCategoryKey,
  type ExplorePoiEntry,
} from '@/utils/mapExplore';

export interface MapControllerCallbacks {
  onSelectStop: (stop: StopItem, dayIndex: number) => void;
  onInspectPoi: (poiId: string, stop: StopItem) => void;
  onSelectExplorePoi?: (entry: ExplorePoiEntry | null) => void;
}

interface StopMarkerRecord {
  marker: AMapMarkerInstance;
  stop: StopItem;
  dayIndex: number;
  orderNumber: number;
  showDayPrefix: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class MapController {
  private readonly AMap: AMapSDK;
  private readonly map: AMapMapInstance;
  private readonly callbacks: MapControllerCallbacks;
  private readonly infoWindow: AMapInfoWindowInstance;

  private stopRecords = new Map<string, StopMarkerRecord>();
  private extraOverlays: Array<AMapMarkerInstance | AMapPolylineInstance> = [];
  private exploreRecords = new Map<
    string,
    { marker: AMapMarkerInstance; entry: ExplorePoiEntry }
  >();
  private lastExploreKey = '';

  private lastPlanKey = '';
  private lastCameraKey = '';
  private isProgrammaticMove = false;
  private destroyed = false;

  constructor(
    AMap: AMapSDK,
    container: HTMLElement,
    callbacks: MapControllerCallbacks
  ) {
    this.AMap = AMap;
    this.callbacks = callbacks;

    this.map = new AMap.Map(container, {
      viewMode: '3D',
      pitch: 24,
      zoom: 12,
      center: [118.589421, 24.908853],
      mapStyle: 'amap://styles/normal',
      resizeEnable: true,
    });

    this.map.addControl(new AMap.Scale());
    this.map.addControl(new AMap.ToolBar({ position: 'RB' }));

    this.infoWindow = new AMap.InfoWindow({
      offset: new AMap.Pixel(0, -34),
      closeWhenClickMap: true,
    });

    this.map.on('click', () => {
      this.callbacks.onSelectExplorePoi?.(null);
    });

    this.bindPopupGlobalDelegate();
  }

  private bindPopupGlobalDelegate(): void {
    const win = window as unknown as Record<string, unknown>;
    win.__onTripInspectStop = (stopId: string) => {
      const rec = this.stopRecords.get(stopId);
      if (rec) {
        this.callbacks.onInspectPoi(rec.stop.poi_id || rec.stop.id, rec.stop);
      }
    };
  }

  /**
   * 同步最新行程、选中天数与高亮态
   * - 几何重绘仅跟踪空间点位、交通方式与路段折线签名（排除 updated_at，改门票/时长不闪屏、不关弹窗）
   * - 镜头自适应仅在行程切换、天数切换或站点/酒店空间点集变化时触发
   */
  syncScene(params: {
    plan: TripPlan | null;
    activeDayIndex: 'all' | number;
    selectedStopId: string | null;
    hoveredStopId: string | null;
  }): void {
    if (this.destroyed) return;
    const { plan, activeDayIndex, selectedStopId, hoveredStopId } = params;

    if (!plan || plan.days.length === 0) {
      this.clearSceneOverlays();
      this.lastPlanKey = '';
      this.lastCameraKey = '';
      return;
    }

    const visibleDays: DayPlan[] =
      activeDayIndex === 'all'
        ? plan.days
        : plan.days.filter((d) => d.day_index === activeDayIndex);

    const geometryKey = JSON.stringify({
      id: plan.plan_id,
      active: activeDayIndex,
      days: visibleDays.map((d) => ({
        di: d.day_index,
        m: d.transportation,
        h: d.hotel
          ? `${d.hotel.name}:${d.hotel.location?.lng},${d.hotel.location?.lat}`
          : '',
        s: d.stops.map(
          (s) => `${s.id}:${s.kind}:${s.name}:${s.location?.lng},${s.location?.lat}`
        ),
        r: (d.route_segments ?? []).map(
          (seg) =>
            `${seg.from_index}-${seg.to_index}:${seg.mode}:${seg.distance}:${
              seg.is_straight_fallback ? 'fb' : 'rd'
            }:${seg.path?.length ?? 0}`
        ),
      })),
    });

    const cameraKey = JSON.stringify({
      id: plan.plan_id,
      active: activeDayIndex,
      pts: visibleDays.map((d) => ({
        di: d.day_index,
        h: d.hotel ? `${d.hotel.location?.lng},${d.hotel.location?.lat}` : '',
        s: d.stops.map((s) => `${s.id}:${s.location?.lng},${s.location?.lat}`),
      })),
    });

    if (geometryKey !== this.lastPlanKey) {
      this.lastPlanKey = geometryKey;
      this.rebuildGeometry(plan, activeDayIndex);
      if (cameraKey !== this.lastCameraKey) {
        this.lastCameraKey = cameraKey;
        this.fitCurrentScene();
      }
    } else {
      for (const day of visibleDays) {
        for (const stop of day.stops) {
          const rec = this.stopRecords.get(stop.id);
          if (rec) {
            rec.stop = stop;
          }
        }
      }
    }

    this.refreshMarkerHighlightStyles(selectedStopId, hoveredStopId);
  }

  private clearSceneOverlays(): void {
    this.infoWindow.close();
    const toRemove: unknown[] = [
      ...Array.from(this.stopRecords.values()).map((r) => r.marker),
      ...this.extraOverlays,
    ];
    if (toRemove.length > 0) {
      this.map.remove(toRemove);
    }
    this.stopRecords.clear();
    this.extraOverlays = [];
  }

  private rebuildGeometry(plan: TripPlan, activeDayIndex: 'all' | number): void {
    this.clearSceneOverlays();

    const visibleDays: DayPlan[] =
      activeDayIndex === 'all'
        ? plan.days
        : plan.days.filter((d) => d.day_index === activeDayIndex);

    const showDayPrefix = activeDayIndex === 'all' && plan.days.length > 1;
    const placedPositions: Location[] = [];
    const placedHotelKeys = new Set<string>();
    const batchOverlays: unknown[] = [];

    for (const day of visibleDays) {
      const color = getDayColor(day.day_index);

      this.buildDayPolylines(day, color.main, batchOverlays);

      if (day.hotel && isValidGcj02(day.hotel.location)) {
        const hotelDedupKey = `${day.hotel.name}::${day.hotel.location.lng.toFixed(4)},${day.hotel.location.lat.toFixed(4)}`;
        if (!placedHotelKeys.has(hotelDedupKey)) {
          placedHotelKeys.add(hotelDedupKey);
          const hotelMarker = new this.AMap.Marker({
            position: [day.hotel.location.lng, day.hotel.location.lat],
            offset: new this.AMap.Pixel(-16, -32),
            zIndex: 90,
            title: day.hotel.name,
            content: `<div style="display:flex;align-items:center;gap:4px;background:#0f172a;color:#fff;padding:4px 8px;border-radius:999px;font-size:11px;font-weight:600;box-shadow:0 4px 10px rgba(15,23,42,0.28);border:1.5px solid #fff;white-space:nowrap;">🏨 <span>${escapeHtml(
              day.hotel.name.slice(0, 10)
            )}</span></div>`,
          });
          this.extraOverlays.push(hotelMarker);
          batchOverlays.push(hotelMarker);
        }
      }

      day.stops.forEach((stop, idx) => {
        if (!isValidGcj02(stop.location)) return;

        const overlapCount = placedPositions.filter(
          (p) => estimateDistanceMeters(p, stop.location) < 15
        ).length;
        placedPositions.push(stop.location);

        const ringSlot = overlapCount % 4;
        const offsetX = -16 + ringSlot * 12;
        const offsetY = -34 - ringSlot * 10;

        const marker = new this.AMap.Marker({
          position: [stop.location.lng, stop.location.lat],
          offset: new this.AMap.Pixel(offsetX, offsetY),
          zIndex: 110 + idx,
          title: stop.name,
          content: this.renderStopBadgeHtml({
            stop,
            dayIndex: day.day_index,
            orderNumber: idx + 1,
            showDayPrefix,
            active: false,
          }),
        });

        marker.on('click', () => {
          this.callbacks.onSelectExplorePoi?.(null);
          this.callbacks.onSelectStop(stop, day.day_index);
          this.openStopInfoWindow(stop, day, idx);
        });

        this.stopRecords.set(stop.id, {
          marker,
          stop,
          dayIndex: day.day_index,
          orderNumber: idx + 1,
          showDayPrefix,
        });
        batchOverlays.push(marker);
      });
    }

    if (batchOverlays.length > 0) {
      this.map.add(batchOverlays);
    }
  }

  private buildDayPolylines(
    day: DayPlan,
    strokeColor: string,
    batchOverlays: unknown[]
  ): void {
    if (day.stops.length < 2) return;

    for (let i = 0; i < day.stops.length - 1; i++) {
      const fromStop = day.stops[i];
      const toStop = day.stops[i + 1];
      if (!isValidGcj02(fromStop.location) || !isValidGcj02(toStop.location)) {
        continue;
      }

      const straightDist = estimateDistanceMeters(fromStop.location, toStop.location);
      if (straightDist < 15) {
        continue;
      }

      const matchedSeg = day.route_segments?.find(
        (seg) => seg.from_index === i && seg.to_index === i + 1
      );

      const validPath = (matchedSeg?.path ?? []).filter(isValidGcj02);
      // 严禁把远距离 2 点保底直线伪装成贴路实线：必须点数 >= 3（或紧邻 < 180m）且未标记 is_straight_fallback
      const isRealRoadPolyline =
        !matchedSeg?.is_straight_fallback &&
        (validPath.length >= 3 || (validPath.length === 2 && straightDist < 180));

      if (isRealRoadPolyline) {
        const isWalking = (matchedSeg?.mode ?? day.transportation) === 'walking';
        const poly = new this.AMap.Polyline({
          path: validPath.map((p) => [p.lng, p.lat]),
          strokeColor,
          strokeWeight: isWalking ? 5 : 6,
          strokeOpacity: 0.9,
          strokeStyle: isWalking ? 'dashed' : 'solid',
          strokeDasharray: isWalking ? [10, 6] : undefined,
          lineJoin: 'round',
          lineCap: 'round',
          showDir: !isWalking,
          zIndex: 60,
        });
        this.extraOverlays.push(poly);
        batchOverlays.push(poly);
      } else {
        // 无路网降级或尚未算出真实贴路折线时，统一绘制诚实的灰色半透明虚线（无方向箭头）
        const fallbackPoly = new this.AMap.Polyline({
          path: [
            [fromStop.location.lng, fromStop.location.lat],
            [toStop.location.lng, toStop.location.lat],
          ],
          strokeColor: '#64748b',
          strokeWeight: 4,
          strokeOpacity: 0.65,
          strokeStyle: 'dashed',
          strokeDasharray: [8, 8],
          zIndex: 50,
        });
        this.extraOverlays.push(fallbackPoly);
        batchOverlays.push(fallbackPoly);
      }
    }
  }

  private renderStopBadgeHtml(opts: {
    stop: StopItem;
    dayIndex: number;
    orderNumber: number;
    showDayPrefix: boolean;
    active: boolean;
  }): string {
    const { stop, dayIndex, orderNumber, showDayPrefix, active } = opts;
    const color = getDayColor(dayIndex);
    const numText = showDayPrefix ? `D${dayIndex}·${orderNumber}` : String(orderNumber);
    const icon = stop.kind === 'meal' ? '🍜' : '📍';
    const scale = active ? 'transform:scale(1.12);' : '';
    const ring = active
      ? `box-shadow:0 0 0 4px ${color.light}, 0 8px 18px rgba(15,23,42,0.3);`
      : 'box-shadow:0 4px 10px rgba(15,23,42,0.22);';

    return `
      <div style="display:inline-flex;align-items:center;gap:5px;background:${color.main};color:#fff;padding:4px 9px 4px 7px;border-radius:999px;border:2px solid #fff;font-size:12px;font-weight:700;cursor:pointer;transition:transform 0.15s ease;white-space:nowrap;${scale}${ring}">
        <span style="background:rgba(255,255,255,0.22);padding:1px 6px;border-radius:999px;">${numText}</span>
        <span>${icon} ${escapeHtml(stop.name.slice(0, 11))}</span>
      </div>
    `;
  }

  private refreshMarkerHighlightStyles(
    selectedStopId: string | null,
    hoveredStopId: string | null
  ): void {
    for (const [id, rec] of this.stopRecords.entries()) {
      const isHighlighted = id === selectedStopId || id === hoveredStopId;
      rec.marker.setContent(
        this.renderStopBadgeHtml({
          stop: rec.stop,
          dayIndex: rec.dayIndex,
          orderNumber: rec.orderNumber,
          showDayPrefix: rec.showDayPrefix,
          active: isHighlighted,
        })
      );
      rec.marker.setzIndex(isHighlighted ? 260 : 110 + rec.orderNumber);
    }
  }

  private openStopInfoWindow(stop: StopItem, day: DayPlan, stopIdx: number): void {
    if (!isValidGcj02(stop.location)) return;
    const nextSeg = day.route_segments?.find(
      (s) => s.from_index === stopIdx && s.to_index === stopIdx + 1
    );
    const navUri = buildAmapMarkerUri(stop.location, stop.name);
    const tagText =
      stop.kind === 'meal' ? formatMealLabel(stop.meal_type) : '精选景点';

    const stepsSummary =
      nextSeg?.steps && nextSeg.steps.length > 0
        ? nextSeg.steps
            .map((st) => {
              const icon =
                st.kind === 'subway'
                  ? '🚇'
                  : st.kind === 'bus'
                    ? '🚌'
                    : st.kind === 'railway'
                      ? '🚄'
                      : st.kind === 'driving'
                        ? '🚗'
                        : '🚶';
              const stopsStr = st.from_stop
                ? `(${st.from_stop}${st.to_stop ? `→${st.to_stop}` : ''})`
                : '';
              return `${icon}${escapeHtml(st.label)}${escapeHtml(stopsStr)}`;
            })
            .join(' → ')
        : escapeHtml(nextSeg?.instruction || '');

    const fallbackHtml = nextSeg?.fallback_reason
      ? `<div style="margin-top:4px;padding:3px 6px;border-radius:5px;background:#fffbeb;border:1px solid #fde68a;font-size:10px;color:#92400e;">⚠️ ${escapeHtml(
          nextSeg.fallback_reason
        )}</div>`
      : '';

    const legHtml = nextSeg
      ? `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed #e2e8f0;font-size:11px;color:#475569;">
          <div><strong>下一程：</strong>${formatDistance(nextSeg.distance)} · 约 ${formatDuration(
            nextSeg.duration
          )}</div>
          ${stepsSummary ? `<div style="margin-top:3px;color:#334155;line-height:1.4;">${stepsSummary}</div>` : ''}
          ${fallbackHtml}
        </div>`
      : '';

    const html = `
      <div style="min-width:230px;max-width:290px;padding:4px 2px;font-family:system-ui,sans-serif;color:#0f172a;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
          <span style="font-size:11px;font-weight:600;color:#2563eb;background:#eff6ff;padding:2px 7px;border-radius:999px;">Day ${
            day.day_index
          } · 第 ${stopIdx + 1} 站 (${tagText})</span>
          ${
            stop.rating
              ? `<span style="font-size:11px;font-weight:600;color:#d97706;">★ ${stop.rating}</span>`
              : ''
          }
        </div>
        <div style="font-size:14px;font-weight:700;margin-bottom:3px;">${escapeHtml(
          stop.name
        )}</div>
        <div style="font-size:12px;color:#64748b;margin-bottom:5px;">${escapeHtml(
          stop.address || ''
        )}</div>
        <div style="font-size:12px;color:#334155;line-height:1.45;">${escapeHtml(
          stop.description || ''
        )}</div>
        ${legHtml}
        <div style="display:flex;gap:8px;margin-top:9px;">
          <button onclick="window.__onTripInspectStop('${escapeHtml(
            stop.id
          )}')" style="flex:1;background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;border-radius:6px;padding:4px 8px;font-size:12px;font-weight:600;cursor:pointer;">详情与实拍图</button>
          <a href="${navUri}" target="_blank" rel="noopener noreferrer" style="flex:1;text-align:center;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;padding:4px 8px;font-size:12px;font-weight:600;">高德导航</a>
        </div>
      </div>
    `;

    this.infoWindow.setContent(html);
    this.infoWindow.open(this.map, [stop.location.lng, stop.location.lat]);
  }

  focusStop(stopId: string, plan: TripPlan | null): void {
    if (this.destroyed || !plan) return;
    const rec = this.stopRecords.get(stopId);
    if (!rec || !isValidGcj02(rec.stop.location)) return;

    this.isProgrammaticMove = true;
    this.map.panTo([rec.stop.location.lng, rec.stop.location.lat]);
    const day = plan.days.find((d) => d.day_index === rec.dayIndex);
    if (day) {
      this.openStopInfoWindow(rec.stop, day, rec.orderNumber - 1);
    }
    window.setTimeout(() => {
      this.isProgrammaticMove = false;
    }, 400);
  }

  fitCurrentScene(): void {
    if (this.destroyed) return;
    const stopOverlays = Array.from(this.stopRecords.values());

    this.isProgrammaticMove = true;
    if (stopOverlays.length === 1) {
      const loc = stopOverlays[0].stop.location;
      if (isValidGcj02(loc)) {
        this.map.setZoomAndCenter(15, [loc.lng, loc.lat]);
      }
    } else if (stopOverlays.length > 1 || this.extraOverlays.length > 0) {
      const all = [
        ...stopOverlays.map((r) => r.marker),
        ...this.extraOverlays,
      ];
      this.map.setFitView(all, false, [68, 48, 48, 48], 16);
    }
    window.setTimeout(() => {
      this.isProgrammaticMove = false;
    }, 450);
  }

  getIsProgrammaticMove(): boolean {
    return this.isProgrammaticMove;
  }

  /** 3D 视角切换：3D 倾斜 24° / 2D 俯视 0° */
  set3DView(enabled: boolean): void {
    if (this.destroyed) return;
    if (typeof this.map.setPitch === 'function') {
      this.map.setPitch(enabled ? 24 : 0);
    }
  }

  private previewTimer: number | null = null;
  private previewing = false;

  isPreviewing(): boolean {
    return this.previewing;
  }

  /** 路线预览：依次将镜头飞到当天各站点（约 1.7 秒一站），结束后回调 */
  startRoutePreview(day: DayPlan, onEnd?: () => void): void {
    this.stopRoutePreview();
    if (this.destroyed) return;
    const stops = day.stops.filter((s) => isValidGcj02(s.location));
    if (stops.length === 0) {
      onEnd?.();
      return;
    }
    this.previewing = true;
    let idx = 0;
    const visit = () => {
      if (this.destroyed || !this.previewing) return;
      const s = stops[idx];
      this.isProgrammaticMove = true;
      this.map.setZoomAndCenter(15, [s.location.lng, s.location.lat]);
      this.callbacks.onSelectStop(s, day.day_index);
      idx += 1;
      if (idx >= stops.length) {
        this.previewTimer = window.setTimeout(() => {
          this.stopRoutePreview();
          onEnd?.();
        }, 1700);
      } else {
        this.previewTimer = window.setTimeout(visit, 1700);
      }
    };
    visit();
  }

  stopRoutePreview(): void {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    this.previewing = false;
    this.isProgrammaticMove = false;
  }

  /**
   * 独立同步周边探索分类点位图层（景点 / 酒店 / 美食 / 购物）：
   * 与主行程折线及 setFitView 完全解耦，开关分类或切换评分不重绘路线、不跳动地图视野
   */
  syncExplorePois(
    entries: ExplorePoiEntry[],
    activeExplorePoiId: string | null
  ): void {
    if (this.destroyed) return;
    const validEntries = entries.filter(
      (e) => e.poi.poi_id && isValidGcj02(e.poi.location)
    );
    const listSignature = validEntries
      .map((e) => `${e.category}:${e.poi.poi_id}`)
      .join('|');

    if (listSignature !== this.lastExploreKey) {
      this.lastExploreKey = listSignature;
      this.clearExploreOverlays();
      const batch: unknown[] = [];

      for (const entry of validEntries) {
        const isActive = entry.poi.poi_id === activeExplorePoiId;
        const marker = new this.AMap.Marker({
          position: [entry.poi.location.lng, entry.poi.location.lat],
          offset: new this.AMap.Pixel(-15, -15),
          zIndex: isActive ? 250 : 75,
          title: entry.poi.name,
          content: this.renderExplorePinHtml(entry, isActive),
        });
        marker.on('click', () => {
          this.infoWindow.close();
          this.isProgrammaticMove = true;
          this.map.panTo([entry.poi.location.lng, entry.poi.location.lat]);
          window.setTimeout(() => {
            this.isProgrammaticMove = false;
          }, 320);
          this.callbacks.onSelectExplorePoi?.(entry);
        });
        this.exploreRecords.set(entry.poi.poi_id, { marker, entry });
        batch.push(marker);
      }

      if (batch.length > 0) {
        this.map.add(batch);
      }
      return;
    }

    // 点集未变时仅局部刷新高亮气泡样式
    for (const [poiId, rec] of this.exploreRecords.entries()) {
      const isActive = poiId === activeExplorePoiId;
      rec.marker.setContent(this.renderExplorePinHtml(rec.entry, isActive));
      rec.marker.setzIndex(isActive ? 250 : 75);
    }
  }

  private clearExploreOverlays(): void {
    if (this.exploreRecords.size === 0) return;
    const markers = Array.from(this.exploreRecords.values()).map((r) => r.marker);
    this.map.remove(markers);
    this.exploreRecords.clear();
  }

  private renderExplorePinHtml(
    entry: ExplorePoiEntry,
    active: boolean
  ): string {
    const cfg = getExploreCategoryConfig(entry.category);
    const iconSvg = this.getExploreCategorySvg(entry.category);
    if (active) {
      const ratingHtml =
        entry.poi.rating !== undefined
          ? `<span style="opacity:0.92;font-weight:600;">★${entry.poi.rating}</span>`
          : '';
      return `
        <div style="display:inline-flex;align-items:center;gap:5px;background:${cfg.color};color:#fff;padding:4px 10px 4px 7px;border-radius:999px;border:2px solid #fff;font-size:12px;font-weight:700;white-space:nowrap;transform:scale(1.08);box-shadow:0 0 0 4px ${cfg.borderColor},0 8px 18px rgba(15,23,42,0.28);cursor:pointer;">
          <span style="display:inline-flex;align-items:center;">${iconSvg}</span>
          <span>${escapeHtml(entry.poi.name.slice(0, 10))}</span>
          ${ratingHtml}
        </div>
      `;
    }
    return `
      <div style="width:30px;height:30px;border-radius:999px;background:${cfg.color};color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 9px rgba(15,23,42,0.26);cursor:pointer;transition:transform 0.12s ease;">
        ${iconSvg}
      </div>
    `;
  }

  private getExploreCategorySvg(cat: ExploreCategoryKey): string {
    if (cat === 'hotel') {
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/></svg>';
    }
    if (cat === 'food') {
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>';
    }
    if (cat === 'shopping') {
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>';
    }
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m8 3 4 8 5-5 5 15H2L8 3z"/></svg>';
  }

  /** 容器显隐或视口旋转切换后通知高德重算画布尺寸 */
  resize(): void {
    if (this.destroyed) return;
    if (typeof this.map.resize === 'function') {
      this.map.resize();
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopRoutePreview();
    this.clearExploreOverlays();
    this.clearSceneOverlays();
    this.map.destroy();
  }
}
