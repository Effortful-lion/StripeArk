import { create } from 'zustand';
import type {
  HealthData,
  MealType,
  POIItem,
  StopItem,
  StopKind,
  TransportMode,
  TripPace,
  TripPlan,
  TripPlanRequest,
} from '@/types/protocol';
import {
  calculateRoute,
  checkHealth,
  createTripPlan,
  getCityWeather,
} from '@/services/api';
import { ApiRequestError } from '@/services/http';
import { getAuthToken, listCloudTrips, saveCloudTrip } from '@/services/auth';
import { recalculateBudget } from '@/utils/budget';
import { estimateDistanceMeters, isValidGcj02 } from '@/utils/geo';
import { recomputeFrontendStopTimes } from '@/utils/stamina';

const STORAGE_KEY = 'trip_planner_v1_state';
const SAVED_PLANS_KEY = 'trip_planner_saved_plans_v1';
const MAX_UNDO_STEPS = 5;
const MAX_SAVED_PLANS = 20;

export interface SavedPlanEntry {
  /** 与 plan.plan_id 一致的主键 */
  id: string;
  /** 用户可自定义的方案标题（默认如 "延安 · 2日游"） */
  title: string;
  /** 最近保存或修改时间 ISO-8601 */
  savedAt: string;
  /** 完整行程快照（含真实道路折线、换乘步骤、天气与预算） */
  plan: TripPlan;
  /** 是否收藏，收藏的方案在列表置顶 */
  favorite?: boolean;
}

// 每个 day_index 独立的算路竞态控制器与递增序号（边界 #8）
const dayRouteControllers = new Map<number, AbortController>();
const dayRouteSeqs = new Map<number, number>();
let planAbortController: AbortController | null = null;

function clonePlan(plan: TripPlan): TripPlan {
  return JSON.parse(JSON.stringify(plan)) as TripPlan;
}

function cloneStops(stops: StopItem[]): StopItem[] {
  return JSON.parse(JSON.stringify(stops)) as StopItem[];
}

function insertStopAtMinDetour(stops: StopItem[], candidate: StopItem): StopItem[] {
  if (stops.length === 0) return [candidate];
  const minIdx =
    stops[0]?.kind === 'meal' && stops[0]?.meal_type === 'breakfast' ? 1 : 0;
  const maxIdx =
    stops[stops.length - 1]?.kind === 'meal' &&
    stops[stops.length - 1]?.meal_type === 'dinner'
      ? stops.length - 1
      : stops.length;

  let bestPos = maxIdx;
  let bestExtra = Number.POSITIVE_INFINITY;
  for (let pos = minIdx; pos <= maxIdx; pos++) {
    const prev = stops[pos - 1];
    const next = stops[pos];
    const added =
      (prev ? estimateDistanceMeters(prev.location, candidate.location) : 0) +
      (next ? estimateDistanceMeters(candidate.location, next.location) : 0) -
      (prev && next ? estimateDistanceMeters(prev.location, next.location) : 0);
    if (added < bestExtra) {
      bestExtra = added;
      bestPos = pos;
    }
  }
  const out = cloneStops(stops);
  out.splice(bestPos, 0, candidate);
  return out;
}

function abortAllInFlightDayRoutes(): void {
  for (const [dayIdx, ctrl] of dayRouteControllers.entries()) {
    ctrl.abort();
    dayRouteSeqs.set(dayIdx, (dayRouteSeqs.get(dayIdx) ?? 0) + 1);
  }
  dayRouteControllers.clear();
}

function isValidPlanObject(parsed: unknown): parsed is TripPlan {
  const p = parsed as Partial<TripPlan> | null;
  return Boolean(
    p &&
      typeof p.plan_id === 'string' &&
      typeof p.city === 'string' &&
      Array.isArray(p.days) &&
      p.days.every((d) => typeof d.day_index === 'number' && Array.isArray(d.stops))
  );
}

function makeDefaultPlanTitle(plan: TripPlan): string {
  return `${plan.city} · ${plan.travel_days}日路线`;
}

/** 边界 #17：localStorage 结构校验，坏缓存安全丢弃防白屏 */
function loadPersistedPlan(): TripPlan | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (isValidPlanObject(parsed)) {
      return parsed;
    }
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return null;
}

function loadPersistedSavedPlans(activePlan: TripPlan | null): SavedPlanEntry[] {
  let entries: SavedPlanEntry[] = [];
  try {
    const raw = window.localStorage.getItem(SAVED_PLANS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        entries = parsed
          .filter(
            (item): item is SavedPlanEntry =>
              Boolean(
                item &&
                  typeof item.id === 'string' &&
                  typeof item.title === 'string' &&
                  isValidPlanObject(item.plan)
              )
          )
          .slice(0, MAX_SAVED_PLANS);
      }
    }
  } catch {
    entries = [];
  }

  // 自动迁移兼容：若当前浏览器已有正在查看的行程但尚未归档入历史列表，自动补入首条
  if (activePlan && !entries.some((e) => e.id === activePlan.plan_id)) {
    const migrated: SavedPlanEntry = {
      id: activePlan.plan_id,
      title: makeDefaultPlanTitle(activePlan),
      savedAt: activePlan.updated_at || new Date().toISOString(),
      plan: clonePlan(activePlan),
    };
    entries = [migrated, ...entries].slice(0, MAX_SAVED_PLANS);
    persistSavedPlansList(entries);
  }

  return entries;
}

