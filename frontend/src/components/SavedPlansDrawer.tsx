import React, { useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Copy,
  FolderOpen,
  History,
  MapPin,
  Pencil,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useTripStore, type SavedPlanEntry } from '@/stores/tripStore';
import { formatTransportLabel } from '@/utils/format';

function formatSavedTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '刚刚';
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${m}-${d} ${hh}:${mm}`;
}

export const SavedPlansDrawer: React.FC = () => {
  const isOpen = useTripStore((s) => s.isSavedDrawerOpen);
  const savedPlans = useTripStore((s) => s.savedPlans);
  const activePlan = useTripStore((s) => s.tripPlan);
  const isGenerating = useTripStore((s) => s.isGeneratingPlan);

  const setSavedDrawerOpen = useTripStore((s) => s.setSavedDrawerOpen);
  const switchToSavedPlan = useTripStore((s) => s.switchToSavedPlan);
  const duplicateSavedPlan = useTripStore((s) => s.duplicateSavedPlan);
  const renameSavedPlan = useTripStore((s) => s.renameSavedPlan);
  const toggleFavoriteSavedPlan = useTripStore((s) => s.toggleFavoriteSavedPlan);
  const reusePlanAsForm = useTripStore((s) => s.reusePlanAsForm);
  const deleteSavedPlan = useTripStore((s) => s.deleteSavedPlan);
  const setFormModalOpen = useTripStore((s) => s.setFormModalOpen);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [keyword, setKeyword] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  if (!isOpen) return null;

  const cities = Array.from(new Set(savedPlans.map((e) => e.plan.city)));
  const visiblePlans = savedPlans
    .filter((e) => {
      if (onlyFavorites && !e.favorite) return false;
      if (cityFilter !== 'all' && e.plan.city !== cityFilter) return false;
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        const hay = `${e.title} ${e.plan.city} ${e.plan.days.map((d) => d.description).join(' ')}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    })
    .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)));

  const startRename = (entry: SavedPlanEntry) => {
    setEditingId(entry.id);
    setDraftTitle(entry.title);
  };

  const commitRename = (planId: string) => {
    if (draftTitle.trim()) {
      renameSavedPlan(planId, draftTitle);
    }
    setEditingId(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-end sm:items-stretch justify-end no-print"
      onClick={() => setSavedDrawerOpen(false)}
    >
      <div
        className="bg-white w-full sm:max-w-md h-[88dvh] sm:h-full rounded-t-2xl sm:rounded-none shadow-2xl border-t sm:border-t-0 sm:border-l border-slate-200 flex flex-col overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部标题栏 */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-bold text-slate-900">过往行程规划库</h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                {savedPlans.length} / 20
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              新建与修改均自动归档保存，点击任意方案即可秒切路线与地图
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSavedDrawerOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            title="关闭抽屉"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 快捷另存副本操作栏 */}
        {activePlan && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-600 truncate">
              当前：<strong className="text-slate-900">{activePlan.city}</strong>（{activePlan.travel_days}天）
            </span>
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => duplicateSavedPlan(activePlan.plan_id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-blue-300 hover:text-blue-700 text-xs font-semibold text-slate-700 shadow-sm disabled:opacity-50 transition shrink-0"
              title="将当前方案复制一份独立副本，方便做 A/B 两版路线对比微调"
            >
              <Copy className="w-3 h-3" />
              另存为副本对比
            </button>
          </div>
        )}

        {/* 历史规划卡片列表 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* 搜索与筛选栏 */}
          {savedPlans.length > 0 && (
            <div className="space-y-2 pb-1">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="搜索标题、城市或行程描述..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setOnlyFavorites(!onlyFavorites)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                    onlyFavorites
                      ? 'bg-amber-50 border-amber-300 text-amber-700'
                      : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  <Star className={`w-3 h-3 ${onlyFavorites ? 'fill-amber-400 text-amber-500' : ''}`} />
                  仅看收藏
                </button>
                <select
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  className="px-2.5 py-1 rounded-full border border-slate-200 text-[11px] font-semibold text-slate-600 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="all">全部城市</option>
                  {cities.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-400 ml-auto">
                  显示 {visiblePlans.length} / {savedPlans.length}
                </span>
              </div>
            </div>
          )}

          {savedPlans.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <FolderOpen className="w-5 h-5" />
              </div>
              <div className="text-xs text-slate-500">
                暂无已保存的旅行规划，创建第一份后会自动保存在这里
              </div>
              <button
                type="button"
                onClick={() => {
                  setSavedDrawerOpen(false);
                  setFormModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
              >
                立即新建规划
              </button>
            </div>
          ) : (
            visiblePlans.map((entry) => {
              const isCurrent = entry.id === activePlan?.plan_id;
              const isEditing = editingId === entry.id;
              const totalStops = entry.plan.days.reduce(
                (acc, d) => acc + d.stops.length,
                0
              );
              const primaryMode = entry.plan.days[0]?.transportation ?? 'driving';

              return (
                <div
                  key={entry.id}
                  onClick={() => {
                    if (!isEditing && !isCurrent && !isGenerating) {
                      switchToSavedPlan(entry.id);
                    }
                  }}
                  className={`rounded-2xl border p-3.5 transition ${
                    isCurrent
                      ? 'border-blue-500 bg-blue-50/40 ring-2 ring-blue-100'
                      : 'border-slate-200 hover:border-blue-300 bg-white cursor-pointer hover:shadow-sm'
                  }`}
                >
                  {/* 标题与状态角标 */}
                  <div className="flex items-start justify-between gap-2">
                    {isEditing ? (
                      <div
                        className="flex items-center gap-1.5 flex-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          autoFocus
                          maxLength={40}
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(entry.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="flex-1 rounded-lg border border-blue-400 px-2.5 py-1 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(entry.id)}
                          className="p-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                          title="确认保存名称"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
                          title="取消"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-bold text-slate-900 truncate">
                            {entry.title}
                          </h4>
                          {isCurrent && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white shrink-0">
                              当前查看
                            </span>
                          )}
                          {entry.favorite && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0 inline-flex items-center gap-0.5">
                              <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-500" />
                              收藏
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    <span className="text-xs font-bold text-emerald-700 shrink-0">
                      ¥{entry.plan.budget?.total ?? 0}
                    </span>
                  </div>

                  {/* 核心行程指标摘要 */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-400" />
                      {entry.plan.city} · {entry.plan.travel_days}天 · {totalStops}站
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      {entry.plan.start_date}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium">
                      {formatTransportLabel(primaryMode)}
                    </span>
                  </div>

                  {/* 底部修改时间与单条操作按钮 */}
                  <div
                    className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="w-3 h-3" />
                      更新于 {formatSavedTime(entry.savedAt)}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleFavoriteSavedPlan(entry.id)}
                        className={`p-1.5 rounded-lg transition ${
                          entry.favorite
                            ? 'text-amber-500 hover:bg-amber-50'
                            : 'text-slate-400 hover:text-amber-500 hover:bg-amber-50'
                        }`}
                        title={entry.favorite ? '取消收藏' : '收藏并置顶'}
                      >
                        <Star className={`w-3.5 h-3.5 ${entry.favorite ? 'fill-amber-400' : ''}`} />
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => reusePlanAsForm(entry.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-40"
                        title="复用此行程参数重新生成"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                      {!isCurrent && (
                        <button
                          type="button"
                          disabled={isGenerating}
                          onClick={() => switchToSavedPlan(entry.id)}
                          className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold disabled:opacity-40 transition"
                        >
                          加载路线
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startRename(entry)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                        title="重命名此方案"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => duplicateSavedPlan(entry.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-slate-100 disabled:opacity-40"
                        title="复制一份副本"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => deleteSavedPlan(entry.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40"
                        title="删除此方案"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
