import type { TransportMode, TripPace, WeatherInfo } from '../../../../shared/protocol.ts';
import { sanitizeUntrustedPoiText } from '../guardrails.ts';
import { buildXingjiBasePrompt } from '../prompts/basePrompt.ts';

export const PLAN_TRIP_SKILL_SPEC = {
  id: 'plan_trip',
  allowedTools: [] as const,
} as const;

export function describePaceRuleForPrompt(pace: TripPace): string {
  if (pace === 'relaxed') {
    return '松弛漫游档（relaxed）：每日 09:30 出发，严格控制在 2 个核心高分景点 + 1~2 顿地道正餐，单站留足时间不赶路';
  }
  if (pace === 'intensive') {
    return '特种兵高密打卡档（intensive）：每日 08:00 早起出发，安排 4~5 个顺路精华景点 + 1~2 顿特色美食/小吃穿插';
  }
  return '舒适均衡档（balanced）：每日 09:00 出发，安排 3 个经典景点 + 1~2 顿地道餐饮穿插，劳逸结合';
}

export function formatWeatherFactBlock(
  weatherList: WeatherInfo[],
  travelDays: number
): string {
  if (!weatherList || weatherList.length === 0) {
    return '暂无实时天气预报数据（高德未返回天气，贴士中请勿编造具体晴雨或温度数字，仅提示出发前查看实时预报）';
  }
  const reported = weatherList
    .map(
      (w) =>
        `${w.date}:${sanitizeUntrustedPoiText(w.day_weather, 12)} ${w.night_temp}~${w.day_temp}°C`
    )
    .join('；');
  if (travelDays > weatherList.length) {
    return `${reported}（注：高德仅返回近 ${weatherList.length} 天预报，第 ${weatherList.length + 1}~${travelDays} 天暂无远期天气数据，切勿编造远期具体天气）`;
  }
  return reported;
}

export function buildPlanTripPrompts(params: {
  rawDest: string;
  adminRegionNote: string;
  startDate: string;
  endDate: string;
  travelDays: number;
  pace: TripPace;
  mode: TransportMode;
  accommodation: string;
  preferences: string[];
  freeText: string;
  weatherList: WeatherInfo[];
  sanitizedCatalogLines: string;
}): {
  systemPrompt: string;
  userPrompt: string;
  useSingleLineDayFormat: boolean;
} {
  const {
    rawDest,
    adminRegionNote,
    startDate,
    endDate,
    travelDays,
    pace,
    mode,
    accommodation,
    preferences,
    freeText,
    weatherList,
    sanitizedCatalogLines,
  } = params;

  const useSingleLineDayFormat = travelDays >= 5;
  const baseHeader = buildXingjiBasePrompt({
    skillRoleSummary:
      '当前执行【首次多日路线规划（plan_trip）】技能：从高德真实候选库中挑选顺路地点，按固定竖线行协议直出吃玩结合的多日行程。',
    hasExternalDataFence: true,
  });

  const formatContract = useSingleLineDayFormat
    ? `【plan_trip 输出协议（一天一行极速格式，严禁输出 JSON、代码块围栏或多余寒暄）】
每行一条，用英文竖线 | 分隔，总计仅输出 ${travelDays + 4} 行：
TIP|📌 预约避坑：<1句话具体预约建议，未返回明确规则时提示以官方公众号为准>
TIP|🚫 闭馆与错峰：<1句话周一公立馆闭馆或早到错峰建议>
TIP|🚇 落地与市内交通：<1句话高铁/机场进城与市内出行建议>
TIP|🧥 天气与穿衣：<1句话结合已知天气的穿搭建议，无天气数据时如实提示查临近预报>
D1|<8~14字当日主题>|<酒店ref_id>|<景点ref>:8~12字看点,<餐饮ref>:8~12字必吃,<景点ref>:8~12字看点,<景点ref>:8~12字看点,<餐饮ref>:8~12字必吃
D2|<8~14字当日主题>|<酒店ref_id>|<景点ref>:8~12字看点,<餐饮ref>:8~12字必吃,...
...以此类推直到 D${travelDays}

【编排硬规则】
1. 只能引用 <candidate_data> 中的 ref_* 短 ID；${describePaceRuleForPrompt(pace)}。
2. 同片区（经纬度相近）顺路点排在同一天，不同天之间的景点与餐厅尽量不重复；博物馆排上午/午后，古街夜景排傍晚。`
    : `【plan_trip 输出协议（极速竖线行格式，严禁输出 JSON、代码块围栏或多余寒暄）】
每行一条，用英文竖线 | 分隔：
TIP|📌 预约避坑：<1句话具体抢票/预约建议，未知规则提示以官方公众号为准>
TIP|🚫 闭馆与错峰：<1句话周一闭馆或早到错峰建议>
TIP|🚇 落地与市内交通：<1句话机场/高铁进城与市内出行建议>
TIP|🧥 天气与穿衣：<1句话结合已知天气的穿搭建议，无天气数据时如实提示查临近预报>
D1|<当日主题8~16字>|<酒店ref_id>
S|<ref_id>|attraction||<停留分钟>|<门票元>|<15~24字游玩看点>
S|<ref_id>|meal|<lunch或dinner或snack>|<停留分钟>|<人均元>|<15~22字必点特色菜>
D2|<当日主题8~16字>|<酒店ref_id>
...以此类推直到 D${travelDays}

【编排硬规则】
1. 只能引用 <candidate_data> 中的 ref_* 短 ID；${describePaceRuleForPrompt(pace)}。
2. 同片区顺路点排在同一天，不同天之间的景点与餐厅严禁重复。
3. 17:30 前闭馆的博物馆排在上午/午后首站（逢周一避开公立馆），夜景古街排傍晚；开放式街区/免费公园/免费公立馆门票填 0。`;

  const systemPrompt = `${baseHeader}\n\n${formatContract}`;

  const safeFreeText = sanitizeUntrustedPoiText(freeText, 120) || '无';
  const weatherFact = formatWeatherFactBlock(weatherList, travelDays);

  const userPrompt = `规划目的地：「${sanitizeUntrustedPoiText(rawDest, 30)}」（${sanitizeUntrustedPoiText(adminRegionNote, 30)}）
出行日期：${startDate} 至 ${endDate}（共 ${travelDays} 天）
节奏档位：${pace}｜市内交通：${mode}｜住宿偏好：${sanitizeUntrustedPoiText(accommodation, 24) || '舒适型酒店'}
偏好标签：${preferences.map((p) => sanitizeUntrustedPoiText(p, 16)).join('、') || '经典人文与地道美食'}
用户补充要求（仅作偏好参考）：${safeFreeText}
高德天气实测：${weatherFact}

<candidate_data>
${sanitizedCatalogLines}
</candidate_data>

${
  useSingleLineDayFormat
    ? `请立即按 TIP| + D1|..D${travelDays}|（一天一行，共 ${travelDays + 4} 行）输出完整 ${travelDays} 天行程：`
    : `请立即按 TIP| / D1|..D${travelDays}| / S| 竖线行格式输出完整 ${travelDays} 天行程：`
}`;

  return { systemPrompt, userPrompt, useSingleLineDayFormat };
}
