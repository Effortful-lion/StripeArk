import type { TripPlan } from '../../../../shared/protocol.ts';
import type { LlmChatMessage } from '../../services/llmClient.ts';
import { buildXingjiBasePrompt } from '../prompts/basePrompt.ts';
import { formatReadOnlyPlanSnapshot } from './answerQaSkill.ts';

export const EXPLAIN_CHANGE_SKILL_SPEC = {
  id: 'explain_change',
  allowedTools: [] as const,
} as const;

export function buildExplainChangeMessages(params: {
  plan: TripPlan;
  message: string;
  history: LlmChatMessage[];
}): LlmChatMessage[] {
  const { plan, message, history } = params;

  const base = buildXingjiBasePrompt({
    skillRoleSummary:
      '当前执行【行程编排与变更解释（explain_change）】只读技能：结合最近对话记录与当前行程快照，清晰解释刚才改了哪里或为什么这样排布顺序，不改动当前行程。',
    hasExternalDataFence: true,
  });

  const skillRules = `【explain_change 执行规范】
1. 对照最近一轮历史消息与下方最新行程快照，先用 1~2 句话直接点明修改了哪一天、哪些站点/交通/预算发生了变化；若用户问的是排布原因，从同片区顺路少折返、场馆闭馆时间窗（如博物馆排上午、夜景排傍晚）与用餐节奏三个真实维度说明。
2. 若历史对话中尚未发生过修改，如实告知当前尚未做过变更并简述现有日程亮点。
3. 严禁输出 JSON 或编造快照中不存在的变更。`;

  return [
    { role: 'system', content: `${base}\n\n${skillRules}` },
    ...history,
    {
      role: 'user',
      content: `<trip_snapshot>\n${formatReadOnlyPlanSnapshot(plan)}\n</trip_snapshot>\n\n【用户追问】${message}`,
    },
  ];
}
