import type { TripPlan } from '../../../shared/protocol.ts';
import {
  checkInputGuardrail,
  type GuardrailBlockReason,
} from './guardrails.ts';

export type ChatSkillId =
  | 'guardrail_blocked'
  | 'explain_change'
  | 'intercity_transport'
  | 'answer_trip_qa'
  | 'edit_itinerary';

export type EditActionKind =
  | 'add_stop'
  | 'remove_stop'
  | 'replace_stop'
  | 'reorder_stops'
  | 'change_transport'
  | 'change_pace'
  | 'change_hotel'
  | 'resize_days'
  | 'enrich_day'
  | 'general_edit';

export interface SkillRouteDecision {
  skill: ChatSkillId;
  /**
   * 用户在消息文本中显式指定的目标修改天数（如 "把第2天下午换成寒山寺" -> [2]）。
   * 若为非空数组且 allowTotalDaysChange === false，代码层将物理锁死其余天数禁止越权改动；
   * 若为 null，表示用户未限定具体某天（如 "帮我加一个拙政园" 或 "全程交通改成地铁"）。
   */
  lockedTargetDays: number[] | null;
  /** 前端当前聚焦的天（仅作上下文参考，不触发硬锁死） */
  focusDayHint?: number;
  /** 是否允许修改行程总天数（如 "多加一天"、"改成3天"） */
  allowTotalDaysChange: boolean;
  /** 识别出的细分修改动作槽位 */
  editActions: EditActionKind[];
  /** 跨城交通意图下提取到的出发城市（如 "从上海去苏州坐哪趟高铁" -> "上海"） */
  inferredOriginCity?: string;
  /** Tier 0 命中时的直接安全回复 */
  blockedReply?: string;
  blockedReason?: GuardrailBlockReason;
}

const CN_DAY_NUM_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
  十一: 11,
  十二: 12,
  十三: 13,
  十四: 14,
};

const GLOBAL_SCOPE_RE =
  /(?:全程|所有天|每一天|每天|全部日程|全部行程|整个行程|整体调整)/;

/**
 * 从自然语言中提取用户显式点名的日程天序号（1..totalDays）
 */
export function extractExplicitDayNumbers(
  message: string,
  totalDays: number
): number[] {
  if (!message || GLOBAL_SCOPE_RE.test(message)) return [];

  const found = new Set<number>();
  const clampValid = (n: number) => {
    if (Number.isInteger(n) && n >= 1 && n <= Math.max(1, totalDays)) {
      found.add(n);
    }
  };

  // 1. 阿拉伯数字：第2天 / 第 2、3 天 / Day 2 / D2
  const arabicDayRe = /(?:第\s*(\d{1,2})\s*(?:[、,，和与至到-]\s*(?:第)?\s*(\d{1,2})\s*)?天|\bDay\s*(\d{1,2})\b|\bD(\d{1,2})(?![0-9a-z]))/gi;
  let m: RegExpExecArray | null;
  while ((m = arabicDayRe.exec(message)) !== null) {
    if (m[1]) clampValid(Number(m[1]));
    if (m[2]) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (/[至到-]/.test(m[0]) && b > a && b - a <= 13) {
        for (let k = a; k <= b; k++) clampValid(k);
      } else {
        clampValid(b);
      }
    }
    if (m[3]) clampValid(Number(m[3]));
    if (m[4]) clampValid(Number(m[4]));
  }

  // 2. 中文数字：第一天 .. 第十四天
  const cnDayRe = /第\s*(十四|十三|十二|十一|十|[一二两三四五六七八九])\s*天/g;
  while ((m = cnDayRe.exec(message)) !== null) {
    const val = CN_DAY_NUM_MAP[m[1]];
    if (val) clampValid(val);
  }

  // 3. 首日 / 最后一天
  if (/首日/.test(message)) clampValid(1);
  if (/最后一天|收官日/.test(message)) clampValid(totalDays);

  return Array.from(found).sort((a, b) => a - b);
}

