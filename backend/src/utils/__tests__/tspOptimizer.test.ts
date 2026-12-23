import { describe, expect, it } from 'vitest';
import {
  computeAuthoritativeBudget,
  haversineMeters,
  optimizeDayStopsIfDetour,
} from '../tspOptimizer.ts';
import { loc, makeDay, stop } from './fixture.ts';

describe('TSP 优化器', () => {
  it('haversineMeters：同点 0，纬度差 1 度约 111km，非法坐标返回 0', () => {
    expect(haversineMeters(loc(30), loc(30))).toBe(0);
    const d = haversineMeters(loc(30), loc(31));
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(112_500);
    expect(haversineMeters({ lat: 999, lng: 0 }, loc(30))).toBe(0);
  });

  it('少于 3 站原样返回，不重排', () => {
    const stops = [stop('a', 'A', loc(30)), stop('b', 'B', loc(30.2))];
    expect(optimizeDayStopsIfDetour(stops)).toBe(stops);
  });

  it('明显绕路时重排中间站点（早餐在前、晚餐在后），并重设建议时间', () => {
    const breakfast = stop('breakfast', '早餐', loc(30), { kind: 'meal', meal_type: 'breakfast', start_time: '07:30' });
    const far = stop('far', '远景点', loc(30.1), { start_time: '09:00' });
    const near = stop('near', '近景点', loc(30.011), { start_time: '10:00' });
    const dinner = stop('dinner', '晚餐', loc(30.1), { kind: 'meal', meal_type: 'dinner', start_time: '18:00' });
    const original = [breakfast, far, near, dinner];
    const snapshot = original.map((s) => s.id);

    const result = optimizeDayStopsIfDetour(original);
    expect(result.map((s) => s.id)).toEqual(['breakfast', 'near', 'far', 'dinner']);
    expect(result[0].start_time).toBe('09:00');
    expect(result.map((s) => s.id)).not.toEqual(snapshot);
    // 原始数组未被就地修改
    expect(original.map((s) => s.id)).toEqual(['breakfast', 'far', 'near', 'dinner']);
  });

  it('本来顺路（优化后不短于原路线 22% 以上）时保持原顺序', () => {
    const stops = [
      stop('a', 'A', loc(30.0), { kind: 'meal', meal_type: 'breakfast' }),
      stop('b', 'B', loc(30.01)),
      stop('c', 'C', loc(30.02)),
      stop('d', 'D', loc(30.03), { kind: 'meal', meal_type: 'dinner' }),
    ];
    expect(optimizeDayStopsIfDetour(stops).map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('权威预算计算', () => {
  it('按站点类别汇总门票/餐饮/酒店，交通按分段真实距离与方式估算', () => {
    const day = makeDay({
      hotel: {
        name: '酒店',
        address: '地址',
        location: loc(30),
        price_per_night: 450,
        type: '舒适型酒店',
      },
      stops: [
        stop('a', '景点', loc(30), { cost: 40 }),
        stop('b', '午餐', loc(30.01), { kind: 'meal', cost: 90 }),
      ],
      route_segments: [
        { from_index: 0, to_index: 1, mode: 'transit', distance: 1500, duration: 1200, path: [] },
      ],
    });
    const b = computeAuthoritativeBudget([day]);
    expect(b.total_attractions).toBe(40);
    expect(b.total_meals).toBe(90);
    expect(b.total_hotels).toBe(450);
    expect(b.total_transportation).toBe(3);
    expect(b.total).toBe(583);
  });

  it('无分段路线时按站点直线距离估算，单站按起步价', () => {
    const one = makeDay({ stops: [stop('a', 'A', loc(30))], transportation: 'driving' });
    expect(computeAuthoritativeBudget([one]).total_transportation).toBe(20);
    const walking = makeDay({ stops: [stop('a', 'A', loc(30))], transportation: 'walking' });
    expect(computeAuthoritativeBudget([walking]).total_transportation).toBe(0);
  });
});