function persistPlan(plan: TripPlan | null): void {
  try {
    if (!plan) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(plan));
    }
  } catch {
    // 忽略无痕模式或 QuotaExceededError
  }
}

function persistSavedPlansList(list: SavedPlanEntry[]): void {
  let trimmed = list.slice(0, MAX_SAVED_PLANS);
  while (trimmed.length > 0) {
    try {
      window.localStorage.setItem(SAVED_PLANS_KEY, JSON.stringify(trimmed));
      return;
    } catch {
      trimmed = trimmed.slice(0, trimmed.length - 1);
    }
  }
  try {
    window.localStorage.removeItem(SAVED_PLANS_KEY);
  } catch {
    // ignore
  }
}

/**
 * 将当前激活行程实时归档/更新至历史列表（保留用户自定义的方案标题，按最近修改排最前）
 */
function upsertPlanIntoList(
  plan: TripPlan,
  currentList: SavedPlanEntry[],
  overrideTitle?: string
): SavedPlanEntry[] {
  const existing = currentList.find((e) => e.id === plan.plan_id);
  const nowIso = plan.updated_at || new Date().toISOString();
  const entry: SavedPlanEntry = {
    id: plan.plan_id,
    title: overrideTitle?.trim() || existing?.title || makeDefaultPlanTitle(plan),
    savedAt: nowIso,
    plan: clonePlan(plan),
    favorite: existing?.favorite,
  };
  const nextList = [
    entry,
    ...currentList.filter((e) => e.id !== plan.plan_id),
  ].slice(0, MAX_SAVED_PLANS);

  persistPlan(plan);
  persistSavedPlansList(nextList);
  return nextList;
}

export interface InspectingPoiTarget {
  poiId: string;
  fallbackStop?: StopItem;
}

export interface TripStoreState {
  tripPlan: TripPlan | null;
  savedPlans: SavedPlanEntry[];
  isSavedDrawerOpen: boolean;

  activeDayIndex: 'all' | number;
  selectedStopId: string | null;
  hoveredStopId: string | null;
  inspectingPoi: InspectingPoiTarget | null;

  healthStatus: HealthData | null;
  healthChecking: boolean;
  healthError: string | null;

  isGeneratingPlan: boolean;
  generatingStageLabel: string;
  planError: null | string;

  recalculatingDays: Record<number, boolean>;
  routeErrors: Record<number, string>;
  isRefreshingWeather: boolean;
  toastNotice: string | null;

  undoStack: TripPlan[];
  isFormModalOpen: boolean;
  /** 一键复用历史行程时的表单预填参数；打开表单后消费一次即清空 */
  formPrefill: TripPlanRequest | null;
  addingPoiForDayIndex: number | null;

  // Actions
  setToastNotice: (msg: string | null) => void;
  setFormModalOpen: (open: boolean) => void;
  reusePlanAsForm: (planId: string) => void;
  setSavedDrawerOpen: (open: boolean) => void;
  setAddingPoiForDayIndex: (dayIndex: number | null) => void;
  setActiveDayIndex: (dayIndex: 'all' | number) => void;
  setSelectedStopId: (stopId: string | null) => void;
  setHoveredStopId: (stopId: string | null) => void;
  setInspectingPoi: (target: InspectingPoiTarget | null) => void;

  switchToSavedPlan: (planId: string) => void;
  importSharedPlan: (plan: TripPlan) => void;
  duplicateSavedPlan: (planId?: string) => void;
  renameSavedPlan: (planId: string, newTitle: string) => void;
  toggleFavoriteSavedPlan: (planId: string) => void;
  deleteSavedPlan: (planId: string) => void;

  refreshHealth: () => Promise<void>;
  syncCloudTrips: () => Promise<void>;

  generatePlan: (req: TripPlanRequest) => Promise<boolean>;
  cancelPlanGeneration: () => void;

  applyAiUpdatedPlan: (newPlan: TripPlan, focusDayIndex?: number) => void;
  undoLastChange: () => void;

  moveStop: (dayIndex: number, stopIndex: number, direction: 'up' | 'down') => void;
  removeStop: (dayIndex: number, stopIndex: number) => void;
  addStopFromPoi: (
    dayIndex: number,
    poi: POIItem,
    opts: { kind: StopKind; mealType?: MealType; cost: number; visitDuration: number }
  ) => void;
  updateStopMeta: (
    dayIndex: number,
    stopId: string,
    patch: Partial<Pick<StopItem, 'cost' | 'visit_duration' | 'start_time' | 'description'>>
  ) => void;
  changeDayTransportMode: (dayIndex: number, mode: TransportMode) => void;
  toggleDayPlanB: (dayIndex: number) => void;
  changeDayPace: (dayIndex: number, nextPace: TripPace) => void;
  recalculateDayRoute: (
    dayIndex: number,
    opts?: { preserveSegmentsOnError?: boolean }
  ) => Promise<void>;
  refreshWeather: () => Promise<void>;
}

