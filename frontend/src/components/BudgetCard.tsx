import React, { useEffect, useState } from 'react';
import { NotebookPen, TrainFront, Wallet } from 'lucide-react';
import { useTripStore } from '@/stores/tripStore';

const SPEND_KEY = 'trip_planner_actual_spend_v1';

interface ActualSpend {
  attractions?: number;
  hotels?: number;
  meals?: number;
  transportation?: number;
  intercity?: number;
}

function loadSpend(planId: string): ActualSpend {
  try {
    const raw = window.localStorage.getItem(SPEND_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, ActualSpend>) : {};
    return all[planId] ?? {};
  } catch {
    return {};
  }
}

function saveSpend(planId: string, spend: ActualSpend): void {
  try {
    const raw = window.localStorage.getItem(SPEND_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, ActualSpend>) : {};
    all[planId] = spend;
    window.localStorage.setItem(SPEND_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

export const BudgetCard: React.FC = () => {
  const tripPlan = useTripStore((s) => s.tripPlan);
  const setWorkspaceTab = useTripStore((s) => s.setWorkspaceTab);
  const [recording, setRecording] = useState(false);
  const [spend, setSpend] = useState<ActualSpend>({});

  const planId = tripPlan?.plan_id ?? '';

  useEffect(() => {
    if (planId) setSpend(loadSpend(planId));
  }, [planId]);

  if (!tripPlan) return null;

  const { budget } = tripPlan;
  const intercityCost = budget.total_intercity ?? 0;
  const baseItems: Array<{
    key: keyof ActualSpend;
    label: string;
    value: number;
  }> = [
    { key: 'attractions', label: '景点门票', value: budget.total_attractions },
    { key: 'hotels', label: '酒店住宿', value: budget.total_hotels },
    { key: 'meals', label: '地道餐饮', value: budget.total_meals },
    { key: 'transportation', label: '市内交通', value: budget.total_transportation },
  ];
  const items =
    intercityCost > 0
      ? [...baseItems, { key: 'intercity' as const, label: '跨城火车', value: intercityCost }]
      : baseItems;

  const updateSpend = (key: keyof ActualSpend, raw: string) => {
    const v = raw.trim() === '' ? undefined : Math.max(0, Math.round(Number(raw)));
    const next: ActualSpend = { ...spend, [key]: Number.isFinite(v as number) ? v : undefined };
    setSpend(next);
    saveSpend(planId, next);
  };

  const hasAnySpend = items.some((it) => typeof spend[it.key] === 'number');
  const actualTotal = items.reduce((acc, it) => acc + (spend[it.key] ?? 0), 0);
  const diff = actualTotal - budget.total;

  return (
    <section className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm">
      <div className="flex items-center justify-between mb-2.5 gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 min-w-0">
          <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="truncate">单人预算明细</span>
          {intercityCost > 0 ? (
            <button
              type="button"
              onClick={() => setWorkspaceTab('budget')}
              className="px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold shrink-0 hover:bg-blue-100"
            >
              含火车票 ¥{intercityCost}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setWorkspaceTab('budget')}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700 text-[10px] font-semibold shrink-0 transition"
            >
              <TrainFront className="w-2.5 h-2.5" />
              <span>+查火车票</span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="text-sm font-extrabold text-emerald-700">
            总计 ¥{budget.total}
          </div>
          <button
            type="button"
            onClick={() => setRecording((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border transition ${
              recording
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
            }`}
            title="记录实际花费并与预算对比"
          >
            <NotebookPen className="w-3 h-3" />
            记账
          </button>
        </div>
      </div>

      <div
        className={`grid gap-2 ${
          recording
            ? 'grid-cols-2'
            : items.length === 5
              ? 'grid-cols-5'
              : 'grid-cols-4'
        }`}
      >
        {items.map((it) => (
          <div
            key={it.label}
            className={`border rounded-xl px-2 py-2 text-center ${
              it.key === 'intercity'
                ? 'bg-blue-50/70 border-blue-200/80'
                : 'bg-slate-50 border-slate-200/60'
            }`}
          >
            <div className="text-[11px] text-slate-500 truncate">{it.label}</div>
            <div className="text-xs font-bold text-slate-900 mt-0.5">
              ¥{it.value}
            </div>
            {recording && (
              <div className="mt-1.5 flex items-center justify-center gap-1">
                <span className="text-[10px] text-slate-400">实花</span>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={spend[it.key] ?? ''}
                  onChange={(e) => updateSpend(it.key, e.target.value)}
                  placeholder="0"
                  aria-label={`${it.label}实际花费`}
                  className="w-16 rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 text-center text-[11px] font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )}
          </div>
        ))}
      </div>

      {recording && (
        <div className="mt-2.5 flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200/60 px-3 py-2 text-[11px]">
          <span className="text-slate-600">
            预算 ¥{budget.total} · 实际已花 <strong className="text-slate-900">¥{actualTotal}</strong>
          </span>
          {hasAnySpend ? (
            diff > 0 ? (
              <span className="font-bold text-red-600">超支 ¥{diff}</span>
            ) : diff < 0 ? (
              <span className="font-bold text-emerald-700">结余 ¥{-diff}</span>
            ) : (
              <span className="font-bold text-slate-600">刚好用完预算</span>
            )
          ) : (
            <span className="text-slate-400">填入实际花费即可对比</span>
          )}
        </div>
      )}
    </section>
  );
};
