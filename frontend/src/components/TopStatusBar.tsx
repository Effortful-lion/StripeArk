import React, { useEffect } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  Compass,
  Download,
  FilePlus2,
  History,
  Printer,
  RefreshCw,
  Undo2,
  WifiOff,
} from 'lucide-react';
import { useTripStore } from '@/stores/tripStore';
import { copyTripMarkdown, downloadTripMarkdown } from '@/utils/exportMarkdown';

export const TopStatusBar: React.FC = () => {
  const tripPlan = useTripStore((s) => s.tripPlan);
  const savedPlans = useTripStore((s) => s.savedPlans);
  const useMockMode = useTripStore((s) => s.useMockMode);
  const healthStatus = useTripStore((s) => s.healthStatus);
  const healthChecking = useTripStore((s) => s.healthChecking);
  const healthError = useTripStore((s) => s.healthError);
  const undoStack = useTripStore((s) => s.undoStack);
  const isGeneratingPlan = useTripStore((s) => s.isGeneratingPlan);

  const refreshHealth = useTripStore((s) => s.refreshHealth);
  const toggleMockMode = useTripStore((s) => s.toggleMockMode);
  const setFormModalOpen = useTripStore((s) => s.setFormModalOpen);
  const setSavedDrawerOpen = useTripStore((s) => s.setSavedDrawerOpen);
  const undoLastChange = useTripStore((s) => s.undoLastChange);
  const setToastNotice = useTripStore((s) => s.setToastNotice);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  const handleCopyMd = async () => {
    if (!tripPlan) return;
    const ok = await copyTripMarkdown(tripPlan);
    setToastNotice(ok ? '已复制完整 Markdown 路书到剪贴板' : '复制失败，请使用下载按钮');
  };

  const handleDownloadMd = () => {
    if (!tripPlan) return;
    downloadTripMarkdown(tripPlan);
    setToastNotice('已导出 Markdown 行程攻略文件');
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const isBackendHealthy = Boolean(
    healthStatus?.ok && healthStatus.llm_ready && healthStatus.amap_ready
  );

  return (
    <header className="h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3 shrink-0 z-30 no-print">
      {/* 左侧品牌与当前城市摘要 */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
          <Compass className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm text-slate-900 tracking-tight truncate">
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

      {/* 中部接口模式与 /api/health 状态指示 */}
      <div className="flex items-center gap-2">
        <div className="hidden md:flex items-center gap-1.5 bg-slate-100 p-1 rounded-full border border-slate-200/80 text-xs">
          <button
            type="button"
            onClick={() => void toggleMockMode(true)}
            className={`px-2.5 py-1 rounded-full font-medium transition ${
              useMockMode
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Mock 独立模式
          </button>
          <button
            type="button"
            onClick={() => void toggleMockMode(false)}
            className={`px-2.5 py-1 rounded-full font-medium transition ${
              !useMockMode
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            真实后端联调
          </button>
        </div>

        <button
          type="button"
          onClick={() => void refreshHealth()}
          title={
            useMockMode
              ? '当前使用前端内置高保真 Mock 数据，点击可自检'
              : healthError || '点击重新检测 GET /api/health'
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border transition ${
            useMockMode
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : isBackendHealthy
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
          }`}
        >
          {healthChecking ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : useMockMode || isBackendHealthy ? (
            <CheckCircle2 className="w-3.5 h-3.5" />
          ) : (
            <WifiOff className="w-3.5 h-3.5" />
          )}
          <span className="hidden lg:inline">
            {useMockMode
              ? 'Mock 就绪'
              : isBackendHealthy
                ? '后端 /api/health 正常'
                : '后端未连接'}
          </span>
        </button>
      </div>

      {/* 右侧操作按钮区 */}
      <div className="flex items-center gap-1.5">
        {undoStack.length > 0 && (
          <button
            type="button"
            disabled={isGeneratingPlan}
            onClick={undoLastChange}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 transition"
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
              onClick={() => void handleCopyMd()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 transition"
              title="复制 Markdown 完整攻略到剪贴板"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">复制攻略</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMd}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 transition"
              title="下载 .md 路书文件"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">导出 .md</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 transition"
              title="打印或另存为 PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">PDF</span>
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
  );
};
