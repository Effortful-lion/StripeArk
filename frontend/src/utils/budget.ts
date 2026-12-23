import type {
  Budget,
  DayPlan,
  RouteSegment,
  SelectedTrainTicket,
  TransportMode,
  TripPlan,
} from '@/types/protocol';
import { estimateDistanceMeters, isValidGcj02 } from '@/utils/geo';

function estimateModeMetersCost(mode: TransportMode, meters: number): number {
  const km = Math.max(0, meters) / 1000;
  if (mode === 'driving') {
    return Math.max(14, Math.round(10 + km * 2.5));
  }
  if (mode === 'subway' || mode === 'transit') {
    return Math.max(3, Math.round(2 + km * 0.35));
  }
  if (mode === 'bus') {
    return Math.max(2, Math.round(2 + km * 0.22));
  }
  return 0;
}

function estimateSegmentCost(seg: RouteSegment, dayMode: TransportMode): number {
  const segMode = seg.mode || dayMode;
  const totalDist = Number.isFinite(seg.distance) ? Math.max(0, seg.distance) : 0;

  if (segMode !== 'driving' && Array.isArray(seg.steps) && seg.steps.length > 1) {
    const relayDriveMeters = seg.steps
      .filter((st) => st.kind === 'driving')
      .reduce((acc, st) => acc + (Number.isFinite(st.distance) ? Math.max(0, st.distance!) : 0), 0);
    if (relayDriveMeters > 0) {
      const transitMeters = Math.max(0, totalDist - relayDriveMeters);
      return (
        estimateModeMetersCost(segMode, transitMeters) +
        estimateModeMetersCost('driving', relayDriveMeters)
      );
    }
  }

  return estimateModeMetersCost(segMode, totalDist);
}

function estimateDayTransportCost(day: DayPlan): number {
  if (day.stops.length === 0) return 0;
  const dayMode: TransportMode = day.transportation || 'driving';
  const segs = day.route_segments ?? [];

  if (segs.length > 0) {
    return segs.reduce((sum, seg) => sum + estimateSegmentCost(seg, dayMode), 0);
  }

  if (day.stops.length < 2) {
    return dayMode === 'driving' ? 20 : dayMode === 'walking' ? 0 : 4;
  }
  let approxSum = 0;
  for (let i = 0; i < day.stops.length - 1; i++) {
    const a = day.stops[i].location;
    const b = day.stops[i + 1].location;
    const d =
      isValidGcj02(a) && isValidGcj02(b)
        ? Math.round(estimateDistanceMeters(a, b) * 1.28)
        : 0;
    approxSum += estimateModeMetersCost(dayMode, d);
  }
  return approxSum;
}

export function sumIntercityTicketCost(tickets?: {
  outbound?: SelectedTrainTicket | null;
  return?: SelectedTrainTicket | null;
}): number {
  if (!tickets) return 0;
  const outCost =
    tickets.outbound && Number.isFinite(tickets.outbound.seat_cost)
      ? Math.max(0, Math.round(tickets.outbound.seat_cost * 10) / 10)
      : 0;
  const retCost =
    tickets.return && Number.isFinite(tickets.return.seat_cost)
      ? Math.max(0, Math.round(tickets.return.seat_cost * 10) / 10)
      : 0;
  return Math.round(outCost + retCost);
}

/**
 * 边界 #15：本地预算一致性纯函数重算（与后端 computeAuthoritativeBudget 严格对齐，支持枢纽联程分段计费与跨城火车票计入总预算）
 */
export function recalculateBudget(
  days: DayPlan[],
  intercityTickets?: {
    outbound?: SelectedTrainTicket | null;
    return?: SelectedTrainTicket | null;
  }
): Budget {
  let totalAttractions = 0;
  let totalMeals = 0;
  let totalHotels = 0;
  let estimatedTransport = 0;

  for (const day of days) {
    if (day.hotel && Number.isFinite(day.hotel.price_per_night)) {
      totalHotels += Math.max(0, Math.round(day.hotel.price_per_night));
    }
    for (const stop of day.stops) {
      const isFreeAttraction =
        stop.kind !== 'meal' &&
        /(免费公立|免费开放|免门票|免票|免费参观)/.test(stop.description || '');
      const safeCost =
        isFreeAttraction || !Number.isFinite(stop.cost)
          ? 0
          : Math.max(0, Math.round(stop.cost));
      if (stop.kind === 'meal') {
        totalMeals += safeCost;
      } else {
        totalAttractions += safeCost;
      }
    }
    estimatedTransport += estimateDayTransportCost(day);
  }

  const intercityTotal = sumIntercityTicketCost(intercityTickets);

  return {
    total_attractions: totalAttractions,
    total_hotels: totalHotels,
    total_meals: totalMeals,
    total_transportation: estimatedTransport,
    ...(intercityTotal > 0 ? { total_intercity: intercityTotal } : {}),
    total:
      totalAttractions +
      totalHotels +
      totalMeals +
      estimatedTransport +
      intercityTotal,
  };
}

export function recalculatePlanBudget(
  plan: Pick<
    TripPlan,
    'days' | 'selected_outbound_train' | 'selected_return_train'
  >
): Budget {
  return recalculateBudget(plan.days, {
    outbound: plan.selected_outbound_train,
    return: plan.selected_return_train,
  });
}
