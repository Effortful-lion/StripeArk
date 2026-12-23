import type { DayPlan, Location, StopItem, TripPlan } from '../../../../shared/protocol.ts';

export function loc(lat: number, lng = 104): Location {
  return { lat, lng };
}

export function stop(id: string, name: string, location: Location, patch: Partial<StopItem> = {}): StopItem {
  return {
    id,
    poi_id: `poi_${id}`,
    kind: 'attraction',
    name,
    address: '测试地址',
    location,
    visit_duration: 90,
    cost: 0,
    description: '测试描述',
    ...patch,
  };
}

export function makeDay(patch: Partial<DayPlan> = {}): DayPlan {
  return {
    day_index: 1,
    date: '2026-12-25',
    description: '测试行程',
    transportation: 'transit',
    stops: [],
    route_segments: [],
    ...patch,
  };
}

export function makeTestPlan(patch: Partial<TripPlan> = {}): TripPlan {
  return {
    plan_id: 'plan_test_backend_1',
    city: '成都',
    start_date: '2026-12-25',
    end_date: '2026-12-26',
    travel_days: 2,
    days: [
      {
        day_index: 1,
        date: '2026-12-25',
        description: '市区人文与美食',
        transportation: 'transit',
        hotel: {
          poi_id: 'H1',
          name: '春熙路舒适酒店',
          address: '成都市锦江区春熙路',
          location: { lng: 104.08, lat: 30.65 },
          price_per_night: 450,
          type: '舒适型酒店',
        },
        stops: [
          stop('d1_s1', '成都博物馆', { lng: 104.0637, lat: 30.6573 }, { start_time: '09:00', visit_duration: 120 }),
          stop('d1_s2', '陈麻婆豆腐', { lng: 104.07, lat: 30.66 }, {
            kind: 'meal',
            meal_type: 'lunch',
            start_time: '12:00',
            cost: 90,
          }),
        ],
        route_segments: [
          {
            from_index: 0,
            to_index: 1,
            mode: 'transit',
            distance: 1500,
            duration: 1200,
            path: [
              { lng: 104.0637, lat: 30.6573 },
              { lng: 104.07, lat: 30.66 },
            ],
          },
        ],
      },
      {
        day_index: 2,
        date: '2026-12-26',
        description: '古镇慢游',
        transportation: 'bus',
        stops: [stop('d2_s1', '安仁古镇', { lng: 103.61, lat: 30.51 }, { cost: 40, visit_duration: 180 })],
        route_segments: [],
      },
    ],
    weather_info: [
      {
        date: '2026-12-25',
        day_weather: '小雨',
        night_weather: '多云',
        day_temp: 8,
        night_temp: 2,
        wind_direction: '北风',
        wind_power: '≤3级',
      },
    ],
    overall_suggestions: '带伞保暖。',
    budget: {
      total_attractions: 40,
      total_hotels: 450,
      total_meals: 90,
      total_transportation: 3,
      total: 583,
    },
    updated_at: '2026-12-23T00:00:00.000Z',
    ...patch,
  };
}
