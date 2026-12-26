import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Map as MapIcon,
  Plus,
  Sparkles,
} from 'lucide-react';
import { AuthModal } from '@/components/AuthModal';
import { ChatAssistantPanel } from '@/components/ChatAssistantPanel';
import { LeftWorkspace } from '@/components/LeftWorkspace';
import { MapCanvas } from '@/components/MapCanvas';
import { PlanFormModal } from '@/components/PlanFormModal';
import { PoiDetailDrawer } from '@/components/PoiDetailDrawer';
import { PoiSearchModal } from '@/components/PoiSearchModal';
import { SavedPlansDrawer } from '@/components/SavedPlansDrawer';
import { ShareView } from '@/components/ShareView';
import { TopStatusBar } from '@/components/TopStatusBar';
import { getShortShare } from '@/services/api';
import type { TripPlan } from '@/types/protocol';
import { useChatStore } from '@/stores/chatStore';
import { useAuthStore } from '@/stores/authStore';
import { useTripStore } from '@/stores/tripStore';
import {
  clearShareHash,
  decodeSharePlan,
  extractShortShareCode,
  SHARE_HASH_PREFIX,
} from '@/utils/sharePlan';

function hasShareHashInLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hash;
  return Boolean(extractShortShareCode(h) || h.startsWith(SHARE_HASH_PREFIX));
}

