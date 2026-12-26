import type { TripPlan } from '../../../../shared/protocol.ts';
import type { LlmChatMessage } from '../../services/llmClient.ts';
import { sanitizeUntrustedPoiText } from '../guardrails.ts';
import { buildXingjiBasePrompt } from '../prompts/basePrompt.ts';
import type { EditActionKind, SkillRouteDecision } from '../skillRouter.ts';

export const EDIT_ITINERARY_SKILL_SPEC = {
  id: 'edit_itinerary',
  /** 仅开放补充搜点与提交行程变更两个白名单工具 */
  allowedTools: ['search_more_places', 'submit_trip_plan'] as const,
} as const;

const ACTION_PLAYBOOK_NOTES: Record<EditActionKind, string> = {
  add_stop:
    '【新增地点步骤】若该地点不在当前 keep_* 列表中，先调 1 次 search_more_places（优先传当天邻近站点的 around_ref_id 搜顺路 5km 点位）获取 ref_*，再将该站按顺路时间穿插进目标天并调用 submit_trip_plan。',
  remove_stop:
    '【删除地点步骤】无需调用搜索工具！直接从目标天的 stops 列表中移除对应 keep_* 站点，保留当天其余 keep_* 站点并立即调用 submit_trip_plan。',
  replace_stop:
    '【替换地点步骤】先调用 search_more_places 检索用户指定类型的新地点获取 ref_*，在目标天用新 ref_* 替换原站点（保留当天其余未改的 keep_* 站点），立即调用 submit_trip_plan。',
  reorder_stops:
    '【调序步骤】无需搜索新点！直接调整目标天现有 keep_* 站点的先后顺序，立即调用 submit_trip_plan。',
  change_transport:
    '【切换市内交通步骤】无需搜索新点！保持目标天现有 keep_* 站点列表不变，将对应天的 transportation 字段改为目标方式（driving/subway/bus/walking/transit），立即调用 submit_trip_plan。',
  change_pace:
    '【调整节奏强度步骤】若嫌太赶/太累，将目标天精简至 2 个核心景点 + 1~2 顿正餐；若想更紧凑，先调 search_more_places 补充 1~2 个同片区高分点插入，随后调用 submit_trip_plan。',
  enrich_day:
    '【充实当日行程步骤】必须原样保留目标天快照里的全部 keep_* 站点（一个都不能少、顺序可微调），再调用 search_more_places 补充 1~3 个同片区高分景点/餐饮 ref_* 穿插进当天时间轴，最后调用 submit_trip_plan；提交的 stops 数量必须 ≥ 原有站点数。',
  change_hotel:
    '【更换住宿步骤】先调用 search_more_places 检索目标商圈或档次的酒店/民宿获取 ref_*，更新对应天的 hotel_ref_id（保留当天 keep_* 站点列表），立即调用 submit_trip_plan。',
  resize_days:
    '【增减总天数步骤】在 submit_trip_plan 中显式传入新的 total_days，若增加天数请先调 search_more_places 检索新一天的新景点与餐饮 ref_*（切勿与已有天重复）。',
  general_edit:
    '【局部微调步骤】如需新地点先调 search_more_places 获取 ref_*，随后调用 submit_trip_plan 提交发生变动的那几天。',
};

export interface RegisteredDayOutline {
  dayIndex: number;
  fullBlock: string;
  lockedOneLiner: string;
}

/**
 * 构建按目标天精准裁剪的行程快照：
 * - 若路由层已锁定 `lockedTargetDays`（如仅改第 2 天），则只展开第 2 天的 `keep_*` 站点明细，
 *   其余未授权天数压缩为 1 行只读摘要（不暴露其 `keep_*` ID），既省去 14 天长行程 70% 输入 Token，又从源头阻断跨天误改！
 */