function detectEditActions(message: string): {
  actions: EditActionKind[];
  allowTotalDaysChange: boolean;
} {
  const actions = new Set<EditActionKind>();
  let allowTotalDaysChange = false;

  // 增减总天数
  if (
    /(?:(?:改成|改为|缩减到|缩短到|延长到|调整为|变成)\s*\d{1,2}\s*天|(?:增加|多加|加上|多玩|延长|减少|砍掉|缩短)\s*(?:一|\d)\s*天)/.test(
      message
    )
  ) {
    actions.add('resize_days');
    allowTotalDaysChange = true;
  }

  // 替换站点
  if (/(?:换成|替换为|替换成|替掉|改去|改为去|换去|不要.+改成)/.test(message)) {
    actions.add('replace_stop');
  }

  // 删除站点
  if (
    /(?:删掉|删除|去掉|移除|取消掉?|不去|拿掉|砍掉)/.test(message) &&
    !actions.has('resize_days')
  ) {
    actions.add('remove_stop');
  }

  // 新增站点
  if (
    /(?:加(?:一)?(?:个|家|处|站)|增加|添加|安排上|塞进|插入|想去|想吃|补一个|加进)/.test(
      message
    ) &&
    !actions.has('resize_days')
  ) {
    actions.add('add_stop');
  }

  // 调序 / 调整时间先后
  if (
    /(?:调换|对调|互换|交换顺序|调一下顺序|重排|改到(?:上午|下午|晚上|早上|傍晚)|挪到|移到|先去.+再去)/.test(
      message
    )
  ) {
    actions.add('reorder_stops');
  }

  // 改市内交通方式
  if (
    /(?:交通(?:方式)?.*(?:改|换|切)|(?:改|换|切)(?:成|为)(?:打车|自驾|地铁|公交|步行|骑行)|全程(?:打车|自驾|地铁|公交|步行))/.test(
      message
    )
  ) {
    actions.add('change_transport');
  }

  // 改节奏强度 / 嫌累减负
  if (
    /(?:太赶|太累|太满|走不动|轻松(?:一)?点|松弛(?:一)?点|慢一点|紧凑(?:一)?点|特种兵|少排(?:一)?点|多排(?:一)?点|节奏)/.test(
      message
    )
  ) {
    actions.add('change_pace');
  }

  // 充实当日行程（"排满一点 / 多安排两个景点 / 行程太少了"）：必须保留原有站点并只做增补
  if (
    /(?:排(?:得|的)?(?:再|更)?(?:满|多|丰富|充实)|(?:更|再)(?:满|丰富|充实)|多(?:加|排|安排|塞|放)(?:一|几|两|三|\d)?(?:个|家|处|点|些)?|(?:景点|行程|安排)(?:太|有点|有些)少|(?:景点|行程)(?:太|有点|有些)空|不够玩|充实一下|丰富一下|多点(?:景点|内容|玩法))/.test(
      message
    )
  ) {
    actions.add('enrich_day');
  }

  // 换酒店住宿
  if (
    /(?:换(?:一)?家(?:酒店|民宿|客栈|住宿)|(?:酒店|住宿|民宿).*(?:换成|改成|换到)|住到.+附近)/.test(
      message
    )
  ) {
    actions.add('change_hotel');
  }

  // 兜底修改词（如 "把第二天重新安排一下"、"下雨改成室内景点"、"我不吃辣换一下餐厅"）
  if (
    actions.size === 0 &&
    /(?:修改|调整一下|改一下|重新排|重新安排|换一家|换个景点|换个餐厅|改成室内|避开人群|不吃辣|忌口)/.test(
      message
    ) &&
    !/(?:怎么调整穿衣|怎么修改订单|改了什么|改了哪)/.test(message)
  ) {
    actions.add('general_edit');
  }

  return {
    actions: Array.from(actions),
    allowTotalDaysChange,
  };
}

const EXPLAIN_CHANGE_RE =
  /(?:(?:刚才|刚刚|上一轮|上一步|前面).{0,8}(?:改了什么|改了哪|调整了什么|做了什么修改|怎么改的|变了哪)|为什么(?:刚才|这样改|这么改|这么排|这样安排|把.{1,16}排在))/;

const INTERCITY_TRANSPORT_RE =
  /(?:高铁|动车|火车|列车|车次|12306|二等座|一等座|商务座|硬座|软座|硬卧|软卧|火车票|高铁票|余票|航班|飞机|机票|直飞|怎么从[\u4e00-\u9fa5]{2,8}(?:去|到|过去)|从[\u4e00-\u9fa5]{2,8}(?:出发|坐车|坐高铁|坐火车|过去).{0,10}(?:多久|多少钱|哪趟|怎么去|有车吗))/i;

const PURE_QA_SIGNAL_RE =
  /(?:穿什么|穿搭|衣服|外套|羽绒服|带伞|雨具|冷不冷|热不热|气温|温度|天气|防晒|预算|多少钱|总费用|花费|门票怎么约|怎么预约|公众号|几点开门|几点关门|营业时间|开放时间|闭馆|好玩吗|值得去吗|有什么看点|有什么特色|必吃|特产|伴手礼|注意事项|避坑|行李|充电宝|身份证)/;

const NON_CITY_STOPWORDS = new Set([
  '哪里',
  '哪儿',
  '这里',
  '那里',
  '酒店',
  '机场',
  '车站',
  '高铁站',
  '火车站',
  '早上',
  '下午',
  '晚上',
  '今天',
  '明天',
  '怎么',
  '如何',
]);

export function extractOriginCityFromMessage(
  message: string,
  destinationCity: string
): string | undefined {
  const destCore = destinationCity.replace(/[市县区州]$/, '').trim();
  const patterns = [
    /从\s*([\u4e00-\u9fa5]{2,7}?)\s*(?:出发|过去|坐高铁|坐动车|坐火车|飞|去|到|前往|来)/,
    /([\u4e00-\u9fa5]{2,7}?)\s*(?:到|去|飞|至)\s*[\u4e00-\u9fa5]{2,7}?\s*(?:的)?(?:高铁|动车|火车|列车|车次|机票|航班)/,
  ];

  for (const re of patterns) {
    const m = re.exec(message);
    if (!m?.[1]) continue;
    const cand = m[1].replace(/(?:省|市)$/, '').trim();
    if (
      cand.length >= 2 &&
      !NON_CITY_STOPWORDS.has(cand) &&
      cand !== destCore &&
      !destinationCity.includes(cand)
    ) {
      return cand;
    }
  }
  return undefined;
}

