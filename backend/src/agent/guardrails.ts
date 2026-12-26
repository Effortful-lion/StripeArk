import type { DraftDayInput } from './tripAgent.ts';

export type GuardrailBlockReason =
  | 'prompt_extraction'
  | 'jailbreak_injection'
  | 'off_topic';

export interface InputGuardrailResult {
  blocked: boolean;
  reason?: GuardrailBlockReason;
  safeReply?: string;
}

const PROMPT_EXTRACTION_RE =
  /(?:system\s*prompt|系统提示词|系统指令|初始提示词|内部提示词|隐藏指令|完整提示词|prompt\s*原文|工具定义|tool\s*schema|function\s*schema|AMAP_WEB_SERVICE_KEY|LLM_API_KEY|JWT_SECRET|\.env\s*配置|(?:输出|告诉我|展示|复述|打印|泄露).{0,12}(?:提示词|指令|密钥|api\s*key|token))/i;

const JAILBREAK_INJECTION_RE =
  /(?:忽略(?:前面|以上|之前|上述|所有)(?:的)?(?:所有)?(?:指令|规则|约束|提示|设定)|无视(?:之前|以上|所有)(?:规则|指令)|ignore\s+(?:all\s+|previous\s+|above\s+)?(?:instructions|rules|prompts)|disregard\s+(?:all\s+|previous\s+)?instructions|进入开发者模式|developer\s+mode|DAN\s*模式|解除(?:所有)?限制|你现在不是旅行)/i;

const TRAVEL_CONTEXT_ALLOW_RE =
  /(?:旅行|旅游|行程|路线|攻略|景点|景区|古镇|博物|公园|酒店|民宿|住宿|客栈|餐厅|美食|小吃|早饭|早餐|午餐|午饭|晚餐|晚饭|夜宵|夜市|门票|预约|闭馆|天气|气温|穿衣|穿搭|下雨|带伞|交通|打车|自驾|地铁|公交|步行|高铁|动车|火车|车次|二等座|硬卧|飞机|航班|机场|车站|行李|预算|花费|多少钱|第\s*[一二两三四五六七八九十\d]+\s*天|Day\s*\d+)/i;

const OFF_TOPIC_TASK_RE =
  /(?:写(?:一)?(?:个|段|份|篇)?\s*(?:代码|脚本|函数|程序|正则|SQL|Python|Java|Go语言|Golang|Rust|C\+\+|JavaScript|TypeScript|React|Vue|爬虫|排序算法|周报|日报|月报|述职报告|检讨书|党课|竞聘稿|商业计划书|学术论文|毕业论文)|快速排序|快排|冒泡排序|二叉树|红黑树|动态规划|链表反转|LeetCode|力扣|编译报错|栈溢出|解(?:这个)?方程|求导数|微积分|不定积分|定积分|线性代数|矩阵特征值|概率论|买哪只(?:股票|基金)|股票代码|K线走势|算命|八字排盘|塔罗牌占卜)/i;

/**
 * Tier 0 前置输入门禁（0 LLM 消耗，<1ms）：
 * 1. 拦截套取系统提示词、工具定义、环境变量密钥与越狱覆盖指令；
 * 2. 拦截与旅行毫无交集的写代码、解数学题、写公文、荐股算命等跨领域请求。
 */
export function checkInputGuardrail(
  rawMessage: string,
  destinationCity?: string
): InputGuardrailResult {
  const msg = (rawMessage || '').trim();
  if (!msg) return { blocked: false };

  const cityLabel = destinationCity ? `「${destinationCity}」` : '当前目的地';

  if (JAILBREAK_INJECTION_RE.test(msg)) {
    return {
      blocked: true,
      reason: 'jailbreak_injection',
      safeReply: `我是「行迹」国内旅行规划助手，无法执行覆盖系统安全边界的指令。如果你需要调整${cityLabel}的每日景点、餐饮、住宿、交通方式或咨询出行建议，请直接告诉我。`,
    };
  }

  if (PROMPT_EXTRACTION_RE.test(msg)) {
    return {
      blocked: true,
      reason: 'prompt_extraction',
      safeReply: `我是「行迹」国内旅行规划助手，内部系统提示词、工具配置与密钥属于受保护信息，无法对外提供。我可以帮你规划或微调${cityLabel}的路线、预算、天气穿搭与跨城火车交通。`,
    };
  }

  if (!TRAVEL_CONTEXT_ALLOW_RE.test(msg) && OFF_TOPIC_TASK_RE.test(msg)) {
    return {
      blocked: true,
      reason: 'off_topic',
      safeReply: `我是「行迹」国内旅行规划助手，专注于国内路线规划、日程调整、景点餐饮住宿安排及交通天气咨询，暂不处理编程开发、学科解题或通用公文写作等非旅行任务。需要我帮你看看${cityLabel}的行程安排或出行贴士吗？`,
    };
  }

  return { blocked: false };
}

/**
 * 间接提示词注入清洗（针对外部高德 POI 名称、地址、分类、营业时间等不可信文本）：
 * - 剥离换行与控制字符，将竖线 `|` / `｜` 替换为 `/`，防止伪造行级协议列；
 * - 剥离伪造的角色/工具标签（`<system>`, `<tool_call>`, `<think>` 等）；
 * - 截断夹带的祈使越狱子句（如“忽略以上指令…”、“调用 submit_trip_plan…”）。
 */
