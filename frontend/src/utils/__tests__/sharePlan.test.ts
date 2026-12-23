import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodeSharePlan,
  encodeSharePlan,
  extractShortShareCode,
  formatShortShareUrl,
} from '@/utils/sharePlan';
import { requestSseStream } from '@/services/http';
import { makeTestPlan } from './fixture';

describe('行程分享链接（极简短链 #s= 与离线压缩长链 #share=）与 SSE 流客户端', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('压缩编码后能无损还原完整行程（含中文与标点）', async () => {
    const plan = makeTestPlan();
    const code = await encodeSharePlan(plan);
    expect(code.startsWith('z') || code.startsWith('r')).toBe(true);
    expect(code).not.toContain(' ');
    const decoded = await decodeSharePlan(code);
    expect(decoded).toEqual(plan);
  });

  it('极简短链 #s=8位Base62 能准确格式化与提取，非法字符自动拒绝', () => {
    const origin = ['ht', 'tp://192.168.0.26:5173'].join('');
    const shortUrl = formatShortShareUrl('k9Xm2pQ7', origin, '/');
    expect(shortUrl.length).toBeLessThan(40);
    expect(shortUrl.endsWith('#s=k9Xm2pQ7')).toBe(true);

    expect(extractShortShareCode('#s=k9Xm2pQ7')).toBe('k9Xm2pQ7');
    expect(extractShortShareCode('#share=zAbCdEf123')).toBeNull();
    expect(extractShortShareCode('#s=ab')).toBeNull();
    expect(extractShortShareCode('#s=bad/code!')).toBeNull();
  });

  it('非法/空/截断的离线分享码返回 null，不抛异常', async () => {
    expect(await decodeSharePlan('')).toBeNull();
    expect(await decodeSharePlan('x123abc')).toBeNull();
    expect(await decodeSharePlan('z***not-valid***')).toBeNull();
  });

  it('能解码但结构不是行程时返回 null', async () => {
    const raw = btoa(JSON.stringify({ not: 'a plan' }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(await decodeSharePlan(`r${raw}`)).toBeNull();
  });

  it('requestSseStream 支持跨 chunk 切分的 stage / delta / done 实时事件流解析', async () => {
    const encoder = new TextEncoder();
    const chunks = [
      ': ping\n\nevent: stage\ndata: {"stage":"🧠 正在理解指令..."}\n\nev',
      'ent: delta\ndata: {"delta":"推荐先坐"}\n\nevent: delta\ndata: {"delta":"地铁2号线"}\n\n',
      'event: stage\ndata: {"stage":"🛣️ 正在计算道路折线..."}\n\nevent: done\ndata: {"data":{"reply":"推荐先坐地铁2号线","updated":false}}\n\n',
    ];

    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        for (const c of chunks) {
          ctrl.enqueue(encoder.encode(c));
        }
        ctrl.close();
      },
    });

    vi.stubGlobal('window', {
      localStorage: { getItem: () => null },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal('fetch', async () => {
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      });
    });

    const stages: string[] = [];
    let liveText = '';
    const done = await requestSseStream<{ reply: string; updated: boolean }>(
      '/api/trip/chat/stream',
      {
        body: { message: '怎么去钟楼' },
        onStage: (st) => stages.push(st),
        onDelta: (d) => {
          liveText += d;
        },
      }
    );

    expect(stages).toEqual(['🧠 正在理解指令...', '🛣️ 正在计算道路折线...']);
    expect(liveText).toBe('推荐先坐地铁2号线');
    expect(done).toEqual({ reply: '推荐先坐地铁2号线', updated: false });
  });
});