export function formatScopedPlanForEdit(
  outlines: RegisteredDayOutline[],
  decision: SkillRouteDecision
): string {
  const locked =
    !decision.allowTotalDaysChange &&
    decision.lockedTargetDays &&
    decision.lockedTargetDays.length > 0
      ? new Set(decision.lockedTargetDays)
      : null;

  return outlines
    .map((o) => {
      if (!locked || locked.has(o.dayIndex)) {
        return o.fullBlock;
      }
      return o.lockedOneLiner;
    })
    .join('\n\n');
}

export function buildEditItineraryMessages(params: {
  plan: TripPlan;
  outlines: RegisteredDayOutline[];
  decision: SkillRouteDecision;
  message: string;
  history: LlmChatMessage[];
  selectedStopId?: string;
}): LlmChatMessage[] {
  const { plan, outlines, decision, message, history, selectedStopId } = params;

  const base = buildXingjiBasePrompt({
    skillRoleSummary:
      '当前执行【日程局部编辑（edit_itinerary）】写操作技能：在严守高德真实候选 ID（ref_* / keep_*）的前提下，完成指定日程调整并提交结构化变更。',
    hasExternalDataFence: true,
  });

  const actionNotes = (
    decision.editActions.length > 0 ? decision.editActions : (['general_edit'] as const)
  )
    .map((act) => ACTION_PLAYBOOK_NOTES[act])
    .join('\n');

  const dayLockRule =
    !decision.allowTotalDaysChange &&
    decision.lockedTargetDays &&
    decision.lockedTargetDays.length > 0
      ? `【代码级锁天约束（强制）】本次指令仅允许修改第 ${decision.lockedTargetDays.join('、')} 天！submit_trip_plan 的 days 数组中只允许传入 day_index 为 [${decision.lockedTargetDays.join(', ')}] 的日程，其余天数系统已物理锁定原样保留，严禁提交其他天！`
      : `【增量提交规则】submit_trip_plan 的 days 数组中只需传入本次实际发生修改的那几天（未修改的其他天无需重复传，系统会自动 100% 原样保留）；被修改天内部未变动的原有站点必须保留其 keep_* 短 ID。`;

  const skillRules = `【edit_itinerary 执行规范】
${actionNotes}
${dayLockRule}
【不可静默删点（强制）】除非用户明确要求删除/精简某天，任何修改后目标天的站点数量都不得少于原行程；快照中的 keep_* 站点必须原样保留，绝不能用一个或少数几个新站点整体替换整天日程。
【工具与输出硬契约】
1. 所有站点与酒店的 ref_id 必须来自下方快照中的 keep_* 或 search_more_places 返回的 ref_*，严禁自造 ID 或手写经纬度。
2. submit_trip_plan 必填字段：reply（给用户的简明中文修改说明，用真实地点名，禁出现 ref_*/keep_*） + days[{ day_index, description, transportation?, hotel_ref_id?, stops[{ ref_id, kind("attraction"|"meal"), meal_type?, visit_duration, cost, description }] }]。
3. 严禁在普通文本回复中直接手写 JSON 或 \`\`\`json 代码块，所有行程改动必须通过调用 submit_trip_plan 完成！`;

  const focusParts = [
    decision.focusDayHint ? `当前聚焦日程：Day ${decision.focusDayHint}` : '',
    selectedStopId ? `当前地图选中节点：${sanitizeUntrustedPoiText(selectedStopId, 32)}` : '',
  ].filter(Boolean);

  const scopedSnapshot = formatScopedPlanForEdit(outlines, decision);

  return [
    { role: 'system', content: `${base}\n\n${skillRules}` },
    ...history,
    {
      role: 'user',
      content: `<trip_snapshot city="${sanitizeUntrustedPoiText(plan.city, 24)}" total_days="${plan.days.length}">\n${scopedSnapshot}\n</trip_snapshot>\n${
        focusParts.length > 0 ? `【焦点上下文】${focusParts.join('；')}\n` : ''
      }\n【用户修改指令】${message}`,
    },
  ];
}
