import { describe, expect, it } from 'vitest';
import { generateChecklist } from '@/utils/checklist';
import { extractPrefsFromChat, mergeCustomPrefs } from '@/utils/prefsMemory';
import { makeTestPlan } from './fixture';

describe('行前清单生成', () => {
  it('按天气/行程/偏好生成：雨天带伞、低温保暖、博物馆预约、晕车药', () => {
    const items = generateChecklist(makeTestPlan(), {
      customPrefs: [{ label: '晕车', value: '会晕车' }],
    });
    const ids = items.map((i) => i.id);
    expect(ids).toContain('id-card');
    expect(ids).toContain('museum-booking');
    expect(ids).toContain('umbrella');
    expect(ids).toContain('warm-coat');
    expect(ids).toContain('motion-sickness');
    expect(ids).toContain('hotel-booking');
    expect(ids).not.toContain('driver-license');
  });

  it('登记「不晕车」不生成晕车药，带老人小孩生成对应项', () => {
    const items = generateChecklist(makeTestPlan(), {
      customPrefs: [
        { label: '晕车', value: '不晕车' },
        { label: '同行人', value: '带老人/带小孩' },
      ],
    });
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain('motion-sickness');
    expect(ids).toContain('elder-medicine');
    expect(ids).toContain('kid-supplies');
    expect(ids).toContain('senior-card');
  });
});

describe('对话偏好抽取', () => {
  it('不吃辣不会误勾「地道美食」，并抽出吃辣自定义项与同行人', () => {
    const r = extractPrefsFromChat('我不吃辣，带老人，想轻松一点，多安排博物馆');
    expect(r.tags).toContain('轻松不特种兵');
    expect(r.tags).toContain('室内博物馆');
    expect(r.tags).not.toContain('地道美食');
    expect(r.custom).toEqual(
      expect.arrayContaining([
        { label: '吃辣', value: '不吃辣' },
        { label: '同行人', value: '带老人' },
      ])
    );
  });

  it('合并自定义偏好：同类别覆盖、新类别追加、忽略空条目、上限 30 条', () => {
    const merged = mergeCustomPrefs(
      [{ label: '吃辣', value: '能吃辣' }],
      [
        { label: '吃辣', value: '不吃辣' },
        { label: '晕车', value: '会晕车' },
        { label: '', value: '忽略' },
      ]
    );
    expect(merged).toEqual([
      { label: '吃辣', value: '不吃辣' },
      { label: '晕车', value: '会晕车' },
    ]);
    const many = Array.from({ length: 40 }, (_, i) => ({ label: `k${i}`, value: 'v' }));
    expect(mergeCustomPrefs([], many)).toHaveLength(30);
  });
});
