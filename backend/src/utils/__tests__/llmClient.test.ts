import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { BackendError } from '../httpServer.ts';
import { callChatCompletion, extractJsonObject } from '../../services/llmClient.ts';

const ENV_KEYS = [
  'LLM_API_KEY',
  'LLM_BASE_URL',
  'LLM_MODEL',
  'LLM_TIMEOUT_MS',
  'LLM_MAX_RETRIES',
  'LLM_RETRY_BASE_DELAY_MS',
] as const;

const savedEnv = new Map<string, string | undefined>();
let server: http.Server | null = null;

function setEnv(key: string, value: string): void {
  if (!savedEnv.has(key)) savedEnv.set(key, process.env[key]);
  process.env[key] = value;
}

function okBody(content: string): string {
  return JSON.stringify({
    choices: [{ message: { content, tool_calls: [] } }],
    usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
  });
}

async function startStub(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  env: Partial<Record<(typeof ENV_KEYS)[number], string>> = {}
): Promise<void> {
  server = http.createServer(handler);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  setEnv('LLM_API_KEY', 'unit-test-key');
  setEnv('LLM_BASE_URL', `http://127.0.0.1:${addr.port}`);
  setEnv('LLM_MODEL', 'unit-test-model');
  setEnv('LLM_TIMEOUT_MS', env.LLM_TIMEOUT_MS ?? '1000');
  setEnv('LLM_MAX_RETRIES', env.LLM_MAX_RETRIES ?? '0');
  setEnv('LLM_RETRY_BASE_DELAY_MS', env.LLM_RETRY_BASE_DELAY_MS ?? '5');
}

afterEach(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
  }
  for (const [k, v] of savedEnv) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  savedEnv.clear();
});

describe('callChatCompletion 上游调用', () => {
  it('成功调用：剥离 think 标签并透传模型与消息', async () => {
    let received: { model?: string; messages?: Array<{ content?: string }> } = {};
    await startStub((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        received = JSON.parse(raw);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(okBody('<think>推理过程</think>你好，我是旅行助手'));
      });
    });

    const out = await callChatCompletion({ messages: [{ role: 'user', content: '你好' }] });
    expect(out.content).toBe('你好，我是旅行助手');
    expect(received.model).toBe('unit-test-model');
    expect(received.messages?.[0]?.content).toBe('你好');
  });

  it('HTTP 503 可重试：前两次失败、第三次成功，共请求 3 次', async () => {
    let calls = 0;
    await startStub(
      (_req, res) => {
        calls += 1;
        res.writeHead(calls < 3 ? 503 : 200, { 'Content-Type': 'application/json' });
        res.end(calls < 3 ? JSON.stringify({ error: { message: 'busy' } }) : okBody('重试成功'));
      },
      { LLM_MAX_RETRIES: '2', LLM_RETRY_BASE_DELAY_MS: '5' }
    );

    const out = await callChatCompletion({ messages: [{ role: 'user', content: 'hi' }] });
    expect(out.content).toBe('重试成功');
    expect(calls).toBe(3);
  });

  it('HTTP 400（不可重试）只请求 1 次并转成 LLM_UPSTREAM_ERROR', async () => {
    let calls = 0;
    await startStub(
      (_req, res) => {
        calls += 1;
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'invalid request' } }));
      },
      { LLM_MAX_RETRIES: '2' }
    );

    try {
      await callChatCompletion({ messages: [{ role: 'user', content: 'hi' }] });
      throw new Error('预期失败');
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      const e = err as BackendError;
      expect(e.code).toBe('LLM_UPSTREAM_ERROR');
      expect(e.httpStatus).toBe(502);
      expect(e.message).toContain('HTTP 400');
    }
    expect(calls).toBe(1);
  });

  it('上游无响应触发超时后返回 LLM_TIMEOUT(504)（剩余预算不足时不盲目重试）', async () => {
    let calls = 0;
    await startStub(
      (_req, res) => {
        calls += 1;
        const timer = setTimeout(() => {
          if (res.destroyed || res.writableEnded) return;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(okBody('太迟了'));
        }, 6000);
        res.on('close', () => clearTimeout(timer));
      },
      // llmClient 对单次请求预算有 5000ms 下限（Math.max(5_000, ...)），
      // 100ms 配置会被抬到 5000ms；总耗时已超过整体预算 45%，不应再重试。
      { LLM_TIMEOUT_MS: '100', LLM_MAX_RETRIES: '1', LLM_RETRY_BASE_DELAY_MS: '5' }
    );

    try {
      await callChatCompletion({ messages: [{ role: 'user', content: 'hi' }] });
      throw new Error('预期超时');
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      const e = err as BackendError;
      expect(e.code).toBe('LLM_TIMEOUT');
      expect(e.httpStatus).toBe(504);
      expect(e.message).toContain('已尝试 1 次');
    }
    expect(calls).toBe(1);
  }, 15000);

  it('调用方主动取消后立即停止，不再重试', async () => {
    let calls = 0;
    await startStub(
      (_req, res) => {
        calls += 1;
        const timer = setTimeout(() => {
          if (res.destroyed || res.writableEnded) return;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(okBody('不该返回'));
        }, 500);
        res.on('close', () => clearTimeout(timer));
      },
      { LLM_TIMEOUT_MS: '900', LLM_MAX_RETRIES: '3', LLM_RETRY_BASE_DELAY_MS: '5' }
    );

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    try {
      await callChatCompletion({
        messages: [{ role: 'user', content: 'hi' }],
        signal: controller.signal,
      });
      throw new Error('预期被取消');
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      expect((err as BackendError).message).toContain('已取消');
    }
    expect(calls).toBe(1);
  });
});

describe('extractJsonObject 模型输出解析', () => {
  it('解析纯 JSON、```json 围栏与前后带说明文字的输出', () => {
    expect(extractJsonObject<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
    expect(extractJsonObject<{ a: number }>('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(extractJsonObject<{ a: number }>('结果如下：{"a":3} 以上。')).toEqual({ a: 3 });
  });

  it('空串、无对象、坏 JSON 返回 null', () => {
    expect(extractJsonObject('')).toBeNull();
    expect(extractJsonObject('没有大括号')).toBeNull();
    expect(extractJsonObject('{broken json')).toBeNull();
  });
});
