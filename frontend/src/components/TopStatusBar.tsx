import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Download,
  FilePlus2,
  History,
  Info,
  RefreshCw,
  Share2,
  Sparkles,
  Undo2,
  WifiOff,
} from 'lucide-react';
import { useTripStore } from '@/stores/tripStore';
import { useAuthStore } from '@/stores/authStore';
import { ExportModal } from './ExportModal';
import { ChecklistModal } from './ChecklistModal';
import { PrefsPanel } from './PrefsPanel';
import { ShareModal } from './ShareModal';
import { UsagePolicyModal } from './UsagePolicyModal';

export const TopStatusBar: React.FC = () => {
  const tripPlan = useTripStore((s) => s.tripPlan);
  const savedPlans = useTripStore((s) => s.savedPlans);
  const healthStatus = useTripStore((s) => s.healthStatus);
  const healthChecking = useTripStore((s) => s.healthChecking);
  const healthError = useTripStore((s) => s.healthError);
  const undoStack = useTripStore((s) => s.undoStack);
  const isGeneratingPlan = useTripStore((s) => s.isGeneratingPlan);

  const refreshHealth = useTripStore((s) => s.refreshHealth);
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);
  const logout = useAuthStore((s) => s.logout);
  const setFormModalOpen = useTripStore((s) => s.setFormModalOpen);
  const setSavedDrawerOpen = useTripStore((s) => s.setSavedDrawerOpen);
  const undoLastChange = useTripStore((s) => s.undoLastChange);
  const setToastNotice = useTripStore((s) => s.setToastNotice);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  const isBackendHealthy = Boolean(
    healthStatus?.ok && healthStatus.llm_ready && healthStatus.amap_ready
  );

  return (
    <>
    <header className="h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3 shrink-0 z-30 no-print">
      {/* 左侧品牌与当前城市摘要 */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
          <Compass className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline font-bold text-sm text-slate-900 tracking-tight truncate">
              行迹 · 国内旅行智能路线台
            </span>
            {tripPlan && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/70">
                {tripPlan.city} · {tripPlan.travel_days}天 ({tripPlan.start_date})
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 中部 /api/health 状态指示 */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void refreshHealth()}
          title={healthError || '点击重新检测 GET /api/health'}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border transition ${
            isBackendHealthy
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-amber-50 text-amber-700 border-amber-200'
          }`}
        >
          {healthChecking ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : isBackendHealthy ? (
            <CheckCircle2 className="w-3.5 h-3.5" />
          ) : (
            <WifiOff className="w-3.5 h-3.5" />
          )}
          <span className="hidden lg:inline">
            {isBackendHealthy ? '后端 /api/health 正常' : '后端未连接'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setUsageOpen(true)}
          title="使用额度、超时与限流说明（为什么会被限流、什么时候恢复）"
          className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-100 transition"
        >
          <Info className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">使用须知</span>
        </button>

        <button
          type="button"
          onClick={() => setPrefsOpen(true)}
          title="查看/编辑系统记住的旅行偏好（偏好标签/住宿/交通/常用城市）"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-100 transition"
        >
          <Sparkles className="w-3.5 h-3.5 text-blue-600" />
          <span>我的偏好</span>
        </button>

        {user ? (
          <div className="flex items-center gap-1.5">
            <span className="hidden sm:inline text-xs text-slate-600 max-w-[140px] truncate" title={user.email}>
              {user.email}
            </span>
            <button
              type="button"
              onClick={() => {
                logout();
                setToastNotice('已退出登录，行程仍保留在本地');
              }}
              className="px-2 py-1 rounded-full text-xs border border-slate-200 text-slate-600 hover:bg-slate-100"
            >
              退出
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
          >
            登录 / 注册
          </button>
        )}
      </div>

      {/* 右侧操作按钮区 */}
      <div className="flex items-center gap-1.5">
        {undoStack.length > 0 && (
          <button
            type="button"
            disabled={isGeneratingPlan}
            onClick={undoLastChange}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 transition"
            title="撤销上一次 AI 或手动修改"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">撤销 ({undoStack.length})</span>
          </button>
        )}

        {tripPlan && (
          <>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 transition"
              title="生成只读分享链接：好友打开可看行程与地图，不能修改"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">分享</span>
            </button>
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 transition"
              title="导出行程：PDF 文档 / PNG 长图 / 日历 .ics / 复制 Markdown 攻略"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">导出</span>
            </button>
            <button
              type="button"
              onClick={() => setChecklistOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 transition"
              title="行前清单：按行程与天气自动生成待带物品"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">行前清单</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setSavedDrawerOpen(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-200 transition"
          title="查看、切换或管理过往保存的行程规划"
        >
          <History className="w-3.5 h-3.5 text-blue-600" />
          <span className="hidden sm:inline">历史规划</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700">
            {savedPlans.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setFormModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          <span>新建规划</span>
        </button>
      </div>
    </header>
    <PrefsPanel open={prefsOpen} onClose={() => setPrefsOpen(false)} />
    <ShareModal open={shareOpen} plan={tripPlan} onClose={() => setShareOpen(false)} />
    <ExportModal open={exportOpen} plan={tripPlan} onClose={() => setExportOpen(false)} />
    <ChecklistModal open={checklistOpen} plan={tripPlan} onClose={() => setChecklistOpen(false)} />
    <UsagePolicyModal open={usageOpen} onClose={() => setUsageOpen(false)} />
    </>
  );
};
