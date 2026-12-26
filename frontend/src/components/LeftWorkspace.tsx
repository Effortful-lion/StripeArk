import React, { useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Compass,
  History,
  ListTree,
  Plus,
  Sparkles,
  TrainFront,
  Wallet,
} from 'lucide-react';
import { useTripStore } from '@/stores/tripStore';
import { getDayColor } from '@/utils/format';
import { BudgetCard } from './BudgetCard';
import { ChatAssistantPanel } from './ChatAssistantPanel';
import { DayTimeline } from './DayTimeline';
import {
  BudgetAndBookingPanel,
  InspirationFeedPanel,
} from './InspirationAndBudgetTabs';
import {
  TripOverviewPanel,
  UnassignedWishlistPanel,
} from './OverviewAndWishlistView';
import { RichTravelTipsCard } from './RichTravelText';
import { TripValidator } from './TripValidator';
import { WeatherStrip } from './WeatherStrip';

export const LeftWorkspace: React.FC = () => {
  const tripPlan = useTripStore((s) => s.tripPlan);
  const savedPlans = useTripStore((s) => s.savedPlans);
  const activeDayIndex = useTripStore((s) => s.activeDayIndex);
  const workspaceTab = useTripStore((s) => s.workspaceTab);
  const itinerarySubView = useTripStore((s) => s.itinerarySubView);
  const desktopAiDock = useTripStore((s) => s.desktopAiDock);

  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);
  const setWorkspaceTab = useTripStore((s) => s.setWorkspaceTab);
  const setItinerarySubView = useTripStore((s) => s.setItinerarySubView);
  const setAddingPoiForDayIndex = useTripStore((s) => s.setAddingPoiForDayIndex);
  const setFormModalOpen = useTripStore((s) => s.setFormModalOpen);
  const setSavedDrawerOpen = useTripStore((s) => s.setSavedDrawerOpen);

  const [mobileWeatherOpen, setMobileWeatherOpen] = useState(false);

  if (!tripPlan) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 sm:p-8 text-center bg-white">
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

  const firstWeather = tripPlan.weather_info?.[0];
  const unassignedCount = tripPlan.unassigned_stops?.length ?? 0;

  return (
    <div className="h-full flex flex-col bg-slate-50/70 print-full-width">
      {/* 工作台顶栏三态切换（对标携程线路工作台：行程详情 / 周边灵感 / 费用与预约） */}
      <div className="bg-white border-b border-slate-200/80 px-3 sm:px-4 shrink-0 no-print">
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { key: 'itinerary', label: '行程详情' },
              { key: 'inspiration', label: '周边灵感' },
              {
                key: 'budget',
                label: `交通与费用`,
                badge: `¥${tripPlan.budget?.total ?? 0}`,
              },
            ] as const
          ).map((tab) => {
            const active = workspaceTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setWorkspaceTab(tab.key)}
                className={`relative py-2.5 text-xs font-bold flex items-center justify-center gap-1 transition ${
                  active
                    ? 'text-blue-600'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                {'badge' in tab && tab.badge && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      active
                        ? 'bg-blue-50 text-blue-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
                {active && (
                  <span className="absolute bottom-0 left-6 right-6 h-0.5 rounded-full bg-blue-600" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 可滚动工作台主体区（移动端底部预留空间给常驻「继续问 AI 调整线路」悬浮条） */}
      <div className="flex-1 overflow-y-auto px-3 py-3 sm:p-4 pb-20 lg:pb-4 space-y-3 sm:space-y-3.5 print-full-width">
        {/* 打印专属标题 */}
        <div className="hidden print:block pb-2 border-b border-slate-300">
          <h1 className="text-xl font-bold text-slate-900">
            {tripPlan.city} {tripPlan.travel_days} 日旅行路线攻略（
            {tripPlan.start_date} ~ {tripPlan.end_date}）
          </h1>
        </div>

        {workspaceTab === 'inspiration' ? (
          <InspirationFeedPanel plan={tripPlan} />
        ) : workspaceTab === 'budget' ? (
          <BudgetAndBookingPanel plan={tripPlan} />
        ) : (
          <>
            {/* 移动端紧凑天气预算速览条 + 结构化富文本攻略贴士 */}
            <div className="lg:hidden space-y-2.5 no-print">
              <button
                type="button"
                onClick={() => setMobileWeatherOpen((v) => !v)}
                className="w-full rounded-2xl bg-white border border-slate-200/90 px-3.5 py-2 shadow-sm flex items-center justify-between gap-2 text-left"
              >
                <div className="flex items-center gap-2 min-w-0 text-xs">
                  <Wallet className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="font-bold text-slate-900 shrink-0">
                    预估 ¥{tripPlan.budget?.total ?? 0}
                  </span>
                  {firstWeather && (
                    <span className="text-slate-500 truncate">
                      · {firstWeather.day_weather} {firstWeather.night_temp}~
                      {firstWeather.day_temp}°C
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 shrink-0">
                  {mobileWeatherOpen ? '收起天气/预算' : '天气与预算'}
                  {mobileWeatherOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {mobileWeatherOpen && (
                <div className="space-y-2.5">
                  <WeatherStrip />
                  <BudgetCard />
                </div>
              )}

              <RichTravelTipsCard plan={tripPlan} defaultCollapsedOnMobile />
            </div>

            {/* 桌面端（>= lg）及打印模式：结构化富文本攻略贴士 + 天气条 + 预算四宫格 */}
            <div className="hidden lg:block print:block space-y-3">
              <RichTravelTipsCard plan={tripPlan} />
              <WeatherStrip />
              <BudgetCard />
            </div>

            {/* 行程智能校验提醒（闭馆日 / 雨天改室内等关键操作始终可见） */}
            <TripValidator plan={tripPlan} />

            {/* 跨城高铁 / 火车大交通快捷卡片（显示已选车次落地接驳或一键跳查票价） */}
            <div className="rounded-2xl bg-white border border-cyan-200/80 px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2.5 no-print">
              <div className="flex items-start gap-2 min-w-0">
                <div className="w-7 h-7 rounded-xl bg-cyan-50 text-cyan-700 flex items-center justify-center shrink-0 mt-0.5">
                  <TrainFront className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 text-xs">
                  {tripPlan.selected_outbound_train ||
                  tripPlan.selected_return_train ? (
                    <div className="space-y-0.5">
                      <div className="font-bold text-slate-900 truncate">
                        {tripPlan.selected_outbound_train
                          ? `去程 ${tripPlan.selected_outbound_train.trip}（${tripPlan.selected_outbound_train.departure_time}→${tripPlan.selected_outbound_train.arrival_time} · ${tripPlan.selected_outbound_train.seat_label} ¥${tripPlan.selected_outbound_train.seat_cost}）`
                          : '去程未绑定'}
                        {tripPlan.selected_return_train
                          ? ` ｜ 返程 ${tripPlan.selected_return_train.trip}（¥${tripPlan.selected_return_train.seat_cost}）`
                          : ''}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {tripPlan.selected_outbound_train?.arrival_transit_tip ||
                          `跨城火车票合计 ¥${tripPlan.budget?.total_intercity ?? 0} 已计入总预算`}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="font-bold text-slate-900">
                        跨城高铁 / 火车车次与票价
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {tripPlan.origin_city
                          ? `一键查询 ${tripPlan.origin_city} ⇄ ${tripPlan.city} 真实时刻表、分席别票价与出站地铁接驳`
                          : `查询前往「${tripPlan.city}」的真实车次、二等/一等/卧铺票价与出站接驳`}
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWorkspaceTab('budget')}
                className="px-2.5 py-1.5 rounded-xl bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 text-[11px] font-bold shrink-0 transition"
              >
                {tripPlan.selected_outbound_train ||
                tripPlan.selected_return_train
                  ? '换车次'
                  : '查车次票价'}
              </button>
            </div>

            {/* 吸顶日程胶囊栏（≡ 总览 / 全部细览 / 第1天..第N天 / 待安排 + 快捷加站） */}
            <div className="sticky -top-3 sm:-top-4 z-10 -mx-3 px-3 sm:-mx-4 sm:px-4 py-1.5 bg-slate-50/95 backdrop-blur-sm flex items-center gap-1.5 overflow-x-auto no-scrollbar no-print">
              <button
                type="button"
                onClick={() => {
                  setItinerarySubView('overview');
                  setActiveDayIndex('all');
                }}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  itinerarySubView === 'overview'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <ListTree className="w-3.5 h-3.5" />
                <span>总览</span>
              </button>

              {tripPlan.days.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setItinerarySubView('days');
                    setActiveDayIndex('all');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                    itinerarySubView === 'days' && activeDayIndex === 'all'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  全部 ({tripPlan.days.length}天)
                </button>
              )}

              {tripPlan.days.map((d) => {
                const c = getDayColor(d.day_index);
                const active =
                  itinerarySubView === 'days' && activeDayIndex === d.day_index;
                return (
                  <button
                    key={d.day_index}
                    type="button"
                    onClick={() => {
                      setItinerarySubView('days');
                      setActiveDayIndex(d.day_index);
                    }}
                    style={
                      active ? { backgroundColor: c.main, color: '#fff' } : undefined
                    }
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                      active
                        ? 'shadow-sm'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    第{d.day_index}天 · {d.stops.length}站
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setItinerarySubView('unassigned');
                  setActiveDayIndex('all');
                }}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  itinerarySubView === 'unassigned'
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Bookmark
                  className={`w-3 h-3 ${
                    itinerarySubView === 'unassigned'
                      ? 'text-white'
                      : 'text-amber-500'
                  }`}
                />
                <span>待安排</span>
                {unassignedCount > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      itinerarySubView === 'unassigned'
                        ? 'bg-white/25 text-white'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {unassignedCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  setAddingPoiForDayIndex(
                    itinerarySubView === 'unassigned'
                      ? 'unassigned'
                      : typeof activeDayIndex === 'number'
                        ? activeDayIndex
                        : tripPlan.days[0]?.day_index ?? 1
                  )
                }
                title="快速搜索添加地点"
                className="p-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-blue-600 hover:border-blue-300 shrink-0 transition"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 子视图内容切换：总览大纲 / 待安排心愿单 / 按日时间轴细览 */}
            {itinerarySubView === 'overview' ? (
              <TripOverviewPanel plan={tripPlan} />
            ) : itinerarySubView === 'unassigned' ? (
              <UnassignedWishlistPanel plan={tripPlan} />
            ) : (
              <div className="space-y-3.5 sm:space-y-4">
                {visibleDays.map((day) => (
                  <DayTimeline key={day.day_index} day={day} />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* 桌面端（>= lg）底部常驻 AI 微调面板；移动端通过底部常驻发光胶囊唤起半屏抽屉。
          右侧 AI 侧栏打开时让位给侧栏，避免同一个输入框出现两次 */}
      <div className={desktopAiDock ? 'hidden' : 'hidden lg:block shrink-0 no-print'}>
        <ChatAssistantPanel />
      </div>
    </div>
  );
};
