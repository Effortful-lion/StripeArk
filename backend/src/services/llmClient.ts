import { getConfig, isLlmReady } from '../config.ts';
import { appendBackendLog, BackendError } from '../utils/httpServer.ts';

export interface LlmToolSpec {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LlmToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export type LlmToolChoice =
  | 'auto'
  | 'none'
  | 'required'
  | { type: 'function'; function: { name: string } };

export type LlmChatMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content?: string | null;
      tool_calls?: LlmToolCall[];
    }
  | {
      role: 'tool';
      tool_call_id: string;
      content: string;
    };

export interface LlmCompletionResult {
  content: string;
  toolCalls: LlmToolCall[];
}

const RETRYABLE_HTTP_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

function cancelledError(): BackendError {
  return new BackendError('LLM_UPSTREAM_ERROR', '大模型请求已取消', 502);
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelledError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(cancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function computeBackoffMs(baseDelayMs: number, attempt: number): number {
  return Math.min(10_000, Math.max(0, baseDelayMs * 2 ** (attempt - 1)));
}

function parseRetryAfterMs(header: string | null): number {
  if (!header) return 0;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(10_000, seconds * 1000);
  const at = Date.parse(header);
  if (Number.isFinite(at)) return Math.min(10_000, Math.max(0, at - Date.now()));
  return 0;
}

/**
 * 兼容 DeepSeek / 通义千问 / OpenAI / 火山方舟等 OpenAI 兼容端点的轻量调用层。
 * 每次调用带独立超时；网络异常、超时、408/429/5xx 按指数退避有限重试；
 * 浏览器主动断开（params.signal）时立即停止且不再重试。
 * 每次调用的耗时与用量写入 backend.log，便于排查慢请求与估算成本。
 */
export async function callChatCompletion(params: {
  messages: LlmChatMessage[];
  tools?: LlmToolSpec[];
  toolChoice?: LlmToolChoice;
  temperature?: number;
  signal?: AbortSignal;
}): Promise<LlmCompletionResult> {
  const cfg = getConfig();
  if (!isLlmReady(cfg)) {
    throw new BackendError(
      'MISSING_CONFIG',
      '后端尚未配置 LLM_API_KEY，请在 backend/.env 中填入大模型 API Key（支持 DeepSeek / 通义千问 / OpenAI 等）',
      503
    );
  }

  const endpoint = `${cfg.llmBaseUrl}/chat/completions`;
  const body: Record<string, unknown> = {
    model: cfg.llmModel,
    messages: params.messages,
    temperature: params.temperature ?? 0.3,
  };

  if (params.tools && params.tools.length > 0) {
    body.tools = params.tools;
    body.tool_choice = params.toolChoice ?? 'auto';
  }

  const maxAttempts = 1 + cfg.llmMaxRetries;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (params.signal?.aborted) throw cancelledError();

    const startedAt = Date.now();
    const timeoutController = new AbortController();
    const timeoutTimer = setTimeout(() => timeoutController.abort(), cfg.llmTimeoutMs);
    const combinedSignal = params.signal
      ? AbortSignal.any([params.signal, timeoutController.signal])
      : timeoutController.signal;

    let res: Response;
    let rawText: string;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.llmApiKey}`,
        },
        body: JSON.stringify(body),
        signal: combinedSignal,
      });
      rawText = await res.text();
    } catch (err) {
      clearTimeout(timeoutTimer);
      const durationMs = Date.now() - startedAt;
      if (params.signal?.aborted) {
        appendBackendLog('WARN', 'llm_call_cancelled', {
          model: cfg.llmModel,
          attempt,
          durationMs,
        });
        throw cancelledError();
      }
      const timedOut = timeoutController.signal.aborted;
      const detail = err instanceof Error ? err.message : '网络异常';
      if (attempt < maxAttempts) {
        const delayMs = computeBackoffMs(cfg.llmRetryBaseDelayMs, attempt);
        appendBackendLog('WARN', 'llm_retry', {
          model: cfg.llmModel,
          attempt,
          maxAttempts,
          durationMs,
          delayMs,
          reason: timedOut ? 'timeout' : 'network',
          detail,
        });
        await sleepAbortable(delayMs, params.signal);
        continue;
      }
      appendBackendLog('ERROR', 'llm_call_failed', {
        model: cfg.llmModel,
        attempt,
        maxAttempts,
        durationMs,
        reason: timedOut ? 'timeout' : 'network',
        detail,
      });
      if (timedOut) {
        const timeoutLabel =
          cfg.llmTimeoutMs >= 1000
            ? `${Math.round(cfg.llmTimeoutMs / 1000)} 秒`
            : `${cfg.llmTimeoutMs} 毫秒`;
        throw new BackendError(
          'LLM_TIMEOUT',
          `大模型响应超时（${timeoutLabel}），已尝试 ${attempt} 次，请稍后重试`,
          504
        );
      }
      throw new BackendError(
        'LLM_UPSTREAM_ERROR',
        `连接大模型接口失败：${detail}（已尝试 ${attempt} 次）`,
        502
      );
    } finally {
      clearTimeout(timeoutTimer);
    }

    const durationMs = Date.now() - startedAt;

    if (!res.ok) {
      let errDetail = rawText.slice(0, 260);
      try {
        const parsed = JSON.parse(rawText) as { error?: { message?: string } };
        if (parsed.error?.message) errDetail = parsed.error.message;
      } catch {
        // keep raw slice
      }
      const retryable = RETRYABLE_HTTP_STATUS.has(res.status);
      if (retryable && attempt < maxAttempts) {
        const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'));
        const delayMs = Math.max(computeBackoffMs(cfg.llmRetryBaseDelayMs, attempt), retryAfterMs);
        appendBackendLog('WARN', 'llm_retry', {
          model: cfg.llmModel,
          attempt,
          maxAttempts,
          durationMs,
          delayMs,
          reason: 'http_error',
          httpStatus: res.status,
        });
        await sleepAbortable(delayMs, params.signal);
        continue;
      }
      appendBackendLog('ERROR', 'llm_call_failed', {
        model: cfg.llmModel,
        attempt,
        maxAttempts,
        durationMs,
        reason: 'http_error',
        httpStatus: res.status,
        detail: errDetail.slice(0, 160),
      });
      const retryNote = retryable && maxAttempts > 1 ? `，已尝试 ${attempt} 次` : '';
      throw new BackendError(
        'LLM_UPSTREAM_ERROR',
        `大模型接口返回错误 (HTTP ${res.status}${retryNote})：${errDetail}`,
        502
      );
    }

    let data: {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: LlmToolCall[];
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };
    try {
      data = JSON.parse(rawText) as typeof data;
    } catch {
      appendBackendLog('ERROR', 'llm_call_failed', {
        model: cfg.llmModel,
        attempt,
        durationMs,
        reason: 'invalid_json_response',
      });
      throw new BackendError('LLM_UPSTREAM_ERROR', '大模型响应不是合法 JSON', 502);
    }

    const msg = data.choices?.[0]?.message;
    if (!msg) {
      appendBackendLog('ERROR', 'llm_call_failed', {
        model: cfg.llmModel,
        attempt,
        durationMs,
        reason: 'empty_choices',
      });
      throw new BackendError('LLM_UPSTREAM_ERROR', '大模型未返回有效 choices 内容', 502);
    }

    appendBackendLog('INFO', 'llm_call', {
      model: cfg.llmModel,
      attempt,
      durationMs,
      promptTokens: data.usage?.prompt_tokens,
      completionTokens: data.usage?.completion_tokens,
      totalTokens: data.usage?.total_tokens,
      toolCallCount: Array.isArray(msg.tool_calls) ? msg.tool_calls.length : 0,
    });

    // 剥离推理模型可能夹带的 <think>...</think> 标签
    const cleanedContent = (msg.content ?? '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim();

    return {
      content: cleanedContent,
      toolCalls: Array.isArray(msg.tool_calls) ? msg.tool_calls : [],
    };
  }

  throw new BackendError('LLM_UPSTREAM_ERROR', '大模型调用失败，请稍后重试', 502);
}

/** 从模型输出文本中稳健提取 JSON 对象（剥离 ```json 代码块围栏与前后说明文字） */
export function extractJsonObject<T>(raw: string): T | null {
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) return null;

  const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(jsonSlice) as T;
  } catch {
    return null;
  }
}
