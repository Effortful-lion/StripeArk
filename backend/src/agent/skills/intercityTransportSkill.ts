import type { TrainSearchData, TripPlan } from '../../../../shared/protocol.ts';
import type { LlmChatMessage } from '../../services/llmClient.ts';
import { sanitizeUntrustedPoiText } from '../guardrails.ts';
import { buildXingjiBasePrompt } from '../prompts/basePrompt.ts';

export const INTERCITY_TRANSPORT_SKILL_SPEC = {
  id: 'intercity_transport',
  /** 跨城大交通单独处理，严禁混入市内每日景点站点修改工具 */
  allowedTools: [] as const,
} as const;

function formatTrainSearchFactBlock(
  originCity: string | undefined,
  destinationCity: string,
  trainData: TrainSearchData | null,
  fetchError?: string
): string {
  if (!originCity) {
    return `[缺少出发城市] 用户尚未提供出发城市，当前也没有绑定 origin_city。请切勿编造任何车次号或票价，直接请用户告知从哪个城市出发（或引导点击工作区「交通与费用 → 查车次票价」面板一键查询前往「${destinationCity}」的高铁/火车）。`;
  }

  if (!trainData || trainData.trains.length === 0) {
    const reason = fetchError
      ? `（高德查询反馈：${sanitizeUntrustedPoiText(fetchError, 60)}）`
      : '（高德铁路时刻表暂未返回两地直达列车数据）';
    return `[直达铁路数据未返回] 已尝试检索「${originCity} → ${destinationCity}」${reason}。请如实告知当前未查到直达列车时刻与票价，建议考虑邻近枢纽中转或在铁路 12306 官方渠道核实，严禁凭空编造车次号或票价！`;
  }

  const topTrains = trainData.trains.slice(0, 8).map((t) => {
    const hrs = Math.floor(t.duration / 3600);
    const mins = Math.round((t.duration % 3600) / 60);
    const durStr = hrs > 0 ? `${hrs}小时${mins}分` : `${mins}分钟`;
    const seatStr =
      t.spaces.length > 0
        ? t.spaces.map((sp) => `${sp.label}¥${sp.cost}`).join(' / ')
        : `参考票价¥${t.lowest_cost}`;
    const crossDay = t.day_offset > 0 ? `(+${t.day_offset}天)` : '';
    const tip = t.arrival_transit_tip ? `｜落地接驳:${t.arrival_transit_tip}` : '';
    return `- ${t.trip} [${t.train_type}]：${t.departure_station}(${t.departure_time}) → ${t.arrival_station}(${t.arrival_time}${crossDay})｜历时${durStr}｜${seatStr}${tip}`;
  });

  return [
    `高德实测跨城铁路时刻与席别票价（${trainData.origin_city} → ${trainData.destination_city}，参考日期 ${trainData.date}，共检出 ${trainData.trains.length} 趟，精选前 ${topTrains.length} 趟）：`,
    ...topTrains,
    '【缺失数据声明】实时余票张数：[未返回，需以铁路12306实时余票为准]；民航航班号与实时机票价格：[系统未接入民航实时运价库，严禁编造航班号或机票价格]。',
  ].join('\n');
}

export function buildIntercityTransportMessages(params: {
  plan: TripPlan;
  message: string;
  history: LlmChatMessage[];
  originCity?: string;
  trainData: TrainSearchData | null;
  trainFetchError?: string;
}): LlmChatMessage[] {
  const { plan, message, history, originCity, trainData, trainFetchError } = params;

  const base = buildXingjiBasePrompt({
    skillRoleSummary:
      '当前执行【跨城大交通参考（intercity_transport）】只读技能：解答出发城市与目的地之间的高铁/火车车次、席别票价及落地进城接驳，不把跨城车次混入市内每日景点列表。',
    hasExternalDataFence: true,
  });

  const day1FirstStop = plan.days[0]?.stops[0]?.name;
  const day1Hotel = plan.days[0]?.hotel?.name;
  const anchorNote =
    day1FirstStop || day1Hotel
      ? `行程首日落脚参考：首站「${day1FirstStop || '未定'}」，住宿「${day1Hotel || '未定'}」。`
      : '';

  const skillRules = `【intercity_transport 执行规范】
1. 严格只能引用下方 <intercity_rail_data> 中列出的真实车次号、发到站、时刻与各席别票价进行推荐（可按早班赶行程、最快高铁或夕发朝至卧铺分类推荐 2~4 趟）。
2. 严禁编造 <intercity_rail_data> 之外的任何车次号、航班号、机票价格或“还有余票/可代买”承诺；若用户问实时余票或机票，必须明确说明当前未接入实时余票与民航票价数据，请以官方渠道实时公示为准。
3. 回答末尾可简短提示：可在工作区顶部切换至「交通与费用」面板点选心仪车次与席别，一键计入行程总预算。`;

  const railBlock = formatTrainSearchFactBlock(
    originCity,
    plan.city,
    trainData,
    trainFetchError
  );

  return [
    { role: 'system', content: `${base}\n\n${skillRules}` },
    ...history,
    {
      role: 'user',
      content: `目的地：${plan.city}（行程日期：${plan.start_date} ~ ${plan.end_date}）\n${anchorNote}\n\n<intercity_rail_data>\n${railBlock}\n</intercity_rail_data>\n\n【用户问题】${message}`,
    },
  ];
}
