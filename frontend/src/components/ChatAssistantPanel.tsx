import React, { useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
  MapPin,
  Send,
  StopCircle,
  Undo2,
  X,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useChatStore } from '@/stores/chatStore';
import { useTripStore } from '@/stores/tripStore';
import { UsagePolicyModal } from './UsagePolicyModal';

export const ChatAssistantPanel: React.FC = () => {
  const messages = useChatStore((s) => s.messages);
  const isSending = useChatStore((s) => s.isSending);
  const chatError = useChatStore((s) => s.chatError);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const cancelSending = useChatStore((s) => s.cancelSending);

  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const tripPlan = useTripStore((s) => s.tripPlan);
  const activeDayIndex = useTripStore((s) => s.activeDayIndex);
  const selectedStopId = useTripStore((s) => s.selectedStopId);
  const undoCount = useTripStore((s) => s.undoStack.length);
  const setSelectedStopId = useTripStore((s) => s.setSelectedStopId);
  const undoLastChange = useTripStore((s) => s.undoLastChange);

  const [input, setInput] = useState('');
  const [expanded, setExpanded] = useState(true);
  const [usageOpen, setUsageOpen] = useState(false);
  const chatLimit = useTripStore(
    (s) => s.healthStatus?.usage_policy?.llm_daily_chat_limit ?? 100
  );
  const listEndRef = useRef<HTMLDivElement | null>(null);

  if (!tripPlan) return null;

  const selectedStop = tripPlan.days
    .flatMap((d) => d.stops)
    .find((s) => s.id === selectedStopId);

  const targetDayText =
    typeof activeDayIndex === 'number' ? `Day ${activeDayIndex}` : 'Day 1';

  const quickPrompts = selectedStop
    ? [
        `把「${selectedStop.name}」换成顺路的室内博物馆`,
        `在「${selectedStop.name}」附近顺路加一家地道小吃`,
        `把「${selectedStop.name}」从行程中删掉`,
      ]
    : [
        `给 ${targetDayText} 顺路加一家本地老字号美食`,
        `把 ${targetDayText} 下午换成轻松的室内景点`,
        `把 ${targetDayText} 出行方式改成全程打车`,
      ];

  const handleSend = async (text?: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    const msg = (text ?? input).trim();
    if (!msg || isSending) return;
    if (!text) setInput('');
    setExpanded(true);
    await sendMessage(msg);
    window.setTimeout(() => {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 80);
  };

  return (
    <div className="bg-white border-t border-slate-200 shrink-0 no-print">
      {/* 折叠标题栏与当前空间锚点提示 */}
      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200/70 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2 text-xs font-bold text-slate-800 hover:text-blue-600"
        >
          <Bot className="w-4 h-4 text-blue-600" />
          <span>AI 路线微调助手</span>
          {!user && (
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800 font-semibold">
              登录解锁
            </span>
          )}
          {user && typeof activeDayIndex === 'number' && (
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-blue-100 text-blue-700 font-semibold">
              聚焦 Day {activeDayIndex}
            </span>
          )}
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>

        {selectedStop && (
          <div className="flex items-center gap-1 bg-blue-50 border border-blue-200 text-blue-700 px-2 py-0.5 rounded-full text-[11px] max-w-[200px]">
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="truncate">{selectedStop.name}</span>
            <button
              type="button"
              onClick={() => setSelectedStopId(null)}
              className="hover:text-blue-900 shrink-0"
              title="取消选中站点锚点"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {!user ? (
        expanded && (
          <div className="p-4 flex items-center justify-between gap-3 bg-amber-50/60">
            <div className="flex items-start gap-2.5 min-w-0">
              <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-700 leading-relaxed">
                <strong className="text-slate-900">登录解锁 AI 对话改行程与永久保存</strong>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  未登录游客默认仅支持免费生成 1 次路线；登录后自动保存当前试用行程并开启多轮智能微调。
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0 shadow-sm transition"
            >
              登录 / 注册
            </button>
          </div>
        )
      ) : (
        <>
          {/* 展开消息流与快捷指令 */}
          {expanded && (
            <div className="px-4 pt-2.5 pb-1">
              <div className="max-h-40 overflow-y-auto space-y-2 pr-1">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${
                      m.role === 'user' ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      <div>{m.content}</div>
                      {m.updatedPlan && undoCount > 0 && (
                        <button
                          type="button"
                          onClick={undoLastChange}
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                        >
                          <Undo2 className="w-3 h-3" />
                          撤销此次修改
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {chatError && (
                  <div className="text-[11px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                    {chatError}
                  </div>
                )}
                <div ref={listEndRef} />
              </div>

              {/* 快捷微调胶囊 */}
              <div className="flex gap-1.5 overflow-x-auto py-2">
                {quickPrompts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={isSending}
                    onClick={() => void handleSend(p)}
                    className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-600 text-[11px] whitespace-nowrap transition disabled:opacity-40"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 底部输入框 */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="px-4 py-2.5 flex items-center gap-2"
          >
            <input
              type="text"
              disabled={isSending}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                selectedStop
                  ? `针对「${selectedStop.name}」提修改要求...`
                  : '输入修改指令，如“把第2天下午换成室内喝茶”...'
              }
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100"
            />
            {isSending ? (
              <button
                type="button"
                onClick={cancelSending}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs font-semibold shrink-0"
              >
                <StopCircle className="w-3.5 h-3.5" />
                停止
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-semibold shrink-0 transition"
              >
                {isSending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                发送
              </button>
            )}
          </form>
          <div className="px-4 pb-2.5 -mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-relaxed text-slate-400">
            <span>
              AI 调行程额度：当前账号每 24 小时 {chatLimit} 次（并发满载被拒不计）；模型超时会自动重试。
            </span>
            <button
              type="button"
              onClick={() => setUsageOpen(true)}
              className="font-medium text-blue-600 hover:underline shrink-0"
            >
              查看使用须知
            </button>
          </div>
          <UsagePolicyModal open={usageOpen} onClose={() => setUsageOpen(false)} />
        </>
      )}
    </div>
  );
};
