import React from 'react';
import { Clock, Gauge, Info, ShieldCheck, Timer, Users, X } from 'lucide-react';
import { useTripStore } from '@/stores/tripStore';
import type { UsagePolicy } from '@/types/protocol';

/** 后端未返回 usage_policy（如旧版后端/健康检查失败）时的兜底展示值，与后端默认值一致 */
const DEFAULT_POLICY: UsagePolicy = {
  llm_timeout_ms: 360_000,
  llm_max_retries: 1,
  llm_daily_plan_limit: 20,
  llm_daily_chat_limit: 100,
  llm_max_concurrency: 4,
  auth_rate_limit_per_min: 20,
  map_rate_limit_per_min: 180,
};

function formatTimeout(ms: number): string {
  if (ms >= 1000) return `${Math.round(ms / 1000)} 秒`;
  return `${ms} 毫秒`;
}

function RetryText({ count }: { count: number }) {
  if (count <= 0) return <>失败后不自动重试</>;
  return (
    <>
      失败后最多自动重试 {count} 次（加上首次共 {count + 1} 次尝试）
    </>
  );
}

interface UsagePolicyModalProps {
  open: boolean;
  onClose: () => void;
}

/** 「使用须知」弹窗：明文展示 AI 额度、计次口径、身份判定、超时重试与限流规则 */
export const UsagePolicyModal: React.FC<UsagePolicyModalProps> = ({ open, onClose }) => {
  const livePolicy = useTripStore((s) => s.healthStatus?.usage_policy);
  if (!open) return null;
  const p: UsagePolicy = { ...DEFAULT_POLICY, ...(livePolicy ?? {}) };
  const usingLive = Boolean(livePolicy);

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="使用额度、超时与限流说明"
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[88dvh] sm:max-h-[88vh] overflow-y-auto pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Info className="w-4 h-4 text-blue-600" />
            使用须知：AI 额度、超时与限流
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

        <div className="p-5 space-y-4 text-xs leading-relaxed text-slate-600">
          <div
            className={`rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
              usingLive
                ? 'bg-blue-50 border-blue-200 text-blue-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {usingLive
              ? '以下数字来自当前后端 /api/health 的实际配置；管理员调整环境变量后会同步变化。'
              : '暂未读到后端实时配置，以下展示默认值；以实际请求返回的提示文案为准。'}
          </div>

          {/* AI 次数额度 */}
          <section>
            <h3 className="font-bold text-slate-900 mb-1.5 flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-blue-600" />
              AI 次数额度（每身份滚动 24 小时）
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
                <div className="text-[11px] text-slate-500">AI 生成行程</div>
                <div className="mt-0.5 text-sm font-bold text-slate-900">
                  {p.llm_daily_plan_limit} 次 / 24 小时
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
                <div className="text-[11px] text-slate-500">AI 对话调行程</div>
                <div className="mt-0.5 text-sm font-bold text-slate-900">
                  {p.llm_daily_chat_limit} 次 / 24 小时
                </div>
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              在行程界面里和 AI 对话（问问题或让它改行程）计入「对话调行程」额度；新建规划表单计入「生成行程」额度。
            </p>
          </section>

          {/* 计次口径 */}
          <section>
            <h3 className="font-bold text-slate-900 mb-1">怎么计次</h3>
            <ul className="space-y-1 list-disc pl-4 marker:text-slate-300">
              <li>
                <b>按尝试计次</b>：每次真正向后端发起 AI 请求记 1 次。即使模型超时、上游报错、生成了无效结果，也已经消耗 1 次额度。
              </li>
              <li>
                <b>不扣次数</b>：表单参数校验失败（提示「参数校验失败」）、因当前 AI 并发已满被直接拒绝（提示「当前使用 AI 规划的用户较多」）不会扣次数。
              </li>
              <li>同一轮生成内部模型自动重试、调用高德查路线或天气，都不会重复扣用户的次数。</li>
            </ul>
          </section>

          {/* 身份与恢复 */}
          <section>
            <h3 className="font-bold text-slate-900 mb-1.5 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-blue-600" />
              怎么认身份、何时恢复
            </h3>
            <ul className="space-y-1 list-disc pl-4 marker:text-slate-300">
              <li>
                <b>已登录</b>：按账号计额度，换设备登录仍是同一份额度，退出登录不会重置。
              </li>
              <li>
                <b>未登录</b>：按当前网络出口地址（IP）计额度。同一 Wi-Fi / 公司网络下的多人会共享一份匿名额度，容易互相占满；想避免互相影响可以登录后使用。
              </li>
              <li>
                <b>恢复时间</b>：滚动 24 小时窗口，从这段时间内首次使用该类 AI 请求开始计时，满 24 小时后自动恢复；不是每天零点重置。
              </li>
              <li>
                额度用尽时返回 HTTP 429（错误码 <code className="text-[11px]">RATE_LIMITED</code>），提示会写明「已达当前上限（每 24 小时 N 次）」和预计可重试等待时间，响应头 <code className="text-[11px]">Retry-After</code> 给出秒数。
              </li>
            </ul>
          </section>

          {/* 并发与超时 */}
          <section>
            <h3 className="font-bold text-slate-900 mb-1.5 flex items-center gap-1.5">
              <Timer className="w-3.5 h-3.5 text-blue-600" />
              并发排队与模型超时
            </h3>
            <ul className="space-y-1 list-disc pl-4 marker:text-slate-300">
              <li>
                全站同时最多处理 <b>{p.llm_max_concurrency} 个</b> AI 请求。瞬时人数较多时，新请求会立即提示「当前使用 AI 规划的用户较多，请稍等几秒再试」，等前一个请求结束后重试即可，<b>这类拒绝不扣次数</b>。
              </li>
              <li>
                单次大模型调用超时 <b>{formatTimeout(p.llm_timeout_ms)}</b>，<RetryText count={p.llm_max_retries} />。上游返回 429/5xx 或网络抖动时也会按退避自动重试；因此上游不稳定时，一次生成的总耗时可能比平时更长，但不会重复扣用户次数。
              </li>
              <li>持续返回超时会提示「大模型响应超时…已尝试 N 次」（HTTP 504，错误码 <code className="text-[11px]">LLM_TIMEOUT</code>），可稍后再试。</li>
            </ul>
          </section>

          {/* 防刷限流 */}
          <section>
            <h3 className="font-bold text-slate-900 mb-1.5 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              登录注册与地图接口保护
            </h3>
            <ul className="space-y-1 list-disc pl-4 marker:text-slate-300">
              <li>登录 / 注册：每个网络地址每分钟最多 <b>{p.auth_rate_limit_per_min} 次</b>（含输错密码的尝试）；超出会提示「登录请求过于频繁」，等 1 分钟左右自动恢复。多人共用同一出口 IP 时会共享这个次数。</li>
              <li>地图接口（路线计算、搜索地点、地点详情、天气）：每身份每分钟最多 <b>{p.map_rate_limit_per_min} 次</b>。</li>
              <li>这些频率限制用于防刷和保护上游高德、大模型费用，和上面的 AI 次数额度相互独立。</li>
            </ul>
          </section>

          {/* 排查 */}
          <section className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5">
            <h3 className="font-bold text-slate-900 mb-1 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              遇到限流或失败怎么排查
            </h3>
            <ul className="space-y-1 list-disc pl-4 marker:text-slate-300 text-[11px]">
              <li>先看提示属于哪类：<b>并发满载</b>（等几秒重试，不扣次数）、<b>额度用尽</b>（等提示的恢复时间，或登录换独立账号额度）、<b>登录频繁</b>（等约 1 分钟）、<b>模型超时</b>（稍后重试）。</li>
              <li>反馈问题时请提供响应头里的 <code>X-Request-Id</code>；后端日志在 <code>backend/data/backend.log</code>，可查事件 <code>llm_call</code> / <code>llm_retry</code> / <code>llm_call_failed</code> / <code>api_request_error</code>。</li>
              <li>调整额度由管理员改后端环境变量并重启后端生效，详见项目文档 <code>docs/限流与成本保护说明.md</code>。</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
