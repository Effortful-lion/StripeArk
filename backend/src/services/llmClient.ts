import { getConfig, isLlmReady } from '../config.ts';
import { BackendError } from '../utils/httpServer.ts';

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

/**
 * 边界 #10：兼容 DeepSeek / 通义千问 / OpenAI / Gemini 等所有 OpenAI 兼容端点的轻量调用层
 */
export async function callChatCompletion(params: {
  messages: LlmChatMessage[];
  tools?: LlmToolSpec[];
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
    body.tool_choice = 'auto';
  }

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.llmApiKey}`,
      },
      body: JSON.stringify(body),
      signal: params.signal,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '网络异常';
    throw new BackendError('LLM_UPSTREAM_ERROR', `连接大模型接口失败：${msg}`, 502);
  }

  const rawText = await res.text();
  if (!res.ok) {
    let errDetail = rawText.slice(0, 260);
    try {
      const parsed = JSON.parse(rawText) as { error?: { message?: string } };
      if (parsed.error?.message) errDetail = parsed.error.message;
    } catch {
      // keep raw slice
    }
    throw new BackendError(
      'LLM_UPSTREAM_ERROR',
      `大模型接口返回错误 (HTTP ${res.status})：${errDetail}`,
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
  };
  try {
    data = JSON.parse(rawText) as typeof data;
  } catch {
    throw new BackendError('LLM_UPSTREAM_ERROR', '大模型响应不是合法 JSON', 502);
  }

  const msg = data.choices?.[0]?.message;
  if (!msg) {
    throw new BackendError('LLM_UPSTREAM_ERROR', '大模型未返回有效 choices 内容', 502);
  }

  // 剥离推理模型可能夹带的 <think>...</think> 标签
  const cleanedContent = (msg.content ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  return {
    content: cleanedContent,
    toolCalls: Array.isArray(msg.tool_calls) ? msg.tool_calls : [],
  };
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
