import React, { useEffect, useState } from 'react';
import { Check, Copy, Link2, X } from 'lucide-react';
import type { TripPlan } from '@/types/protocol';
import { buildShareUrl } from '@/utils/sharePlan';

interface ShareModalProps {
  open: boolean;
  plan: TripPlan | null;
  onClose: () => void;
}

/** 分享行程：把行程压缩编码进链接（只读、无需登录、不上传服务器） */
export const ShareModal: React.FC<ShareModalProps> = ({ open, plan, onClose }) => {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !plan) return;
    setUrl('');
    setError('');
    setCopied(false);
    let cancelled = false;
    buildShareUrl(plan)
      .then((u) => {
        if (!cancelled) setUrl(u);
      })
      .catch((e) => {
        if (!cancelled) setError(`生成分享链接失败：${e instanceof Error ? e.message : '未知错误'}`);
      });
    return () => {
      cancelled = true;
    };
  }, [open, plan]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('复制失败，请手动全选上方链接复制');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Link2 className="w-4 h-4 text-blue-600" />
            分享行程（只读链接）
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

        <p className="text-xs text-slate-500 leading-relaxed mb-3">
          把这条链接发给朋友，对方打开就能看到完整行程与地图（只读，不能修改）。行程数据压缩编码在链接里，不上传服务器。
        </p>

        {error ? (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        ) : (
          <>
            <textarea
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="正在生成分享链接…"
              aria-label="分享链接"
              rows={3}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-[11px] font-mono text-slate-700 break-all resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">
                {url ? `链接长度 ${url.length} 字符` : '正在压缩编码…'}
              </span>
              <button
                type="button"
                disabled={!url}
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? '已复制' : '复制链接'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
