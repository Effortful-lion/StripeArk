import React, { useEffect, useRef, useState } from 'react';
import { AuthModal } from '@/components/AuthModal';
import { LeftWorkspace } from '@/components/LeftWorkspace';
import { MapCanvas } from '@/components/MapCanvas';
import { PlanFormModal } from '@/components/PlanFormModal';
import { PoiDetailDrawer } from '@/components/PoiDetailDrawer';
import { PoiSearchModal } from '@/components/PoiSearchModal';
import { SavedPlansDrawer } from '@/components/SavedPlansDrawer';
import { ShareView } from '@/components/ShareView';
import { TopStatusBar } from '@/components/TopStatusBar';
import type { TripPlan } from '@/types/protocol';
import { useChatStore } from '@/stores/chatStore';
import { useAuthStore } from '@/stores/authStore';
import { useTripStore } from '@/stores/tripStore';
import { clearShareHash, decodeSharePlan, SHARE_HASH_PREFIX } from '@/utils/sharePlan';

export const App: React.FC = () => {
  const toastNotice = useTripStore((s) => s.toastNotice);
  const setToastNotice = useTripStore((s) => s.setToastNotice);
  const currentPlanId = useTripStore((s) => s.tripPlan?.plan_id);
  const syncCloudTrips = useTripStore((s) => s.syncCloudTrips);
  const prevPlanIdRef = useRef<string | undefined>(currentPlanId);
  const initAuth = useAuthStore((s) => s.initAuth);
  const authModalOpen = useAuthStore((s) => s.authModalOpen);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);
  const onAuthSuccess = useAuthStore((s) => s.onAuthSuccess);
  const [sharePlan, setSharePlan] = useState<TripPlan | null>(null);

  useEffect(() => {
    void initAuth().then(() => syncCloudTrips());
  }, [initAuth, syncCloudTrips]);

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

  // 分享链接：URL hash 带 #share=... 时解码进入只读查看
  useEffect(() => {
    const handleHash = () => {
      const h = window.location.hash;
      if (!h.startsWith(SHARE_HASH_PREFIX)) {
        setSharePlan(null);
        return;
      }
      void decodeSharePlan(h.slice(SHARE_HASH_PREFIX.length)).then((p) => {
        if (p) setSharePlan(p);
        else {
          setSharePlan(null);
          setToastNotice('分享链接无效或已损坏');
        }
      });
    };
    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [setToastNotice]);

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
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => void onAuthSuccess().then(() => syncCloudTrips())}
      />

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