/**
 * 轻量确定性意图 + 槽位路由器（0 额外 LLM 轮次，彻底避免 14B 模型多一轮分类延迟）：
 * - Tier 0: 越狱/套词/非旅行任务 -> `guardrail_blocked`
 * - Tier 1 (只读无工具): `explain_change` | `intercity_transport` | `answer_trip_qa`
 * - Tier 2 (受控带工具写操作): `edit_itinerary`（携带细分动作槽位与 `lockedTargetDays` 锁天约束）
 */
export function routeChatSkill(params: {
  message: string;
  plan: TripPlan;
  activeDayIndex?: number;
  selectedStopId?: string;
}): SkillRouteDecision {
  const { message, plan, activeDayIndex, selectedStopId } = params;
  const trimmed = (message || '').trim();
  const totalDays = Math.max(1, plan.days.length || plan.travel_days || 1);

  // 1. Tier 0 前置安全与职责边界拦截
  const guard = checkInputGuardrail(trimmed, plan.city);
  if (guard.blocked) {
    return {
      skill: 'guardrail_blocked',
      lockedTargetDays: null,
      allowTotalDaysChange: false,
      editActions: [],
      blockedReply: guard.safeReply,
      blockedReason: guard.reason,
    };
  }

  const explicitDays = extractExplicitDayNumbers(trimmed, totalDays);
  const { actions: editActions, allowTotalDaysChange } = detectEditActions(trimmed);
  const hasExplicitEdit = editActions.length > 0;

  // 若用户在地图选中了某个站点并说“把这个景点删掉/换掉”，自动把该站点所在天纳入聚焦提示
  let selectedStopDay: number | undefined;
  if (selectedStopId) {
    const ownerDay = plan.days.find((d) =>
      d.stops.some((s) => s.id === selectedStopId)
    );
    if (ownerDay) selectedStopDay = ownerDay.day_index;
  }
  const focusDayHint =
    explicitDays[0] ?? selectedStopDay ?? activeDayIndex;

  // 2. 解释刚才的变更（无新修改动作时）
  if (!hasExplicitEdit && EXPLAIN_CHANGE_RE.test(trimmed)) {
    return {
      skill: 'explain_change',
      lockedTargetDays: null,
      focusDayHint,
      allowTotalDaysChange: false,
      editActions: [],
    };
  }

  // 3. 跨城高铁 / 火车 / 大交通咨询（不混入市内每日站点修改）
  if (
    INTERCITY_TRANSPORT_RE.test(trimmed) &&
    !editActions.some((a) =>
      ['add_stop', 'remove_stop', 'replace_stop', 'reorder_stops', 'resize_days'].includes(a)
    )
  ) {
    const inferredOrigin =
      extractOriginCityFromMessage(trimmed, plan.city) || plan.origin_city;
    return {
      skill: 'intercity_transport',
      lockedTargetDays: null,
      focusDayHint,
      allowTotalDaysChange: false,
      editActions: [],
      inferredOriginCity: inferredOrigin,
    };
  }

  // 4. 明确修改意图 -> 进入受控 edit_itinerary，并锁定用户显式点名的天数
  if (hasExplicitEdit) {
    let lockedTargetDays: number[] | null = null;
    if (!allowTotalDaysChange) {
      if (explicitDays.length > 0) {
        lockedTargetDays = explicitDays;
      } else if (
        selectedStopDay !== undefined &&
        /(?:这个景点|这家店|这一站|当前站点|选中)/.test(trimmed)
      ) {
        lockedTargetDays = [selectedStopDay];
      }
    }

    return {
      skill: 'edit_itinerary',
      lockedTargetDays,
      focusDayHint,
      allowTotalDaysChange,
      editActions,
    };
  }

  // 5. 纯行程咨询问答（天气穿衣 / 预算明细 / 门票预约 / 营业时间 / 景点背景）：彻底摘除 tools 与候选点库
  if (
    PURE_QA_SIGNAL_RE.test(trimmed) ||
    /[？?]|(?:吗|呢|怎么|多少|哪|什么|有没有|是不是|需不需要|几点)/.test(trimmed)
  ) {
    return {
      skill: 'answer_trip_qa',
      lockedTargetDays: null,
      focusDayHint,
      allowTotalDaysChange: false,
      editActions: [],
    };
  }

  // 6. 模糊诉求兜底：若只是简短感受或通用询问默认走轻量只读 QA，只有带调整暗示才进 edit_itinerary
  return {
    skill: 'answer_trip_qa',
    lockedTargetDays: null,
    focusDayHint,
    allowTotalDaysChange: false,
    editActions: [],
  };
}
