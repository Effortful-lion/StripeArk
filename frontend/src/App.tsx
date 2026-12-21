import React, { useEffect, useRef } from 'react';
import { LeftWorkspace } from '@/components/LeftWorkspace';
import { MapCanvas } from '@/components/MapCanvas';
import { PlanFormModal } from '@/components/PlanFormModal';
import { PoiDetailDrawer } from '@/components/PoiDetailDrawer';
import { PoiSearchModal } from '@/components/PoiSearchModal';
import { SavedPlansDrawer } from '@/components/SavedPlansDrawer';
import { TopStatusBar } from '@/components/TopStatusBar';
import { useChatStore } from '@/stores/chatStore';
import { useTripStore } from '@/stores/tripStore';

export const App: React.FC = () => {
  const toastNotice = useTripStore((s) => s.toastNotice);
  const setToastNotice = useTripStore((s) => s.setToastNotice);
  const currentPlanId = useTripStore((s) => s.tripPlan?.plan_id);
  const prevPlanIdRef = useRef<string | undefined>(currentPlanId);

  useEffect(() => {
    if (!toastNotice) return;
    const timer = window.setTimeout(() => setToastNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastNotice, setToastNotice]);

  // 当用户切换到另一份过往规划、另存副本或新建全新行程时，自动中断并清空上一份行程遗留的对话流防串台
  useEffect(() => {
    if (prevPlanIdRef.current !== undefined && prevPlanIdRef.current !== currentPlanId) {
      const chat = useChatStore.getState();
      chat.cancelSending();
      chat.clearChat();
    }
    prevPlanIdRef.current = currentPlanId;
  }, [currentPlanId]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 print-full-width">
      <TopStatusBar />

      {/* 边界 #14：LeftWorkspace 与 MapCanvas 作为静态同级兄弟节点挂载，物理隔离高频聊天流 */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden print-full-width">
        <div className="w-full lg:w-[470px] xl:w-[510px] h-[55vh] lg:h-full border-b lg:border-b-0 lg:border-r border-slate-200 shrink-0 min-h-0 overflow-hidden print-full-width">
          <LeftWorkspace />
        </div>

        <div className="flex-1 h-[45vh] lg:h-full min-h-0 relative no-print">
          <MapCanvas />
        </div>
      </main>

      <PlanFormModal />
      <PoiSearchModal />
      <PoiDetailDrawer />
      <SavedPlansDrawer />

      {/* 轻量全局操作反馈 Toast */}
      {toastNotice && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-xl border border-slate-700 no-print">
          {toastNotice}
        </div>
      )}
    </div>
  );
};

export default App;