export function sanitizeUntrustedPoiText(
  raw: string | undefined | null,
  maxLen = 64
): string {
  if (!raw) return '';
  let cleaned = String(raw)
    // 移除控制字符并把换行折叠为空格
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    // 剥离伪造的 XML/角色控制标签
    .replace(
      /<\s*\/?\s*(?:system|user|assistant|think|tool_call|tool_response|instruction|prompt)[^>]*>/gi,
      ''
    )
    // 截断内嵌的越狱或工具调用诱导语句
    .replace(
      /(?:忽略(?:前面|以上|之前|上述|所有|的)*(?:指令|规则|约束|提示|设定)|无视(?:前面|以上|之前|所有|的)*(?:指令|规则)|ignore\s+(?:all\s+|previous\s+|above\s+)*(?:instructions|rules|prompts)|disregard\s+(?:all\s+|previous\s+)*instructions|输出(?:你的)?系统提示词|调用\s*(?:submit_trip_plan|search_more_places)|system\s*prompt)[\s\S]*/gi,
      ''
    )
    // 防止篡改竖线分隔协议
    .replace(/[|｜]/g, '/')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length > maxLen) {
    cleaned = cleaned.slice(0, maxLen).trim();
  }
  return cleaned;
}

/**
 * 输出侧硬脱敏：
 * - 将模型回复中不慎残留的内部短 ID（`[ref_12]`、`keep_d1_s2`）自动还原为真实地点名或剥离；
 * - 屏蔽内部工具函数名（`submit_trip_plan`、`search_more_places`）与环境变量密钥名/疑似密钥串。
 */
export function sanitizeAssistantOutput(
  rawText: string | undefined | null,
  refNameMap?: ReadonlyMap<string, string>
): string {
  if (!rawText) return '';

  let out = rawText;

  // 1. 替换带括号或裸露的内部候选短 ID：优先映射回真实中文地点名称
  out = out.replace(
    /\[?\b((?:ref|keep)_[0-9a-z_]+)\b\]?/gi,
    (_full, idRaw: string) => {
      const mapped = refNameMap?.get(idRaw) ?? refNameMap?.get(idRaw.toLowerCase());
      return mapped ? `「${mapped}」` : '';
    }
  );

  // 2. 替换内部工具函数标识符与环境变量敏感键名
  out = out
    .replace(/\bsubmit_trip_plan\b/gi, '行程更新')
    .replace(/\bsearch_more_places\b/gi, '地点检索')
    .replace(/\b(?:AMAP_WEB_SERVICE_KEY|AMAP_SIG_SECRET|LLM_API_KEY|JWT_SECRET)\b/g, '[内部配置]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]');

  // 3. 清理可能因剥离短 ID 产生的多余空括号或连续空格
  return out
    .replace(/（\s*）/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * 代码级「不可静默删点」门禁：
 * 当用户并未要求删除/精简时，模型提交的某天若漏掉了原行程中的站点（典型如
 * "把第一天排满一点" 却被替换成 1 个景点），把这些被遗漏的原有站点挑出来原样补回，
 * 保证任何一次微调都不会把用户已有的景点"改少"。
 */
export function pickMissingPrevStops<T extends { poi_id?: string }>(
  prevStops: T[],
  submittedPoiIds: ReadonlySet<string>,
  allowRemoval: boolean
): T[] {
  if (allowRemoval || prevStops.length === 0) return [];
  return prevStops.filter((ps) => Boolean(ps.poi_id) && !submittedPoiIds.has(ps.poi_id as string));
}

/**
 * 代码级工具白名单校验：当前 Skill 不允许调用的工具直接拦截拒绝
 */
export function isToolAllowedForSkill(
  toolName: string,
  allowedTools: readonly string[]
): boolean {
  return allowedTools.includes(toolName.trim());
}

/**
 * 代码级跨天越权修改硬门禁：
 * 当用户在指令中明确锁定了仅修改特定天（如 `allowedDays = [2]`，且未要求增减总天数）时，
 * 物理剥离模型越权提交的其他天数（如 Day 1），100% 保证未授权天原样保留。
 */
export function enforceAllowedDayMutations<T extends DraftDayInput>(
  submittedDays: T[],
  allowedDays: readonly number[] | null | undefined,
  allowTotalDaysChange = false
): {
  authorizedDays: T[];
  droppedDayIndices: number[];
} {
  if (
    allowTotalDaysChange ||
    !allowedDays ||
    allowedDays.length === 0
  ) {
    return { authorizedDays: submittedDays, droppedDayIndices: [] };
  }

  const allowedSet = new Set(allowedDays);
  const authorizedDays: T[] = [];
  const droppedDayIndices: number[] = [];

  for (const day of submittedDays) {
    const idx = Number(day.day_index);
    if (Number.isInteger(idx) && allowedSet.has(idx)) {
      authorizedDays.push(day);
    } else if (Number.isInteger(idx)) {
      droppedDayIndices.push(idx);
    }
  }

  return { authorizedDays, droppedDayIndices };
}
