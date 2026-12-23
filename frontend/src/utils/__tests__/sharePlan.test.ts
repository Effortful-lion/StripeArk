import { describe, expect, it } from 'vitest';
import { decodeSharePlan, encodeSharePlan } from '@/utils/sharePlan';
import { makeTestPlan } from './fixture';

describe('行程分享链接编解码', () => {
  it('压缩编码后能无损还原完整行程（含中文与标点）', async () => {
    const plan = makeTestPlan();
    const code = await encodeSharePlan(plan);
    expect(code.startsWith('z') || code.startsWith('r')).toBe(true);
    expect(code).not.toContain(' ');
    const decoded = await decodeSharePlan(code);
    expect(decoded).toEqual(plan);
  });

  it('非法/空/截断的分享码返回 null，不抛异常', async () => {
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
});
