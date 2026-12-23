import { describe, expect, it } from 'vitest';
import type { SelectedTrainTicket, TripPlan } from '@/types/protocol';
import { recalculateBudget, recalculatePlanBudget } from '../budget';

function makeMinimalPlan(): TripPlan {
  return {
    plan_id: 'plan_train_budget',
    city: '西安',
    start_date: '2026-12-25',
    end_date: '2026-12-26',
    travel_days: 1,
    overall_suggestions: '测试行程',
    weather_info: [],
    updated_at: '2026-12-23T00:00:00.000Z',
    budget: {
      total_attractions: 0,
      total_hotels: 0,
      total_meals: 0,
      total_transportation: 0,
      total: 0,
    },
    days: [
      {
        day_index: 1,
        date: '2026-12-25',
        description: 'Day 1',
        transportation: 'subway',
        hotel: {
          name: '钟楼酒店',
          address: '钟楼',
          location: { lng: 108.947, lat: 34.259 },
          price_per_night: 360,
          type: '舒适型酒店',
        },
        stops: [
          {
            id: 'd1_s1',
            poi_id: 'B001',
            kind: 'attraction',
            name: '西安城墙',
            address: '南大街',
            location: { lng: 108.946, lat: 34.252 },
            visit_duration: 120,
            cost: 54,
            description: '古都城墙',
          },
          {
            id: 'd1_s2',
            poi_id: 'B002',
            kind: 'meal',
            meal_type: 'lunch',
            name: '同盛祥泡馍',
            address: '钟鼓楼广场',
            location: { lng: 108.943, lat: 34.261 },
            visit_duration: 60,
            cost: 48,
            description: '老字号泡馍',
          },
        ],
        route_segments: [
          {
            from_index: 0,
            to_index: 1,
            mode: 'subway',
            distance: 1500,
            duration: 600,
            path: [
              { lng: 108.946, lat: 34.252 },
              { lng: 108.943, lat: 34.261 },
            ],
          },
        ],
      },
    ],
  };
}

describe('前端跨城火车票与行程总预算联动计算', () => {
  it('未选火车票时不输出 total_intercity，选定去程与返程后自动累加并保持一致性', () => {
    const plan = makeMinimalPlan();
    const base = recalculateBudget(plan.days);
    expect(base.total_intercity).toBeUndefined();
    expect(base.total).toBe(54 + 360 + 48 + 3);

    const outbound: SelectedTrainTicket = {
      direction: 'outbound',
      origin_city: '北京',
      destination_city: '西安',
      date: '2026-12-25',
      trip: 'G87',
      train_type: '高铁',
      departure_station: '北京西站',
      departure_time: '14:00',
      arrival_station: '西安北站',
      arrival_time: '18:25',
      day_offset: 0,
      duration: 15900,
      seat_label: '二等座',
      seat_cost: 515.5,
    };

    const ret: SelectedTrainTicket = {
      ...outbound,
      direction: 'return',
      origin_city: '西安',
      destination_city: '北京',
      date: '2026-12-26',
      trip: 'G88',
      seat_cost: 515.5,
    };

    plan.selected_outbound_train = outbound;
    plan.selected_return_train = ret;

    const withRoundTrip = recalculatePlanBudget(plan);
    expect(withRoundTrip.total_intercity).toBe(1031);
    expect(withRoundTrip.total).toBe(base.total + 1031);
  });
});