export const App: React.FC = () => {
  const tripPlan = useTripStore((s) => s.tripPlan);
  const activeDayIndex = useTripStore((s) => s.activeDayIndex);
  const itinerarySubView = useTripStore((s) => s.itinerarySubView);
  const mobileSheetSnap = useTripStore((s) => s.mobileSheetSnap);
  const isMobileChatOpen = useTripStore((s) => s.isMobileChatOpen);
  const desktopAiDock = useTripStore((s) => s.desktopAiDock);
  const desktopMapCollapsed = useTripStore((s) => s.desktopMapCollapsed);
  const setDesktopAiDock = useTripStore((s) => s.setDesktopAiDock);
  const toggleDesktopMapCollapsed = useTripStore((s) => s.toggleDesktopMapCollapsed);
  const toastNotice = useTripStore((s) => s.toastNotice);

  const setMobileSheetSnap = useTripStore((s) => s.setMobileSheetSnap);
  const setMobileChatOpen = useTripStore((s) => s.setMobileChatOpen);
  const setAddingPoiForDayIndex = useTripStore((s) => s.setAddingPoiForDayIndex);
  const setToastNotice = useTripStore((s) => s.setToastNotice);

  const currentPlanId = tripPlan?.plan_id;
  const prevPlanIdRef = useRef<string | undefined>(currentPlanId);
  const touchStartYRef = useRef<number | null>(null);

  const isChatSending = useChatStore((s) => s.isSending);
  const chatStreamingStage = useChatStore((s) => s.streamingStage);
  const initAuth = useAuthStore((s) => s.initAuth);
  const authModalOpen = useAuthStore((s) => s.authModalOpen);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);
  const onAuthSuccess = useAuthStore((s) => s.onAuthSuccess);
  const [sharePlan, setSharePlan] = useState<TripPlan | null>(null);
  const [shareLoading, setShareLoading] = useState<boolean>(hasShareHashInLocation);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (!toastNotice) return;
    const timer = window.setTimeout(() => setToastNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastNotice, setToastNotice]);

  // 切换行程时自动中断并清空旧对话流，防串台
  useEffect(() => {
    if (prevPlanIdRef.current !== undefined && prevPlanIdRef.current !== currentPlanId) {
      const chat = useChatStore.getState();
      chat.cancelSending();
      chat.clearChat();
    }
    prevPlanIdRef.current = currentPlanId;
  }, [currentPlanId]);

  // 分享链接只读视图检测（兼容 #s=8位短链 与 #share=离线压缩长链）
  useEffect(() => {
    let activeCtrl: AbortController | null = null;

    const handleHash = () => {
      activeCtrl?.abort();
      activeCtrl = null;

      const h = window.location.hash;
      const shortCode = extractShortShareCode(h);

      if (shortCode) {
        const ctrl = new AbortController();
        activeCtrl = ctrl;
        setShareLoading(true);
        void getShortShare(shortCode, ctrl.signal)
          .then((p) => {
            if (ctrl.signal.aborted) return;
            setSharePlan(p);
            setShareLoading(false);
          })
          .catch((err) => {
            if (ctrl.signal.aborted) return;
            setSharePlan(null);
            setShareLoading(false);
            clearShareHash();
            setToastNotice(
              err instanceof Error ? err.message : '分享短链不存在或已过期'
            );
          });
        return;
      }

      if (h.startsWith(SHARE_HASH_PREFIX)) {
        setShareLoading(true);
        void decodeSharePlan(h.slice(SHARE_HASH_PREFIX.length)).then((p) => {
          setShareLoading(false);
          if (p) {
            setSharePlan(p);
          } else {
            setSharePlan(null);
            clearShareHash();
            setToastNotice('分享链接无效或已损坏');
          }
        });
        return;
      }

      setShareLoading(false);
      setSharePlan(null);
    };

    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => {
      activeCtrl?.abort();
      window.removeEventListener('hashchange', handleHash);
    };
  }, [setToastNotice]);

  if (shareLoading && !sharePlan) {
    return (
      <div className="h-[100dvh] w-full flex flex-col items-center justify-center bg-slate-50 px-6 text-center gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
        <div className="text-sm font-bold text-slate-800">
          正在打开分享的旅行路线…
        </div>
        <button
          type="button"
          onClick={() => {
            clearShareHash();
            setShareLoading(false);
            setSharePlan(null);
          }}
          className="mt-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-600 hover:bg-slate-100"
        >
          返回首页自己规划
        </button>
      </div>
    );
  }

  if (sharePlan) {
    return (
      <ShareView
        plan={sharePlan}
        onExit={() => {
          clearShareHash();
          setSharePlan(null);
        }}
      />
    );
  }

  // 移动端抽屉顶部拖拽条手势（下拉展开全屏大地图，上推切沉浸攻略阅读，避免干扰列表内部滚动）
  const handleSheetTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleSheetTouchEnd = (e: React.TouchEvent) => {
    const startY = touchStartYRef.current;
    touchStartYRef.current = null;
    if (startY === null) return;
    const endY = e.changedTouches[0]?.clientY ?? startY;
    const deltaY = endY - startY;
    if (Math.abs(deltaY) < 32) return;

    if (deltaY > 0) {
      // 向下拉抽屉：expanded -> half -> map(全屏地图)
      setMobileSheetSnap(mobileSheetSnap === 'expanded' ? 'half' : 'map');
    } else {
      // 向上推抽屉：map -> half -> expanded(满屏阅读)
      setMobileSheetSnap(mobileSheetSnap === 'map' ? 'half' : 'expanded');
    }
  };

  const mobileMapHeightCls = !tripPlan
    ? 'h-0'
    : mobileSheetSnap === 'map'
      ? 'h-full'
      : mobileSheetSnap === 'expanded'
        ? 'h-[15%]'
        : 'h-[36%]';

  const handleQuickAddPlace = () => {
    if (!tripPlan) return;
    if (itinerarySubView === 'unassigned') {
      setAddingPoiForDayIndex('unassigned');
    } else if (typeof activeDayIndex === 'number') {
      setAddingPoiForDayIndex(activeDayIndex);
    } else {
      setAddingPoiForDayIndex(tripPlan.days[0]?.day_index ?? 1);
    }
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-slate-50 print-full-width">
      <TopStatusBar />

      {/*
        桌面端（>= lg）：经典左栏工作台 + 右侧全高 3D 地图双栏并排；
        移动端（< lg）：对标携程「上图下表」半屏联动抽屉 —— 顶部露出实时联动的活地图，底部为可上推/下拉的圆角行程抽屉，MapCanvas 全程单实例零重建！
      */}
      <main className="flex-1 relative flex flex-col lg:flex-row min-h-0 overflow-hidden print-full-width">
        {/* 地图层：移动端排在上方（随抽屉档位平滑伸缩高度），桌面端排在右侧 flex-1（可一键收起让位给行程与 AI 侧栏） */}
        <div
          className={`order-1 lg:order-3 relative w-full ${mobileMapHeightCls} lg:h-full lg:flex-1 shrink-0 lg:shrink min-h-0 transition-[height] duration-200 ease-out no-print ${
            desktopMapCollapsed ? 'lg:hidden' : ''
          }`}
        >
          <MapCanvas />
          {tripPlan && (
            <button
              type="button"
              onClick={toggleDesktopMapCollapsed}
              title="收起地图，把宽度让给行程与 AI 侧栏"
              className="hidden lg:inline-flex absolute top-3 right-3 z-20 items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/95 backdrop-blur shadow-sm border border-slate-200 text-[11px] font-semibold text-slate-600 hover:text-blue-600 hover:border-blue-300 transition"
            >
              <MapIcon className="w-3.5 h-3.5" />
              收起地图
            </button>
          )}
        </div>

        {/* 工作台层：移动端排在下方圆角抽屉（全屏地图态收起），桌面端排在左侧固定宽栏 */}
        <div
          className={`order-2 lg:order-1 ${
            tripPlan && mobileSheetSnap === 'map' ? 'hidden' : 'flex'
          } lg:flex flex-col w-full ${
            desktopMapCollapsed
              ? 'lg:w-auto lg:flex-1 xl:w-auto'
              : 'lg:w-[470px] xl:w-[510px] lg:flex-none'
          } flex-1 lg:h-full lg:border-r border-slate-200 shrink-0 min-h-0 overflow-hidden bg-white lg:bg-slate-50 ${
            tripPlan
              ? 'rounded-t-2xl lg:rounded-none shadow-[0_-6px_24px_rgba(15,23,42,0.12)] lg:shadow-none -mt-2 lg:mt-0 z-10'
              : ''
          } print-full-width`}
        >
          {/* 移动端专属：可上下拖拽 / 点击切换的半屏抽屉把手栏 */}
          {tripPlan && (
            <div
              onTouchStart={handleSheetTouchStart}
              onTouchEnd={handleSheetTouchEnd}
              className="lg:hidden bg-white px-3 pt-2 pb-1.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0 select-none cursor-grab active:cursor-grabbing no-print"
            >
              <button
                type="button"
                onClick={() => setMobileSheetSnap('map')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition"
              >
                <MapIcon className="w-3 h-3 text-blue-600" />
                <span>下拉全屏地图</span>
              </button>

              <button
                type="button"
                aria-label="切换半屏与满屏行程抽屉"
                onClick={() =>
                  setMobileSheetSnap(
                    mobileSheetSnap === 'expanded' ? 'half' : 'expanded'
                  )
                }
                className="py-1 px-4 flex items-center justify-center"
              >
                <span className="w-9 h-1.5 rounded-full bg-slate-300 block" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setMobileSheetSnap(
                    mobileSheetSnap === 'expanded' ? 'half' : 'expanded'
                  )
                }
                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition"
              >
                {mobileSheetSnap === 'expanded' ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>半屏地图</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>展开阅读</span>
                  </>
                )}
              </button>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-hidden">
            <LeftWorkspace />
          </div>
        </div>

        {/* 桌面端 AI 侧栏：与左侧行程规划并排，边微调边看到线路与预算变化 */}
        {tripPlan && desktopAiDock && (
          <div
            data-testid="desktop-ai-dock"
            className="hidden lg:flex order-3 lg:order-2 w-[360px] xl:w-[400px] flex-col min-h-0 border-r border-slate-200 bg-white no-print"
          >
            <ChatAssistantPanel
              mobileFullScreen
              keepOpenOnEntitySelect
              onCloseDrawer={() => setDesktopAiDock(false)}
            />
          </div>
        )}



        {/* 移动端底部常驻发光悬浮胶囊：「继续问 AI 调整线路」 + 「+」快捷加站（对标视频 01:28 ~ 02:25） */}
        {tripPlan && mobileSheetSnap !== 'map' && !isMobileChatOpen && (
          <div className="lg:hidden fixed bottom-3 left-4 right-4 z-30 pb-safe flex items-center gap-2.5 pointer-events-none no-print">
            <button
              type="button"
              onClick={() => setMobileChatOpen(true)}
              className="pointer-events-auto flex-1 h-11 rounded-full bg-white/95 backdrop-blur-md shadow-[0_6px_24px_rgba(37,99,235,0.22)] border border-blue-200/90 ring-2 ring-cyan-300/35 px-4 flex items-center justify-center gap-2 text-xs font-bold text-blue-700 active:scale-[0.99] transition min-w-0"
            >
              {isChatSending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                  <span className="truncate">
                    {chatStreamingStage || 'AI 正在调整线路...'}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>继续问 AI 调整线路</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleQuickAddPlace}
              title="快速搜索添加地点或待安排心愿单"
              className="pointer-events-auto w-11 h-11 rounded-full bg-white/95 backdrop-blur-md shadow-lg border border-slate-200 flex items-center justify-center text-slate-800 active:bg-slate-100 shrink-0 transition"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        )}
      </main>

      {/* 移动端半屏滑出 AI 行程微调助手抽屉（不打断地图与行程上下文） */}
      {tripPlan && isMobileChatOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-[2px] flex items-end no-print"
          onClick={() => setMobileChatOpen(false)}
        >
          <div
            className="w-full h-[80dvh] bg-white rounded-t-2xl shadow-2xl border-t border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pt-2 pb-0.5 bg-slate-50 flex justify-center shrink-0">
              <span className="w-9 h-1.5 rounded-full bg-slate-300 block" />
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <ChatAssistantPanel
                mobileFullScreen
                onCloseDrawer={() => setMobileChatOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      <PlanFormModal />
      <PoiSearchModal />
      <PoiDetailDrawer />
      <SavedPlansDrawer />
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => void onAuthSuccess()}
      />

      {/* 轻量全局操作反馈 Toast（移动端自动抬高避开底部悬浮 AI 胶囊） */}
      {toastNotice && (
        <div className="fixed bottom-[72px] sm:bottom-16 lg:bottom-5 left-4 right-4 lg:left-auto lg:right-5 lg:max-w-md z-50 bg-slate-900/95 text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-xl border border-slate-700 text-center lg:text-left no-print">
          {toastNotice}
        </div>
      )}
    </div>
  );
};

export default App;
