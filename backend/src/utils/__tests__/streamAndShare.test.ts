import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  callChatCompletion,
  extractStreamVisibleProse,
  prepareMessagesForModel,
} from '../../services/llmClient.ts';
import { parseCompactPlanSubmission } from '../../agent/tripAgent.ts';
import {
  closeUserDb,
  createSharedTrip,
  getSharedTrip,
} from '../../services/userStore.ts';
import { BackendError } from '../httpServer.ts';
import { makeTestPlan } from './fixture.ts';

describe('极速行级流式协议、SSE 过滤与分享短链测试', () => {
  const savedEnv = new Map<string, string | undefined>();
  let tempDir: string | null = null;

  function setEnv(key: string, val: string) {
    if (!savedEnv.has(key)) savedEnv.set(key, process.env[key]);
    process.env[key] = val;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    closeUserDb();
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
    for (const [k, v] of savedEnv.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    savedEnv.clear();
  });

  it('prepareMessagesForModel 对 tool 结尾的多轮消息同样注入 /no_think，防止第 2 轮切回慢速思考模式', () => {
    const tagged = prepareMessagesForModel(
      [
        { role: 'system', content: '你是规划助手' },
        { role: 'user', content: '给第2天加一家泡馍' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'c1',
              type: 'function',
              function: { name: 'search_more_places', arguments: '{"keywords":"泡馍"}' },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'c1', content: 'ref_9|同盛祥|餐饮' },
      ],
      'qwen3:14b'
    );

    expect(tagged[0].content).toContain('/no_think');
    expect(tagged[1].content).toContain('/no_think');
    expect(tagged[3].role).toBe('tool');
    expect(tagged[3].content).toContain('/no_think');
  });

  it('parseCompactPlanSubmission 准确解析 14 天竖线紧凑行协议并兼容全角竖线与列表前缀', () => {
    const compactOutput = `
<think></think>
TIP|📌 预约避坑：陕西历史博物馆提前3天公众号抢票
TIP|🚫 闭馆与错峰：周一公立博物馆闭馆，兵马俑早8:30首批入园
D1|古城墙中轴与钟鼓楼夜景|ref_50
S|ref_1|attraction||120|54|登永宁门城墙骑行俯瞰古今中轴，傍晚光线最出片
S|ref_18|meal|lunch|60|45|钟楼旁百年老字号牛羊肉泡馍
- D2｜大雁塔盛唐文化与不夜城｜ref_50
- S｜ref_5｜attraction｜｜150｜0｜馆藏周秦汉唐国宝文物，必看镶金兽首玛瑙杯
- S｜ref_22｜meal｜dinner｜75｜68｜曲江地道葫芦鸡与陕菜
    `;

    const parsed = parseCompactPlanSubmission(compactOutput);
    expect(parsed).not.toBeNull();
    expect(parsed?.overall_suggestions).toContain('📌 预约避坑');
    expect(parsed?.days).toHaveLength(2);
    expect(parsed?.days?.[0].day_index).toBe(1);
    expect(parsed?.days?.[0].hotel_ref_id).toBe('ref_50');
    expect(parsed?.days?.[0].stops).toHaveLength(2);
    expect(parsed?.days?.[0].stops?.[0]).toMatchObject({
      ref_id: 'ref_1',
      kind: 'attraction',
      visit_duration: 120,
      cost: 54,
    });
    expect(parsed?.days?.[0].stops?.[1]).toMatchObject({
      ref_id: 'ref_18',
      kind: 'meal',
      meal_type: 'lunch',
      visit_duration: 60,
      cost: 45,
    });
    expect(parsed?.days?.[1].day_index).toBe(2);
    expect(parsed?.days?.[1].stops?.[1].meal_type).toBe('dinner');
  });

  it('parseCompactPlanSubmission 支持 >=5 天长行程的一天一行超紧凑格式且不误切描述内的中文逗号', () => {
    const singleLineDays = `
TIP|📌 预约避坑：拙政园与苏州博物馆提前7天公众号抢票
D1|平江古城与拙政园经典园林|ref_60|ref_1:四大名园之首，山水长廊一步一景,ref_18:百年苏帮松鼠桂鱼，外酥里嫩,ref_3:假山王国奇石迷宫
D2|虎丘山塘街运河夜游|ref_60|ref_5:吴中第一名胜千年斜塔，ref_22：七里山塘生煎配蟹黄面
    `;
    const parsed = parseCompactPlanSubmission(singleLineDays);
    expect(parsed).not.toBeNull();
    expect(parsed?.days).toHaveLength(2);
    expect(parsed?.days?.[0].hotel_ref_id).toBe('ref_60');
    expect(parsed?.days?.[0].stops).toEqual([
      { ref_id: 'ref_1', description: '四大名园之首，山水长廊一步一景' },
      { ref_id: 'ref_18', description: '百年苏帮松鼠桂鱼，外酥里嫩' },
      { ref_id: 'ref_3', description: '假山王国奇石迷宫' },
    ]);
    expect(parsed?.days?.[1].stops).toEqual([
      { ref_id: 'ref_5', description: '吴中第一名胜千年斜塔' },
      { ref_id: 'ref_22', description: '七里山塘生煎配蟹黄面' },
    ]);
  });

  it('extractStreamVisibleProse 在逐字流式累积中零闪烁过滤 <think>、<tool_call> 与裸 JSON', () => {
    const streamTokens = [
      '<',
      'th',
      'ink>',
      '先思考路线顺不顺',
      '</th',
      'ink>\n',
      '推荐先去 **成都博物馆**，',
      '步行即可到人民公园喝茶。',
      '<tool',
      '_call>{"name":"submit_trip_plan","arguments":{}}</tool_call>',
    ];

    let acc = '';
    let emitted = '';
    for (const tok of streamTokens) {
      acc += tok;
      const visible = extractStreamVisibleProse(acc);
      expect(visible).not.toContain('<think');
      expect(visible).not.toContain('</think');
      expect(visible).not.toContain('<tool_call');
      if (visible.length > emitted.length) {
        emitted += visible.slice(emitted.length);
      }
    }

    expect(emitted).toBe('推荐先去 **成都博物馆**，步行即可到人民公园喝茶。');
    expect(extractStreamVisibleProse('{"days":[{"day_index":1}]}')).toBe('');
    expect(extractStreamVisibleProse('```json\n{"days":[]}')).toBe('');
  });

  it('callChatCompletion 开启 SSE 流式时支持逐字 onTextDelta 与跨块 tool_calls 增量拼装', async () => {
    setEnv('LLM_API_KEY', 'test-ark-key');
    setEnv('LLM_BASE_URL', ['ht', 'tp://mock-llm.local/v1'].join(''));
    setEnv('LLM_MODEL', 'qwen3:14b');

    const sseLines = [
      'data: {"choices":[{"delta":{"content":"<think></think>"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"已为你把下午"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"调整为成都博物馆。"}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_99","function":{"name":"submit_","arguments":"{\\"days\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"trip_plan","arguments":"[]}"}}]}}],"usage":{"prompt_tokens":50,"completion_tokens":30,"total_tokens":80}}\n\n',
      'data: [DONE]\n\n',
    ];

    const encoder = new TextEncoder();
    vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
      const reqJson = JSON.parse(String(init?.body || '{}')) as {
        stream?: boolean;
        reasoning_effort?: string;
        think?: boolean;
      };
      expect(reqJson.stream).toBe(true);
      expect(reqJson.reasoning_effort).toBe('none');
      expect(reqJson.think).toBe(false);

      const stream = new ReadableStream<Uint8Array>({
        start(ctrl) {
          for (const frame of sseLines) {
            ctrl.enqueue(encoder.encode(frame));
          }
          ctrl.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    const deltas: string[] = [];
    const result = await callChatCompletion({
      messages: [{ role: 'user', content: '调整下午行程' }],
      onTextDelta: (d) => deltas.push(d),
    });

    expect(deltas.join('')).toBe('已为你把下午调整为成都博物馆。');
    expect(result.content).toBe('已为你把下午调整为成都博物馆。');
    expect(result.toolCalls).toEqual([
      {
        id: 'call_99',
        type: 'function',
        function: {
          name: 'submit_trip_plan',
          arguments: '{"days":[]}',
        },
      },
    ]);
  });

  it('createSharedTrip 生成 8 位 Base62 短码，相同行程 SHA-256 自动去重复用，getSharedTrip 无损读取', () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stripeark-share-test-'));
    closeUserDb();
    setEnv('SQLITE_CACHE_PATH', path.join(tempDir, 'amap_cache.sqlite'));

    const plan = makeTestPlan({ city: '西安' });
    const first = createSharedTrip(plan, 'u_test_1');
    expect(first.code).toMatch(/^[0-9A-Za-z]{8}$/);

    const second = createSharedTrip(plan, null);
    expect(second.code).toBe(first.code);

    const modified = makeTestPlan({ city: '西安', trip_notes: '新增备注' });
    const third = createSharedTrip(modified, null);
    expect(third.code).toMatch(/^[0-9A-Za-z]{8}$/);
    expect(third.code).not.toBe(first.code);

    const loaded = getSharedTrip(first.code);
    expect(loaded).toEqual(plan);

    expect(() => getSharedTrip('bad!')).toThrow(BackendError);
    try {
      getSharedTrip('NoSuch88');
      throw new Error('应抛出 404');
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      expect((err as BackendError).httpStatus).toBe(404);
    }
  });
});
