import { describe, expect, it } from 'vitest';
import type { StopItem, TripPlan } from '@/types/protocol';
import {
  optimizeDayStopsOrder,
  pickBestDayForUnassignedStop,
} from '../routeOptimizer';

function makeStop(
  id: string,
  name: string,
  lng: number,
  lat: number,
  extra?: Partial<StopItem>
): StopItem {
  return {
    id,
    poi_id: `POI_${id}`,
    kind: 'attraction',
    name,
    address: name,
    location: { lng, lat },
    visit_duration: 90,
    cost: 0,
    description: '',
    ...extra,
  };
}

describe('routeOptimizer 顺路优化与待安排智能分天', () => {
  it('消除明显的往返折返绕路，同时保留晚餐/夜景锚点在队尾', () => {
    // 顺序故意排成：钟楼(中心) -> 兵马俑(东郊35km) -> 回民街(钟楼旁300m) -> 大唐不夜城(夜景队尾)
    const bellTower = makeStop('s1', '西安钟楼', 108.947, 34.259);
    const terracotta = makeStop('s2', '秦始皇兵马俑', 109.278, 34.384);
    const muslimQuarter = makeStop('s3', '北院门风情街', 108.943, 34.262);
    const nightCity = makeStop('s4', '大唐不夜城', 108.964, 34.212);

    const res = optimizeDayStopsOrder(
      [bellTower, terracotta, muslimQuarter, nightCity],
      { lng: 108.946, lat: 34.258 }
    );

    expect(res.changed).toBe(true);
    expect(res.savedMeters).toBeGreaterThan(15_000);
    // 夜景锚点依旧保持在最后一站，钟楼与北院门紧邻相连不再折返
    expect(res.stops[res.stops.length - 1].id).toBe('s4');
    const idxBell = res.stops.findIndex((s) => s.id === 's1');
    const idxMuslim = res.stops.findIndex((s) => s.id === 's3');
    expect(Math.abs(idxBell - idxMuslim)).toBe(1);
  });

  it('将待安排心愿单中的地点自动分配给空间距离最近的日程天', () => {
    const plan: TripPlan = {
      plan_id: 'p1',
      city: '西安',
      start_date: '2026-12-25',
      end_date: '2026-12-26',
      travel_days: 2,
      weather_info: [],
      overall_suggestions: '',
      budget: {
        total_attractions: 0,
        total_hotels: 0,
        total_meals: 0,
        total_transportation: 0,
        total: 0,
      },
      updated_at: '2026-12-23T00:00:00Z',
      days: [
        {
          day_index: 1,
          date: '2026-12-25',
          description: '市区钟楼线',
          transportation: 'subway',
          stops: [makeStop('d1_1', '西安钟楼', 108.947, 34.259)],
          route_segments: [],
        },
        {
          day_index: 2,
          date: '2026-12-26',
          description: '临潼东线',
          transportation: 'driving',
          stops: [makeStop('d2_1', '秦始皇兵马俑', 109.278, 34.384)],
          route_segments: [],
        },
      ],
    };

    const huaqingPalace = makeStop('wish_1', '华清宫', 109.212, 34.364);
    expect(pickBestDayForUnassignedStop(plan, huaqingPalace)).toBe(2);
  });
});
