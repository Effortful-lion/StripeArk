import type { TripPlan } from '../../../../shared/protocol.ts';
import type { LlmChatMessage } from '../../services/llmClient.ts';
import { sanitizeUntrustedPoiText } from '../guardrails.ts';
import { buildXingjiBasePrompt } from '../prompts/basePrompt.ts';
import { formatWeatherFactBlock } from './planTripSkill.ts';

export const ANSWER_QA_SKILL_SPEC = {
  id: 'answer_trip_qa',
  /** 纯问答严禁挂载任何修改或检索工具，杜绝误触发行程变更与工具缓冲延迟 */
  allowedTools: [] as const,
} as const;

/**
 * 生成面向只读问答的纯净人类可读行程摘要（彻底剥离内部 ref_* / keep_* ID，并对缺失字段显式打标）
 */
export function formatReadOnlyPlanSnapshot(plan: TripPlan): string {
  const b = plan.budget;
  const intercityPart =
    b.total_intercity && b.total_intercity > 0
      ? `，已选跨城火车票 ¥${b.total_intercity}`
      : '（尚未绑定跨城往返大交通车票）';

  const header = [
    `目的地：${plan.city}｜日期：${plan.start_date} ~ ${plan.end_date}（共 ${plan.travel_days} 天）`,
    `预算汇总：总预估 ¥${b.total}（门票 ¥${b.total_attractions}，住宿 ¥${b.total_hotels}，餐饮 ¥${b.total_meals}，市内交通 ¥${b.total_transportation}${intercityPart}）`,
    `天气预报：${formatWeatherFactBlock(plan.weather_info ?? [], plan.travel_days)}`,
  ];

  if (plan.selected_outbound_train || plan.selected_return_train) {
    const trainNotes: string[] = [];
    if (plan.selected_outbound_train) {
      const t = plan.selected_outbound_train;
      trainNotes.push(
        `已选去程：${t.trip}（${t.departure_station} ${t.departure_time} → ${t.arrival_station} ${t.arrival_time}，${t.seat_label} ¥${t.seat_cost}）`
      );
    }
    if (plan.selected_return_train) {
      const t = plan.selected_return_train;
      trainNotes.push(
        `已选返程：${t.trip}（${t.departure_station} ${t.departure_time} → ${t.arrival_station} ${t.arrival_time}，${t.seat_label} ¥${t.seat_cost}）`
      );
    }
    header.push(`跨城车票：${trainNotes.join('；')}`);
  }

  const dayLines = plan.days.map((day) => {
    const hotelStr = day.hotel
      ? `住宿：${sanitizeUntrustedPoiText(day.hotel.name, 28)}（¥${day.hotel.price_per_night}/晚）`
      : '住宿：[未安排]';
    const stopsStr = day.stops
      .map((s, idx) => {
        const openNote = s.open_time
          ? `营业:${sanitizeUntrustedPoiText(s.open_time, 24)}`
          : '营业时间:[数据未返回]';
        const kindLabel =
          s.kind === 'meal' ? `餐饮(${s.meal_type || '正餐'})` : '景点';
        return `  ${idx + 1}. ${s.start_time || '--:--'} ${sanitizeUntrustedPoiText(s.name, 28)} [${kindLabel}｜停留${s.visit_duration}分｜¥${s.cost}｜${openNote}]`;
      })
      .join('\n');
    return `Day ${day.day_index} (${day.date}｜市内交通:${day.transportation}｜${hotelStr}) — ${sanitizeUntrustedPoiText(day.description, 32)}\n${stopsStr}`;
  });

  return `${header.join('\n')}\n\n${dayLines.join('\n\n')}`;
}

export function buildAnswerQaMessages(params: {
  plan: TripPlan;
  message: string;
  history: LlmChatMessage[];
  focusDayHint?: number;
}): LlmChatMessage[] {
  const { plan, message, history, focusDayHint } = params;

  const base = buildXingjiBasePrompt({
    skillRoleSummary:
      '当前执行【行程咨询问答（answer_trip_qa）】只读技能：基于当前行程快照、实测天气与预算明细直接解答用户疑问，不修改任何日程。',
    hasExternalDataFence: true,
  });

  const skillRules = `【answer_trip_qa 执行规范】
1. 只读回答：直接用清晰的中文要点或简短对比表作答，严禁输出任何 JSON 代码块或伪造工具调用。
2. 严守事实边界：
   - 问天气/穿衣：仅使用快照中已有的天气日期与温度；若快照显示「暂无实时天气预报数据」或所问日期超出已返回天数，必须先如实说明“当前高德暂未返回该日期的实时天气数据”，再给出该城市对应季节的常规穿衣经验参考。
   - 问营业时间/门票预约：若站点标注为「营业时间:[数据未返回]」，必须直说“高德未返回该站点的精确营业时间，建议出发前在官方公众号核实”，不得猜测几点开门或闭馆。
   - 提及行程内地点时，请直接写出完整中文名称。`;

  const focusLine = focusDayHint
    ? `\n【前端当前查看焦点】Day ${focusDayHint}`
    : '';

  return [
    { role: 'system', content: `${base}\n\n${skillRules}` },
    ...history,
    {
      role: 'user',
      content: `<trip_snapshot>\n${formatReadOnlyPlanSnapshot(plan)}\n</trip_snapshot>${focusLine}\n\n【用户问题】${message}`,
    },
  ];
}
