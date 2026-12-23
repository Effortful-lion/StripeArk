import type { TripPlan } from '@/types/protocol';

/** 单测共用样例：一份结构完整的最小 2 天行程（非产品运行数据） */
export function makeTestPlan(): TripPlan {
  return {
    plan_id: 'plan_test_unit_1',
    city: '成都',
    start_date: '2026-12-25',
    end_date: '2026-12-26',
    travel_days: 2,
    days: [
      {
        day_index: 1,
        date: '2026-12-25',
        description: '市区人文与美食；带伞',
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
          {
            id: 'd1_s1',
            poi_id: 'B1',
            kind: 'attraction',
            name: '成都博物馆',
            address: '成都市青羊区小河街1号',
            location: { lng: 104.0637, lat: 30.6573 },
            start_time: '09:00',
            visit_duration: 120,
            cost: 0,
            description: '了解成都历史',
          },
          {
            id: 'd1_s2',
            poi_id: 'B2',
            kind: 'meal',
            meal_type: 'lunch',
            name: '陈麻婆豆腐,（旗舰店）',
            address: '成都市青羊区西玉龙街',
            location: { lng: 104.07, lat: 30.66 },
            start_time: '12:00',
            visit_duration: 90,
            cost: 90,
            description: '川菜；麻辣鲜香',
          },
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
        stops: [
          {
            id: 'd2_s1',
            poi_id: 'B3',
            kind: 'attraction',
            name: '安仁古镇',
            address: '成都市大邑县安仁镇',
            location: { lng: 103.61, lat: 30.51 },
            visit_duration: 180,
            cost: 40,
            description: '公馆老街',
          },
        ],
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
      {
        date: '2026-12-26',
        day_weather: '晴',
        night_weather: '晴',
        day_temp: 12,
        night_temp: 4,
        wind_direction: '北风',
        wind_power: '≤3级',
      },
    ],
    overall_suggestions: '带伞保暖，穿平底防滑鞋。',
    budget: {
      total_attractions: 40,
      total_hotels: 450,
      total_meals: 90,
      total_transportation: 20,
      total: 600,
    },
    updated_at: '2026-12-23T00:00:00.000Z',
  };
}
