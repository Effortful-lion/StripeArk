import React, { useEffect, useState } from 'react';
import {
  CalendarDays,
  Check,
  ClipboardCopy,
  Download,
  FileImage,
  FileText,
  Loader2,
  X,
} from 'lucide-react';
import type { TripPlan } from '@/types/protocol';
import { exportTripPlanPng } from '@/utils/exportPng';
import { exportTripPlanPdf } from '@/utils/exportPdf';
import { exportTripPlanIcs } from '@/utils/exportIcs';
import { copyTripMarkdown } from '@/utils/exportMarkdown';

interface ExportModalProps {
  open: boolean;
  plan: TripPlan | null;
  onClose: () => void;
}

type ExportKind = 'pdf' | 'png' | 'ics' | 'md';

/** 导出弹窗：一个入口，选择导出类型（PDF 文档 / PNG 长图 / 日历 .ics / 复制 Markdown 攻略） */
export const ExportModal: React.FC<ExportModalProps> = ({ open, plan, onClose }) => {
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [done, setDone] = useState<ExportKind | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setBusy(null);
      setDone(null);
      setError('');
    }
  }, [open]);

  if (!open || !plan) return null;

  const runExport = (kind: ExportKind) => {
    if (busy) return;
    setBusy(kind);
    setDone(null);
    setError('');
    const run = async () => {
      try {
        if (kind === 'md') {
          const ok = await copyTripMarkdown(plan);
          if (!ok) throw new Error('浏览器未允许写入剪贴板，请检查剪贴板权限');
        } else if (kind === 'png') exportTripPlanPng(plan);
        else if (kind === 'ics') exportTripPlanIcs(plan);
        else exportTripPlanPdf(plan);
        setDone(kind);
      } catch (e) {
        setError(`导出失败：${e instanceof Error ? e.message : '未知错误'}`);
      } finally {
        setBusy(null);
      }
    };
    if (kind === 'md') void run();
    else window.setTimeout(() => void run(), 60);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Download className="w-4 h-4 text-blue-600" />
            导出行程（{plan.city} · {plan.travel_days}天）
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed mb-4">
          选择要导出的类型：文件下载，或复制一份纯文本攻略。内容包含完整行程、天气、预算与路线示意。
        </p>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runExport('pdf')}
            className="group rounded-2xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 p-4 text-left transition disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <FileText className="w-6 h-6 text-rose-600" />
              {busy === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              ) : done === 'pdf' ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : null}
            </div>
            <div className="mt-2.5 text-sm font-bold text-slate-900">PDF 文档</div>
            <div className="mt-1 text-[11px] text-slate-500 leading-relaxed">
              A4 自动分页，适合打印与存档
              <br />
              {busy === 'pdf' ? '正在生成 PDF…' : done === 'pdf' ? '已开始下载 ✓' : '点击导出 .pdf'}
            </div>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => runExport('png')}
            className="group rounded-2xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 p-4 text-left transition disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <FileImage className="w-6 h-6 text-blue-600" />
              {busy === 'png' ? (
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              ) : done === 'png' ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : null}
            </div>
            <div className="mt-2.5 text-sm font-bold text-slate-900">PNG 长图</div>
            <div className="mt-1 text-[11px] text-slate-500 leading-relaxed">
              1080 宽一张长图，适合保存/发朋友圈
              <br />
              {busy === 'png' ? '正在生成长图…' : done === 'png' ? '已开始下载 ✓' : '点击导出 .png'}
            </div>
          </button>
        </div>

        <button
          type="button"
          disabled={busy !== null}
          onClick={() => runExport('ics')}
          className="mt-3 w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 px-4 py-2.5 text-left transition disabled:opacity-50"
        >
          <span className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <CalendarDays className="w-4 h-4 text-emerald-600" />
            导入手机日历（.ics）
          </span>
          <span className="text-[11px] text-slate-500 shrink-0">
            {busy === 'ics' ? '正在生成…' : done === 'ics' ? '已开始下载 ✓' : '每站时间 + 提前 20 分钟提醒'}
          </span>
        </button>

        <button
          type="button"
          disabled={busy !== null}
          onClick={() => runExport('md')}
          className="mt-3 w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 px-4 py-2.5 text-left transition disabled:opacity-50"
        >
          <span className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            {busy === 'md' ? (
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
            ) : done === 'md' ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : (
              <ClipboardCopy className="w-4 h-4 text-violet-600" />
            )}
            复制 Markdown 攻略
          </span>
          <span className="text-[11px] text-slate-500 shrink-0">
            {busy === 'md' ? '正在复制…' : done === 'md' ? '已复制到剪贴板 ✓' : '纯文本，直接粘贴到聊天/备忘录'}
          </span>
        </button>

        {error && (
          <div className="mt-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <p className="mt-4 text-[11px] text-slate-400 leading-relaxed">
          导出与复制的内容都和当前屏幕里的行程一致（含每日站点、天气、预算、路线示意图）。
        </p>
      </div>
    </div>
  );
};
