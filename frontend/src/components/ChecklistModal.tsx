import React, { useEffect, useMemo, useState } from 'react';
import { Check, ClipboardCheck, RotateCcw, X } from 'lucide-react';
import type { TripPlan } from '@/types/protocol';
import { useAuthStore } from '@/stores/authStore';
import { loadPrefsMemory } from '@/utils/prefsMemory';
import { generateChecklist, loadChecklistChecks, saveChecklistChecks } from '@/utils/checklist';

interface ChecklistModalProps {
  open: boolean;
  plan: TripPlan | null;
  onClose: () => void;
}

/** 行前清单：按行程/天气/用户偏好自动生成物品清单，可勾选（按 plan_id 记住） */
export const ChecklistModal: React.FC<ChecklistModalProps> = ({ open, plan, onClose }) => {
  const profile = useAuthStore((s) => s.profile);
  const [checks, setChecks] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (open && plan) setChecks(loadChecklistChecks(plan.plan_id));
  }, [open, plan]);

  const hints = useMemo(() => {
    if (profile) {
      return { companionNote: profile.companion_note, customPrefs: profile.custom_prefs };
    }
    return { customPrefs: loadPrefsMemory()?.customPrefs ?? [] };
  }, [profile]);

  const items = useMemo(() => (plan ? generateChecklist(plan, hints) : []), [plan, hints]);

  if (!open || !plan) return null;

  const toggle = (id: string) => {
    const next = { ...checks, [id]: !checks[id] };
    setChecks(next);
    saveChecklistChecks(plan.plan_id, next);
  };

  const reset = () => {
    setChecks({});
    saveChecklistChecks(plan.plan_id, {});
  };

  const doneCount = items.filter((i) => checks[i.id]).length;
  const groups: string[] = [];
  for (const it of items) {
    if (!groups.includes(it.group)) groups.push(it.group);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[88dvh] sm:max-h-[90vh] overflow-y-auto pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-blue-600" />
              行前清单
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              按你的行程、天气和偏好自动生成 · 已准备 {doneCount} / {items.length}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-slate-500 hover:text-slate-800 hover:bg-slate-100"
              title="清空本行程的全部勾选"
            >
              <RotateCcw className="w-3 h-3" />
              重置
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              title="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4 text-xs">
          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all"
              style={{ width: `${items.length ? (doneCount / items.length) * 100 : 0}%` }}
            />
          </div>
          {groups.map((group) => (
            <div key={group}>
              <div className="font-semibold text-slate-700 mb-1.5">{group}</div>
              <ul className="space-y-1">
                {items
                  .filter((i) => i.group === group)
                  .map((item) => {
                    const checked = Boolean(checks[item.id]);
                    return (
                      <li key={item.id}>
                        <label className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-slate-50 cursor-pointer">
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <input
                            type="checkbox"
                            className="sr-only"
                            checked={checked}
                            onChange={() => toggle(item.id)}
                          />
                          <span className={checked ? 'line-through text-slate-400' : 'text-slate-700'}>
                            {item.label}
                          </span>
                        </label>
                      </li>
                    );
                  })}
              </ul>
            </div>
          ))}
          <p className="text-[11px] text-slate-400 leading-relaxed">
            清单依据：行程中的博物馆/酒店/交通方式、行程期间天气预报、你在「我的偏好」登记的同行人与晕车信息；勾选状态按这份行程保存在本机。
          </p>
        </div>
      </div>
    </div>
  );
};
