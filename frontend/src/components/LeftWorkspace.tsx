import React from 'react';
import { Compass, History, Sparkles } from 'lucide-react';
import { useTripStore } from '@/stores/tripStore';
import { getDayColor } from '@/utils/format';
import { BudgetCard } from './BudgetCard';
import { ChatAssistantPanel } from './ChatAssistantPanel';
import { DayTimeline } from './DayTimeline';
import { TripValidator } from './TripValidator';
import { WeatherStrip } from './WeatherStrip';

export const LeftWorkspace: React.FC = () => {
  const tripPlan = useTripStore((s) => s.tripPlan);
  const savedPlans = useTripStore((s) => s.savedPlans);
  const activeDayIndex = useTripStore((s) => s.activeDayIndex);
  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);
  const setFormModalOpen = useTripStore((s) => s.setFormModalOpen);
  const setSavedDrawerOpen = useTripStore((s) => s.setSavedDrawerOpen);

  if (!tripPlan) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-white">
        <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-4">
          <Compass className="w-6 h-6" />
        </div>
        <h2 className="text-base font-bold text-slate-900">
          尚未创建国内旅行路线
        </h2>
        <p className="text-xs text-slate-500 max-w-xs mt-1.5 leading-relaxed">
          点击下方按钮输入目的地城市、古镇或景区，立即生成带高德真实道路折线、天气与预算的完整行程。
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => setFormModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition"
          >
            <Sparkles className="w-4 h-4" />
            立即定制旅行计划
          </button>
          {savedPlans.length > 0 && (
            <button
              type="button"
              onClick={() => setSavedDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
            >
              <History className="w-4 h-4 text-blue-600" />
              从历史规划恢复 ({savedPlans.length})
            </button>
          )}
        </div>
      </div>
    );
  }

  const visibleDays =
    activeDayIndex === 'all'
      ? tripPlan.days
      : tripPlan.days.filter((d) => d.day_index === activeDayIndex);

  return (
    <div className="h-full flex flex-col bg-slate-50/70 print-full-width">
      {/* 可滚动行程主体区 */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3.5 print-full-width">
        {/* 打印专属标题 */}
        <div className="hidden print:block pb-2 border-b border-slate-300">
          <h1 className="text-xl font-bold text-slate-900">
            {tripPlan.city} {tripPlan.travel_days} 日旅行路线攻略（{tripPlan.start_date} ~{' '}
            {tripPlan.end_date}）
          </h1>
        </div>

        {/* 总体出行建议 */}
        {tripPlan.overall_suggestions && (
          <div className="bg-blue-50/70 border border-blue-200/70 rounded-2xl p-3 text-xs text-slate-700 leading-relaxed">
            <span className="font-bold text-blue-800">出行贴士：</span>
            {tripPlan.overall_suggestions}
          </div>
        )}

        <WeatherStrip />
        <BudgetCard />
        {/* 行程智能校验提醒（闭馆日 / 超距 / 同类馆 / 时间重叠） */}
        <TripValidator plan={tripPlan} />

        {/* 左栏天数切换 Tab（与右侧地图联动） */}
        <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 no-print">
          <button
            type="button"
            onClick={() => setActiveDayIndex('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
              activeDayIndex === 'all'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            全部 ({tripPlan.days.length}天)
          </button>
          {tripPlan.days.map((d) => {
            const c = getDayColor(d.day_index);
            const active = activeDayIndex === d.day_index;
            return (
              <button
                key={d.day_index}
                type="button"
                onClick={() => setActiveDayIndex(d.day_index)}
                style={active ? { backgroundColor: c.main, color: '#fff' } : undefined}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                  active
                    ? 'shadow-sm'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Day {d.day_index} · {d.stops.length}站
              </button>
            );
          })}
        </div>

        {/* 每日行程时间轴 */}
        <div className="space-y-4">
          {visibleDays.map((day) => (
            <DayTimeline key={day.day_index} day={day} />
          ))}
        </div>
      </div>

      {/* 底部驻留 AI 对话微调面板 */}
      <ChatAssistantPanel />
    </div>
  );
};
