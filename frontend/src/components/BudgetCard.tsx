import React from 'react';
import { Wallet } from 'lucide-react';
import { useTripStore } from '@/stores/tripStore';

export const BudgetCard: React.FC = () => {
  const tripPlan = useTripStore((s) => s.tripPlan);
  if (!tripPlan) return null;

  const { budget } = tripPlan;
  const items = [
    { label: '景点门票', value: budget.total_attractions },
    { label: '酒店住宿', value: budget.total_hotels },
    { label: '地道餐饮', value: budget.total_meals },
    { label: '市内交通', value: budget.total_transportation },
  ];

  return (
    <section className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm">
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <Wallet className="w-4 h-4 text-emerald-600" />
          <span>单人预算明细（实时随站点联动）</span>
        </div>
        <div className="text-sm font-extrabold text-emerald-700">
          总计 ¥{budget.total}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {items.map((it) => (
          <div
            key={it.label}
            className="bg-slate-50 border border-slate-200/60 rounded-xl px-2.5 py-2 text-center"
          >
            <div className="text-[11px] text-slate-500">{it.label}</div>
            <div className="text-xs font-bold text-slate-900 mt-0.5">
              ¥{it.value}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