const initialPlan = loadPersistedPlan();
const initialSavedPlans = loadPersistedSavedPlans(initialPlan);

export const useTripStore = create<TripStoreState>((set, get) => ({
  tripPlan: initialPlan,
  savedPlans: initialSavedPlans,
  isSavedDrawerOpen: false,

  activeDayIndex: initialPlan?.days[0]?.day_index ?? 'all',
  selectedStopId: null,
  hoveredStopId: null,
  inspectingPoi: null,

  healthStatus: null,
  healthChecking: false,
  healthError: null,

  isGeneratingPlan: false,
  generatingStageLabel: '',
  planError: null,

  recalculatingDays: {},
  routeErrors: {},
  isRefreshingWeather: false,
  toastNotice: null,

  undoStack: [],
  isFormModalOpen: !initialPlan,
  formPrefill: null,
  addingPoiForDayIndex: null,

  setToastNotice: (msg) => set({ toastNotice: msg }),
  setFormModalOpen: (open) => set({ isFormModalOpen: open, planError: null }),

  reusePlanAsForm: (planId) => {
    const entry = get().savedPlans.find((e) => e.id === planId);
    if (!entry) return;
    const p = entry.plan;
    const prefill: TripPlanRequest = {
      city: p.city,
      start_date: p.start_date,
      end_date: p.end_date,
      travel_days: p.travel_days,
      transportation: p.days[0]?.transportation ?? 'driving',
      accommodation: p.days[0]?.hotel?.type ?? '舒适型酒店',
      preferences: [],
      free_text_input: p.overall_suggestions?.slice(0, 200) || undefined,
    };
    set({ formPrefill: prefill, isFormModalOpen: true, planError: null });
  },
  setSavedDrawerOpen: (open) => set({ isSavedDrawerOpen: open }),

  importSharedPlan: (plan) => {
    const nextList = upsertPlanIntoList(plan, get().savedPlans);
    set({
      savedPlans: nextList,
      toastNotice: `已保存「${plan.city} · ${plan.travel_days}日路线」到我的行程`,
    });
    if (getAuthToken()) {
      void saveCloudTrip({ plan }).catch(() => {});
    }
  },
  setAddingPoiForDayIndex: (dayIndex) => set({ addingPoiForDayIndex: dayIndex }),
  setActiveDayIndex: (dayIndex) => set({ activeDayIndex: dayIndex }),
  setSelectedStopId: (stopId) => set({ selectedStopId: stopId }),
  setHoveredStopId: (stopId) => set({ hoveredStopId: stopId }),
  setInspectingPoi: (target) => set({ inspectingPoi: target }),

  switchToSavedPlan: (planId) => {
    const entry = get().savedPlans.find((e) => e.id === planId);
    if (!entry) return;
    abortAllInFlightDayRoutes();
    const loaded = clonePlan(entry.plan);
    persistPlan(loaded);
    set({
      tripPlan: loaded,
      activeDayIndex: 'all',
      selectedStopId: null,
      hoveredStopId: null,
      inspectingPoi: null,
      undoStack: [],
      recalculatingDays: {},
      routeErrors: {},
      isSavedDrawerOpen: false,
      isFormModalOpen: false,
      toastNotice: `已切换至「${entry.title}」`,
    });
  },

  duplicateSavedPlan: (targetPlanId) => {
    const state = get();
    const sourceId = targetPlanId ?? state.tripPlan?.plan_id;
    const sourceEntry = sourceId
      ? state.savedPlans.find((e) => e.id === sourceId)
      : undefined;
    const basePlan = sourceEntry?.plan ?? state.tripPlan;
    if (!basePlan) return;

    abortAllInFlightDayRoutes();
    const nowIso = new Date().toISOString();
    const copyPlan: TripPlan = {
      ...clonePlan(basePlan),
      plan_id: `plan_${Date.now().toString(36)}_copy`,
      updated_at: nowIso,
    };
    const baseTitle = sourceEntry?.title || makeDefaultPlanTitle(basePlan);
    const copyTitle = `${baseTitle} (副本)`;
    const nextSaved = upsertPlanIntoList(copyPlan, state.savedPlans, copyTitle);

    set({
      tripPlan: copyPlan,
      savedPlans: nextSaved,
      activeDayIndex: 'all',
      selectedStopId: null,
      undoStack: [],
      recalculatingDays: {},
      routeErrors: {},
      toastNotice: `已另存并切换至「${copyTitle}」，原方案已保留在历史库`,
    });
  },

  renameSavedPlan: (planId, newTitle) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const nextList = get().savedPlans.map((e) =>
      e.id === planId ? { ...e, title: trimmed } : e
    );
    persistSavedPlansList(nextList);
    set({ savedPlans: nextList, toastNotice: `方案已重命名为「${trimmed}」` });
  },

  toggleFavoriteSavedPlan: (planId) => {
    const target = get().savedPlans.find((e) => e.id === planId);
    if (!target) return;
    const nextFav = !target.favorite;
    const nextList = get().savedPlans.map((e) =>
      e.id === planId ? { ...e, favorite: nextFav } : e
    );
    persistSavedPlansList(nextList);
    set({
      savedPlans: nextList,
      toastNotice: nextFav ? `已收藏「${target.title}」` : `已取消收藏「${target.title}」`,
    });
  },

  deleteSavedPlan: (planId) => {
    const state = get();
    const target = state.savedPlans.find((e) => e.id === planId);
    const nextList = state.savedPlans.filter((e) => e.id !== planId);
    persistSavedPlansList(nextList);

    if (state.tripPlan?.plan_id === planId) {
      abortAllInFlightDayRoutes();
      const fallbackNext = nextList[0] ? clonePlan(nextList[0].plan) : null;
      persistPlan(fallbackNext);
      set({
        savedPlans: nextList,
        tripPlan: fallbackNext,
        activeDayIndex: 'all',
        selectedStopId: null,
        undoStack: [],
        recalculatingDays: {},
        routeErrors: {},
        toastNotice: fallbackNext
          ? `已删除「${target?.title ?? '旧方案'}」，自动切至最近一份规划`
          : '已删除最后一份规划',
      });
    } else {
      set({
        savedPlans: nextList,
        toastNotice: `已从历史库删除「${target?.title ?? '该方案'}」`,
      });
    }
  },

  refreshHealth: async () => {
    set({ healthChecking: true, healthError: null });
    try {
      const status = await checkHealth();
      set({ healthStatus: status, healthChecking: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '后端未连接';
      set({ healthStatus: null, healthChecking: false, healthError: msg });
    }
  },

  syncCloudTrips: async () => {
    if (!getAuthToken()) return;
    try {
      const cloud = await listCloudTrips();
      const cloudPlans = cloud.map((r) => r.plan);
      const merged = cloudPlans.reduce(
        (acc, plan) => upsertPlanIntoList(plan, acc),
        get().savedPlans
      );
      set({ savedPlans: merged });
      // 若本地当前无行程，自动载入云端最新一份
      if (!get().tripPlan && cloudPlans.length > 0) {
        set({ tripPlan: cloudPlans[0] });
      }
    } catch {
      // 云端同步失败时保留本地数据，不打断使用
    }
  },

  generatePlan: async (req) => {
    if (planAbortController) {
      planAbortController.abort();
    }
    const controller = new AbortController();
    planAbortController = controller;

    const stages = [
      `正在检索 ${req.city} 高分景点与地道美食...`,
      `正在查询 ${req.city} 天气预报与住宿位置...`,
      `正在按顺路原则规划每日真实道路路线与预算...`,
    ];
    let stageIdx = 0;
    set({
      isGeneratingPlan: true,
      generatingStageLabel: stages[0],
      planError: null,
    });

    const stageTimer = window.setInterval(() => {
      stageIdx = Math.min(stages.length - 1, stageIdx + 1);
      set({ generatingStageLabel: stages[stageIdx] });
    }, 2800);

    try {
      const plan = await createTripPlan(req, controller.signal);
      abortAllInFlightDayRoutes();
      const normalized: TripPlan = {
        ...plan,
        budget: recalculateBudget(plan.days),
      };
      const nextSaved = upsertPlanIntoList(normalized, get().savedPlans);
      set({
        tripPlan: normalized,
        savedPlans: nextSaved,
        activeDayIndex: 'all',
        selectedStopId: null,
        undoStack: [],
        recalculatingDays: {},
        routeErrors: {},
        isGeneratingPlan: false,
        isFormModalOpen: false,
        toastNotice: `已生成并自动保存「${normalized.city} · ${normalized.travel_days}日路线」`,
      });
      if (getAuthToken()) {
        void saveCloudTrip({ plan: normalized }).catch(() => {});
      }
      return true;
    } catch (err) {
      if (err instanceof ApiRequestError && err.isCancelled) {
        set({ isGeneratingPlan: false, planError: null });
        return false;
      }
      const msg = err instanceof Error ? err.message : '生成行程失败';
      set({ isGeneratingPlan: false, planError: msg });
      return false;
    } finally {
      window.clearInterval(stageTimer);
      if (planAbortController === controller) {
        planAbortController = null;
      }
    }
  },

  cancelPlanGeneration: () => {
    if (planAbortController) {
      planAbortController.abort();
      planAbortController = null;
    }
    set({ isGeneratingPlan: false, generatingStageLabel: '' });
  },

  applyAiUpdatedPlan: (newPlan, focusDayIndex) => {
    const prev = get().tripPlan;
    const nextUndo = prev
      ? [clonePlan(prev), ...get().undoStack].slice(0, MAX_UNDO_STEPS)
      : get().undoStack;
    const normalized: TripPlan = {
      ...newPlan,
      budget: recalculateBudget(newPlan.days),
      updated_at: new Date().toISOString(),
    };
    const nextSaved = upsertPlanIntoList(normalized, get().savedPlans);
    set({
      tripPlan: normalized,
      savedPlans: nextSaved,
      undoStack: nextUndo,
      activeDayIndex: focusDayIndex ?? get().activeDayIndex,
      toastNotice: 'AI 已更新行程与地图路线（已同步保存，支持一键撤销）',
    });
  },

  undoLastChange: () => {
    const [latest, ...rest] = get().undoStack;
    if (!latest) return;
    const nextSaved = upsertPlanIntoList(latest, get().savedPlans);
    set({
      tripPlan: latest,
      savedPlans: nextSaved,
      undoStack: rest,
      routeErrors: {},
      toastNotice: '已撤销刚才的行程修改',
    });
  },

  moveStop: (dayIndex, stopIndex, direction) => {
    const plan = get().tripPlan;
    if (!plan) return;
    const targetIdx = direction === 'up' ? stopIndex - 1 : stopIndex + 1;
    const day = plan.days.find((d) => d.day_index === dayIndex);
    if (!day || targetIdx < 0 || targetIdx >= day.stops.length) return;

    const prevSnapshot = clonePlan(plan);
    const nextPlan = clonePlan(plan);
    const nextDay = nextPlan.days.find((d) => d.day_index === dayIndex)!;
    const temp = nextDay.stops[stopIndex];
    nextDay.stops[stopIndex] = nextDay.stops[targetIdx];
    nextDay.stops[targetIdx] = temp;
    // 站点顺序已变，立即清空旧下标折线避免错连，随后异步重算新路线
    nextDay.route_segments = [];
    nextPlan.updated_at = new Date().toISOString();

    const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);
    set({
      tripPlan: nextPlan,
      savedPlans: nextSaved,
      undoStack: [prevSnapshot, ...get().undoStack].slice(0, MAX_UNDO_STEPS),
    });
    void get().recalculateDayRoute(dayIndex, { preserveSegmentsOnError: false });
  },

  removeStop: (dayIndex, stopIndex) => {
    const plan = get().tripPlan;
    if (!plan) return;
    const day = plan.days.find((d) => d.day_index === dayIndex);
    if (!day || stopIndex < 0 || stopIndex >= day.stops.length) return;

    const prevSnapshot = clonePlan(plan);
    const nextPlan = clonePlan(plan);
    const nextDay = nextPlan.days.find((d) => d.day_index === dayIndex)!;
    const removed = nextDay.stops[stopIndex];
    nextDay.stops.splice(stopIndex, 1);
    nextDay.route_segments = [];

    nextPlan.budget = recalculateBudget(nextPlan.days);
    nextPlan.updated_at = new Date().toISOString();

    const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);
    set((state) => ({
      tripPlan: nextPlan,
      savedPlans: nextSaved,
      selectedStopId: state.selectedStopId === removed?.id ? null : state.selectedStopId,
      undoStack: [prevSnapshot, ...state.undoStack].slice(0, MAX_UNDO_STEPS),
    }));
    void get().recalculateDayRoute(dayIndex, { preserveSegmentsOnError: false });
  },

  addStopFromPoi: (dayIndex, poi, opts) => {
    const plan = get().tripPlan;
    if (!plan) return;
    const prevSnapshot = clonePlan(plan);
    const nextPlan = clonePlan(plan);
    const nextDay = nextPlan.days.find((d) => d.day_index === dayIndex);
    if (!nextDay) return;

    const newStop: StopItem = {
      id: `d${dayIndex}_s${Date.now().toString(36)}`,
      poi_id: poi.poi_id,
      kind: opts.kind,
      meal_type: opts.kind === 'meal' ? opts.mealType ?? 'lunch' : undefined,
      name: poi.name,
      address: poi.address,
      location: poi.location,
      visit_duration: Math.max(15, opts.visitDuration),
      cost: Math.max(0, opts.cost),
      rating: poi.rating,
      image_url: poi.image_url,
      description: poi.category ? `${poi.category} · 手动加入行程` : '手动加入行程站点',
    };

    nextDay.stops.push(newStop);
    nextDay.route_segments = [];
    nextPlan.budget = recalculateBudget(nextPlan.days);
    nextPlan.updated_at = new Date().toISOString();

    const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);
    set({
      tripPlan: nextPlan,
      savedPlans: nextSaved,
      activeDayIndex: dayIndex,
      selectedStopId: newStop.id,
      addingPoiForDayIndex: null,
      undoStack: [prevSnapshot, ...get().undoStack].slice(0, MAX_UNDO_STEPS),
      toastNotice: `已将「${poi.name}」加入第 ${dayIndex} 天`,
    });
    void get().recalculateDayRoute(dayIndex, { preserveSegmentsOnError: false });
  },

  updateStopMeta: (dayIndex, stopId, patch) => {
    const plan = get().tripPlan;
    if (!plan) return;
    const nextPlan = clonePlan(plan);
    const nextDay = nextPlan.days.find((d) => d.day_index === dayIndex);
    const stop = nextDay?.stops.find((s) => s.id === stopId);
    if (!nextDay || !stop) return;

    Object.assign(stop, patch);
    if (patch.visit_duration !== undefined && patch.start_time === undefined) {
      nextDay.stops = recomputeFrontendStopTimes(
        nextDay.stops,
        nextDay.route_segments,
        nextDay.date,
        nextDay.pace ?? 'balanced'
      );
    }
    nextPlan.budget = recalculateBudget(nextPlan.days);
    nextPlan.updated_at = new Date().toISOString();
    const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);
    set({ tripPlan: nextPlan, savedPlans: nextSaved });
  },

  changeDayTransportMode: (dayIndex, mode) => {
    const plan = get().tripPlan;
    if (!plan) return;
    const nextPlan = clonePlan(plan);
    const nextDay = nextPlan.days.find((d) => d.day_index === dayIndex);
    if (!nextDay || nextDay.transportation === mode) return;

    nextDay.transportation = mode;
    nextPlan.budget = recalculateBudget(nextPlan.days);
    nextPlan.updated_at = new Date().toISOString();
    const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);
    set({ tripPlan: nextPlan, savedPlans: nextSaved });
    // 仅切换交通方式时站点坐标未变：若偶发网络抖动报错，保留上一版有效贴路折线，绝不置空为 []
    void get().recalculateDayRoute(dayIndex, { preserveSegmentsOnError: true });
  },

  toggleDayPlanB: (dayIndex) => {
    const plan = get().tripPlan;
    if (!plan) return;
    const day = plan.days.find((d) => d.day_index === dayIndex);
    if (!day) return;

    const prevSnapshot = clonePlan(plan);
    const nextPlan = clonePlan(plan);
    const nextDay = nextPlan.days.find((d) => d.day_index === dayIndex)!;

    if (nextDay.plan_variant === 'indoor_plan_b') {
      if (!nextDay.primary_stops_snapshot || nextDay.primary_stops_snapshot.length === 0) {
        nextDay.plan_variant = 'primary';
        const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);
        set({ tripPlan: nextPlan, savedPlans: nextSaved });
        return;
      }
      nextDay.stops = recomputeFrontendStopTimes(
        cloneStops(nextDay.primary_stops_snapshot),
        [],
        nextDay.date,
        nextDay.pace ?? 'balanced'
      );
      nextDay.plan_variant = 'primary';
      nextDay.route_segments = [];
      nextPlan.budget = recalculateBudget(nextPlan.days);
      nextPlan.updated_at = new Date().toISOString();
      const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);
      set({
        tripPlan: nextPlan,
        savedPlans: nextSaved,
        activeDayIndex: dayIndex,
        undoStack: [prevSnapshot, ...get().undoStack].slice(0, MAX_UNDO_STEPS),
        toastNotice: `Day ${dayIndex} 已切回原主行程 Plan A，正在重算道路折线...`,
      });
      void get().recalculateDayRoute(dayIndex, { preserveSegmentsOnError: false });
      return;
    }

    const swappable = nextDay.stops.filter((s) => Boolean(s.alt_indoor_stop));
    if (swappable.length === 0) {
      const allIndoor = nextDay.stops
        .filter((s) => s.kind === 'attraction')
        .every((s) => Boolean(s.is_indoor));
      set({
        toastNotice: allIndoor
          ? `Day ${dayIndex} 景点本身已全部为室内场馆，雨天/高温可直接安心游览`
          : `Day ${dayIndex} 远郊景区周边 8km 内暂无合适室内替代场馆，建议备好雨具或与晴天日程对调`,
      });
      return;
    }

    nextDay.primary_stops_snapshot = cloneStops(nextDay.stops);
    const usedPoiIds = new Set(
      nextDay.stops.filter((s) => !s.alt_indoor_stop).map((s) => s.poi_id)
    );
    const replacedNames: string[] = [];

    const planBStops = nextDay.stops.map((s, idx) => {
      if (s.alt_indoor_stop && !usedPoiIds.has(s.alt_indoor_stop.poi_id)) {
        usedPoiIds.add(s.alt_indoor_stop.poi_id);
        replacedNames.push(s.alt_indoor_stop.name);
        const alt = cloneStops([s.alt_indoor_stop])[0];
        return {
          ...alt,
          id: `d${dayIndex}_pb${idx + 1}_${Date.now().toString(36).slice(-3)}`,
          is_indoor: true,
        };
      }
      return cloneStops([s])[0];
    });

    nextDay.stops = recomputeFrontendStopTimes(
      planBStops,
      [],
      nextDay.date,
      nextDay.pace ?? 'balanced'
    );
    nextDay.plan_variant = 'indoor_plan_b';
    nextDay.route_segments = [];
    nextPlan.budget = recalculateBudget(nextPlan.days);
    nextPlan.updated_at = new Date().toISOString();
    const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);

    set({
      tripPlan: nextPlan,
      savedPlans: nextSaved,
      activeDayIndex: dayIndex,
      selectedStopId: null,
      undoStack: [prevSnapshot, ...get().undoStack].slice(0, MAX_UNDO_STEPS),
      toastNotice: `Day ${dayIndex} 已一键切换室内 Plan B（换入：${replacedNames.join('、')}）`,
    });
    void get().recalculateDayRoute(dayIndex, { preserveSegmentsOnError: false });
  },

  changeDayPace: (dayIndex, nextPace) => {
    const plan = get().tripPlan;
    if (!plan) return;
    const day = plan.days.find((d) => d.day_index === dayIndex);
    if (!day || (day.pace ?? 'balanced') === nextPace) return;

    const prevSnapshot = clonePlan(plan);
    const nextPlan = clonePlan(plan);
    const nextDay = nextPlan.days.find((d) => d.day_index === dayIndex)!;

    if (!nextDay.primary_stops_snapshot || nextDay.primary_stops_snapshot.length === 0) {
      nextDay.primary_stops_snapshot = cloneStops(nextDay.stops);
    }
    const baseline = cloneStops(nextDay.primary_stops_snapshot);
    let targetStops: StopItem[] = baseline;
    let paceToast = '';

    if (nextPace === 'relaxed') {
      const attractions = baseline.filter((s) => s.kind === 'attraction');
      if (attractions.length > 2) {
        const scored = attractions.map((att) => {
          const idx = baseline.findIndex((x) => x.id === att.id);
          const prev = baseline[idx - 1];
          const next = baseline[idx + 1];
          const detourMeters =
            (prev ? estimateDistanceMeters(prev.location, att.location) : 0) +
            (next ? estimateDistanceMeters(att.location, next.location) : 0) -
            (prev && next ? estimateDistanceMeters(prev.location, next.location) : 0);
          const keepScore = (att.rating ?? 4.4) * 1000 - detourMeters * 0.12;
          return { id: att.id, keepScore };
        });
        scored.sort((a, b) => b.keepScore - a.keepScore);
        const keepAttIds = new Set(scored.slice(0, 2).map((x) => x.id));
        targetStops = baseline.filter(
          (s) =>
            (s.kind === 'meal' && s.meal_type !== 'snack') || keepAttIds.has(s.id)
        );
      } else if (baseline.length > 3) {
        const snackIdx = baseline.findIndex(
          (s) => s.kind === 'meal' && s.meal_type === 'snack'
        );
        if (snackIdx !== -1) {
          targetStops = baseline.filter((_, i) => i !== snackIdx);
        }
      }
      paceToast = `Day ${dayIndex} 已切至「松弛漫游」：09:30 出发，精简至 ${targetStops.length} 站轻松不赶路`;
    } else if (nextPace === 'balanced') {
      targetStops = baseline;
      paceToast = `Day ${dayIndex} 已恢复「舒适均衡」基准行程（09:00 出发）`;
    } else {
      let expanded = cloneStops(baseline);
      const seenPoi = new Set(expanded.map((s) => s.poi_id));
      const extraPool: StopItem[] = [
        ...(nextDay.backup_stops ?? []),
        ...baseline
          .map((s) => s.alt_indoor_stop)
          .filter((x): x is StopItem => Boolean(x)),
      ].filter((cand) => cand.poi_id && !seenPoi.has(cand.poi_id));

      const currentAttCount = expanded.filter((s) => s.kind === 'attraction').length;
      const addQuota = Math.max(1, Math.min(2, 5 - currentAttCount));
      const addedNames: string[] = [];

      for (const cand of extraPool.slice(0, addQuota)) {
        seenPoi.add(cand.poi_id);
        addedNames.push(cand.name);
        expanded = insertStopAtMinDetour(expanded, {
          ...cloneStops([cand])[0],
          id: `d${dayIndex}_int_${Date.now().toString(36).slice(-3)}_${addedNames.length}`,
        });
      }
      targetStops = expanded;
      paceToast =
        addedNames.length > 0
          ? `Day ${dayIndex} 已切至「特种兵打卡」：08:00 出发，顺路加站「${addedNames.join('、')}」`
          : `Day ${dayIndex} 已切至「特种兵紧凑时间轴」（08:00 出发，可点下方按钮继续加站）`;
    }

    nextDay.pace = nextPace;
    nextDay.plan_variant = 'primary';
    nextDay.stops = recomputeFrontendStopTimes(
      targetStops,
      [],
      nextDay.date,
      nextPace
    );
    nextDay.route_segments = [];
    nextPlan.budget = recalculateBudget(nextPlan.days);
    nextPlan.updated_at = new Date().toISOString();
    const nextSaved = upsertPlanIntoList(nextPlan, get().savedPlans);

    set({
      tripPlan: nextPlan,
      savedPlans: nextSaved,
      activeDayIndex: dayIndex,
      undoStack: [prevSnapshot, ...get().undoStack].slice(0, MAX_UNDO_STEPS),
      toastNotice: paceToast,
    });
    void get().recalculateDayRoute(dayIndex, { preserveSegmentsOnError: false });
  },

  recalculateDayRoute: async (dayIndex, opts) => {
    const plan = get().tripPlan;
    const day = plan?.days.find((d) => d.day_index === dayIndex);
    if (!plan || !day) return;
    const originPlanId = plan.plan_id;

    const prevCtrl = dayRouteControllers.get(dayIndex);
    if (prevCtrl) prevCtrl.abort();

    const validEntries = day.stops
      .map((s, originalIdx) => ({ loc: s.location, originalIdx }))
      .filter((entry) => isValidGcj02(entry.loc));

    if (validEntries.length < 2) {
      const cleaned = clonePlan(plan);
      const target = cleaned.days.find((d) => d.day_index === dayIndex);
      if (target) target.route_segments = [];
      cleaned.budget = recalculateBudget(cleaned.days);
      const nextSaved = upsertPlanIntoList(cleaned, get().savedPlans);
      set((state) => {
        const nextErrs = { ...state.routeErrors };
        delete nextErrs[dayIndex];
        return {
          tripPlan: cleaned,
          savedPlans: nextSaved,
          recalculatingDays: { ...state.recalculatingDays, [dayIndex]: false },
          routeErrors: nextErrs,
        };
      });
      return;
    }

    const seq = (dayRouteSeqs.get(dayIndex) ?? 0) + 1;
    dayRouteSeqs.set(dayIndex, seq);
    const controller = new AbortController();
    dayRouteControllers.set(dayIndex, controller);

    set((state) => {
      const nextErrs = { ...state.routeErrors };
      delete nextErrs[dayIndex];
      return {
        recalculatingDays: { ...state.recalculatingDays, [dayIndex]: true },
        routeErrors: nextErrs,
      };
    });

    try {
      const routeData = await calculateRoute(
        {
          city: plan.city,
          mode: day.transportation,
          points: validEntries.map((e) => e.loc),
        },
        controller.signal
      );

      if (
        dayRouteSeqs.get(dayIndex) !== seq ||
        get().tripPlan?.plan_id !== originPlanId
      ) {
        return;
      }

      const remappedSegments = routeData.segments.map((seg, idx) => {
        const fromEntry = validEntries[seg.from_index] ?? validEntries[idx];
        const toEntry = validEntries[seg.to_index] ?? validEntries[idx + 1];
        return {
          ...seg,
          from_index: fromEntry ? fromEntry.originalIdx : seg.from_index,
          to_index: toEntry ? toEntry.originalIdx : seg.to_index,
        };
      });

      const latestPlan = get().tripPlan;
      if (!latestPlan || latestPlan.plan_id !== originPlanId) return;
      const updated = clonePlan(latestPlan);
      const targetDay = updated.days.find((d) => d.day_index === dayIndex);
      if (targetDay) {
        targetDay.route_segments = remappedSegments;
        targetDay.stops = recomputeFrontendStopTimes(
          targetDay.stops,
          remappedSegments,
          targetDay.date,
          targetDay.pace ?? 'balanced'
        );
      }
      updated.budget = recalculateBudget(updated.days);
      updated.updated_at = new Date().toISOString();
      const nextSaved = upsertPlanIntoList(updated, get().savedPlans);
      set((state) => ({
        tripPlan: updated,
        savedPlans: nextSaved,
        recalculatingDays: { ...state.recalculatingDays, [dayIndex]: false },
      }));
    } catch (err) {
      if (err instanceof ApiRequestError && err.isCancelled) {
        return;
      }
      if (
        dayRouteSeqs.get(dayIndex) !== seq ||
        get().tripPlan?.plan_id !== originPlanId
      ) {
        return;
      }

      const latestPlan = get().tripPlan;
      if (latestPlan && latestPlan.plan_id === originPlanId) {
        const degraded = clonePlan(latestPlan);
        const targetDay = degraded.days.find((d) => d.day_index === dayIndex);
        const keepOldSegments =
          (opts?.preserveSegmentsOnError ?? true) &&
          (targetDay?.route_segments?.length ?? 0) === validEntries.length - 1;

        if (targetDay && !keepOldSegments) {
          targetDay.route_segments = [];
        }
        const nextSaved = upsertPlanIntoList(degraded, get().savedPlans);
        set((state) => ({
          tripPlan: degraded,
          savedPlans: nextSaved,
          recalculatingDays: { ...state.recalculatingDays, [dayIndex]: false },
          routeErrors: {
            ...state.routeErrors,
            [dayIndex]: err instanceof Error ? err.message : '路线重算失败',
          },
        }));
      }
    } finally {
      if (dayRouteControllers.get(dayIndex) === controller) {
        dayRouteControllers.delete(dayIndex);
      }
    }
  },

  refreshWeather: async () => {
    const plan = get().tripPlan;
    if (!plan || get().isRefreshingWeather) return;
    const originPlanId = plan.plan_id;
    set({ isRefreshingWeather: true });
    try {
      const forecasts = await getCityWeather(plan.city);
      const latest = get().tripPlan;
      if (!latest || latest.plan_id !== originPlanId) {
        set({ isRefreshingWeather: false });
        return;
      }
      const next = {
        ...clonePlan(latest),
        weather_info: forecasts,
        updated_at: new Date().toISOString(),
      };
      const nextSaved = upsertPlanIntoList(next, get().savedPlans);
      set({
        tripPlan: next,
        savedPlans: nextSaved,
        isRefreshingWeather: false,
        toastNotice: '天气预报已刷新',
      });
    } catch (err) {
      set({
        isRefreshingWeather: false,
        toastNotice: err instanceof Error ? `天气刷新失败：${err.message}` : '天气刷新失败',
      });
    }
  },
}));
