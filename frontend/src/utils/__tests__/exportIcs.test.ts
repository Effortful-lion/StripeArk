import { describe, expect, it } from 'vitest';
import { buildTripPlanIcs } from '@/utils/exportIcs';
import { makeTestPlan } from './fixture';

describe('日历 .ics 导出', () => {
  const ics = buildTripPlanIcs(makeTestPlan());

  it('生成标准 VCALENDAR，每日概要 + 每站事件 + 提前 20 分钟提醒', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR')).toBe(true);
    // 2 天概要 + 3 个站点 = 5 个事件；3 个站点各一个 VALARM
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(5);
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(3);
    expect(ics.match(/TRIGGER:-PT20M/g)).toHaveLength(3);
  });

  it('站点时间与停留时长换算正确，缺失时间的站点从 09:00 顺延', () => {
    expect(ics).toContain('DTSTART:20261225T090000');
    expect(ics).toContain('DTSTART:20261225T120000');
    expect(ics).toContain('SUMMARY:成都博物馆');
    expect(ics).toContain('SUMMARY:陈麻婆豆腐\\,（旗舰店）（用餐）');
    // 第二天唯一站点没有 start_time，按约定从 09:00 开始、停留 180 分钟
    expect(ics).toContain('DTSTART:20261226T090000');
    expect(ics).toContain('DTEND:20261226T120000');
  });

  it('文本转义逗号，且每行不超过 74 字符（RFC5545 折行）', () => {
    expect(ics).toContain('LOCATION:成都市青羊区西玉龙街');
    const lines = ics.split('\r\n');
    expect(lines.every((l) => l.length <= 74)).toBe(true);
  });
});
