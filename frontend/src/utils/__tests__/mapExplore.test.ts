import { describe, expect, it } from 'vitest';
import type { TripPlan } from '@/types/protocol';
import {
  collectExistingItineraryKeys,
  computeExploreSearchAnchor,
  computeMinDistanceToRoute,
  formatExploreFilterSummary,
  getExploreCategoryConfig,
  inferExplorePoiStopDefaults,
} from '../mapExplore';

const SAMPLE_PLAN: TripPlan = {
  plan_id: 'plan_explore_test',
  city: '西安',
  start_date: '2026-12-25',
  end_date: '2026-12-26',
  travel_days: 2,
  weather_info: [],
  overall_suggestions: '',
  budget: {
    total_attractions: 54,
    total_hotels: 700,
    total_meals: 120,
    total_transportation: 40,
    total: 914,
  },
  updated_at: '2026-12-23T10:00:00.000Z',
  days: [
    {
      day_index: 1,
      date: '2026-12-25',
      description: '钟鼓楼城墙线',
      transportation: 'subway',
      hotel: {
        poi_id: 'B0HOTEL001',
        name: '钟楼亚朵酒店',
        address: '碑林区南大街',
        location: { lng: 108.947, lat: 34.259 },
        price_per_night: 350,
        type: '舒适型酒店',
      },
      stops: [
        {
          id: 'd1_s1',
          poi_id: 'B0SPOT001',
          kind: 'attraction',
          name: '西安钟楼',
          address: '东西南北四条大街交汇处',
          location: { lng: 108.94703, lat: 34.25943 },
          visit_duration: 60,
          cost: 30,
          description: '古都地标',
        },
        {
          id: 'd1_s2',
          poi_id: 'B0SPOT002',
          kind: 'attraction',
          name: '西安城墙',
          address: '南门永宁门',
          location: { lng: 108.9465, lat: 34.251 },
          visit_duration: 90,
          cost: 54,
          description: '骑行城墙',
        },
      ],
      route_segments: [],
    },
    {
      day_index: 2,
      date: '2026-12-26',
      description: '曲江大雁塔线',
      transportation: 'subway',
      stops: [
        {
          id: 'd2_s1',
          poi_id: 'B0SPOT003',
          kind: 'attraction',
          name: '大雁塔',
          address: '雁塔区慈恩路',
          location: { lng: 108.9642, lat: 34.2186 },
          visit_duration: 90,
          cost: 40,
          description: '唐代古塔',
        },
      ],
      route_segments: [],
    },
  ],
};

describe('mapExplore 地图周边分类探索辅助函数', () => {
  it('按选中天独立计算检索几何中心锚点，切换天数可切换到新片区中心', () => {
    const d1Anchor = computeExploreSearchAnchor(SAMPLE_PLAN, 1);
    const d2Anchor = computeExploreSearchAnchor(SAMPLE_PLAN, 2);
    expect(d1Anchor).not.toBeNull();
    expect(d2Anchor).not.toBeNull();
    expect(d1Anchor!.city).toBe('西安');
    expect(d1Anchor!.cacheGridKey).not.toBe(d2Anchor!.cacheGridKey);
    expect(d2Anchor!.locationStr).toBe('108.96420,34.21860');
  });

  it('收集已在行程中的所有站点与酒店，避免周边探索钉与主行程标重叠', () => {
    const keys = collectExistingItineraryKeys(SAMPLE_PLAN);
    expect(keys.poiIds.has('B0SPOT001')).toBe(true);
    expect(keys.poiIds.has('B0HOTEL001')).toBe(true);
    expect(keys.names.has('大雁塔')).toBe(true);
  });

  it('价格契约：开放式步行街与无高德票价的景点默认 0 元，绝不凭空编造门票金额', () => {
    const freeStreet = inferExplorePoiStopDefaults('attraction', 'street', {
      poi_id: 'B0STREET1',
      name: '回民街步行街',
      category: '风景名胜;特色商业街',
      address: '北院门',
      location: { lng: 108.943, lat: 34.263 },
      cost: 88,
    });
    expect(freeStreet.cost).toBe(0);

    const unknownTicketSpot = inferExplorePoiStopDefaults('attraction', 'culture', {
      poi_id: 'B0MUSEUM1',
      name: '西安博物院',
      category: '科教文化服务;博物馆',
      address: '友谊西路',
      location: { lng: 108.94, lat: 34.24 },
    });
    expect(unknownTicketSpot.cost).toBe(0);

    const mealDefault = inferExplorePoiStopDefaults('food', 'snack', {
      poi_id: 'B0FOOD1',
      name: '同盛祥泡馍',
      category: '餐饮服务;中餐厅',
      address: '钟楼盘道',
      location: { lng: 108.946, lat: 34.26 },
      cost: 48,
    });
    expect(mealDefault.kind).toBe('meal');
    expect(mealDefault.mealType).toBe('snack');
    expect(mealDefault.cost).toBe(48);
  });

  it('计算距离路线最近站点的距离与筛选文案摘要', () => {
    const d1Anchor = computeExploreSearchAnchor(SAMPLE_PLAN, 1)!;
    const dist = computeMinDistanceToRoute(
      { lng: 108.94703, lat: 34.25943 },
      d1Anchor.routePoints
    );
    expect(dist).toBe(0);

    const spotCfg = getExploreCategoryConfig('attraction');
    expect(
      formatExploreFilterSummary(spotCfg, {
        enabled: true,
        minRating: 4.0,
        subtypeKey: 'all',
      })
    ).toBe('4分+');
    expect(
      formatExploreFilterSummary(spotCfg, {
        enabled: true,
        minRating: 4.5,
        subtypeKey: 'culture',
      })
    ).toBe('博物馆·古迹·4.5分+');
  });
});
