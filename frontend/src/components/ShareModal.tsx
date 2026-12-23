import React, { useEffect, useState } from 'react';
import { Check, Copy, HardDrive, Link2, Loader2, Sparkles, X } from 'lucide-react';
import type { TripPlan } from '@/types/protocol';
import { buildShareUrl, buildShortShareUrl } from '@/utils/sharePlan';

interface ShareModalProps {
  open: boolean;
  plan: TripPlan | null;
  onClose: () => void;
}

type ShareLinkMode = 'short' | 'offline';

/**
 * 分享行程弹窗（双模切换）：
 * 1. 默认「极简短链（#s=8位短码）」：全长 ~35 字符，彻底解决微信/飞书/短信超长链接折行截断问题，相同行程 SHA-256 自动复用短码；
 * 2. 备选「离线完整长链（#share=压缩包）」：纯本地 deflate 编码，无后端或断网环境下依然可用。
 */
export const ShareModal: React.FC<ShareModalProps> = ({ open, plan, onClose }) => {
  const [mode, setMode] = useState<ShareLinkMode>('short');
  const [shortUrl, setShortUrl] = useState('');
  const [offlineUrl, setOfflineUrl] = useState('');
  const [shortLoading, setShortLoading] = useState(false);
  const [shortFallbackNote, setShortFallbackNote] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !plan) return;
    setMode('short');
    setShortUrl('');
    setOfflineUrl('');
    setShortLoading(true);
    setShortFallbackNote('');
    setError('');
    setCopied(false);

    const controller = new AbortController();
    let cancelled = false;

    // 并行构建极简短链与离线兜底长链
    buildShareUrl(plan)
      .then((longLink) => {
        if (!cancelled) setOfflineUrl(longLink);
      })
      .catch(() => {
        // ignore offline build error unless both fail
      });

    buildShortShareUrl(plan, controller.signal)
      .then(({ url }) => {
        if (!cancelled) {
          setShortUrl(url);
          setShortLoading(false);
        }
      })
      .catch((e) => {
        if (cancelled) return;
        setShortLoading(false);
        setMode('offline');
        setShortFallbackNote(
          `短链服务暂不可用（${e instanceof Error ? e.message : '网络离线'}），已自动切换为离线完整长链`
        );
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, plan]);

  if (!open) return null;

  const activeUrl = mode === 'short' ? shortUrl : offlineUrl;
  const isGenerating = mode === 'short' ? shortLoading : !offlineUrl && !error;

  const handleSwitchMode = (nextMode: ShareLinkMode) => {
    if (nextMode === 'short' && !shortUrl && !shortLoading) return;
    setMode(nextMode);
    setCopied(false);
    setError('');
  };

  const handleCopy = async () => {
    if (!activeUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = activeUrl;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('copy_failed');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('复制失败，请手动全选下方链接复制');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-5 sm:p-6 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Link2 className="w-4 h-4 text-blue-600" />
            分享行程（免登录只读预览）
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

        {/* 双模式切换胶囊 */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200/80 mb-3">
          <button
            type="button"
            disabled={!shortUrl && !shortLoading}
            onClick={() => handleSwitchMode('short')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition ${
              mode === 'short'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 disabled:opacity-40'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>极简短链（防截断）</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('offline')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition ${
              mode === 'offline'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>离线完整长链</span>
          </button>
        </div>

        <p className="text-xs text-slate-500 leading-relaxed mb-3">
          {mode === 'short'
            ? '生成 8 位只读短码链接，发到微信、飞书或短信里清爽不刷屏、不会被截断；朋友点开免登录即可浏览完整地图与每日路线。'
            : '将整份行程数据压缩编码进 URL 本地参数中，不依赖后端存储，即使离线静态环境也能解码还原。'}
        </p>

        {shortFallbackNote && (
          <div className="mb-2.5 rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5 text-[11px] text-amber-800">
            {shortFallbackNote}
          </div>
        )}

        {error && (
          <div className="mb-2.5 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="relative">
          <textarea
            readOnly
            value={activeUrl}
            onFocus={(e) => e.currentTarget.select()}
            placeholder={isGenerating ? '正在生成分享链接…' : '暂无可用链接'}
            aria-label="分享链接"
            rows={mode === 'short' ? 2 : 3}
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-mono text-slate-700 break-all resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {isGenerating && (
            <div className="absolute inset-0 rounded-xl bg-slate-50/85 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              <span>正在生成短链…</span>
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            {activeUrl
              ? `${mode === 'short' ? '极简短链' : '离线长链'} · 共 ${activeUrl.length} 字符`
              : '正在准备链接…'}
          </span>
          <button
            type="button"
            disabled={!activeUrl || isGenerating}
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40 transition shadow-sm"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? '已复制链接' : '复制分享链接'}
          </button>
        </div>
      </div>
    </div>
  );
};
