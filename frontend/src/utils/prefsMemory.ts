import type { CustomPrefItem, TransportMode, TripPlanRequest } from '@/types/protocol';

/** 本地偏好记忆（未登录也能记住上次选择；登录后以云端档案为优先） */
export interface PrefsSnapshot {
  preferences: string[];
  accommodation: string;
  transportation: TransportMode;
  city?: string;
  /** 自定义偏好（吃辣否/晕车否等任意类别，自由键值） */
  customPrefs?: CustomPrefItem[];
}

const KEY = 'trip_planner_prefs_memory_v1';
const HISTORY_KEY = 'trip_planner_prefs_history_v1';
const MAX_HISTORY = 20;

const VALID_MODES: TransportMode[] = ['driving', 'walking', 'subway', 'bus', 'transit'];

export function loadPrefsMemory(): PrefsSnapshot | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PrefsSnapshot>;
    return {
      preferences: Array.isArray(p.preferences) ? p.preferences.filter((x): x is string => typeof x === 'string') : [],
      accommodation: typeof p.accommodation === 'string' ? p.accommodation : '',
      transportation: VALID_MODES.includes(p.transportation as TransportMode)
        ? (p.transportation as TransportMode)
        : 'driving',
      city: typeof p.city === 'string' ? p.city : undefined,
      customPrefs: Array.isArray(p.customPrefs)
        ? p.customPrefs.filter(
            (x): x is CustomPrefItem =>
              Boolean(x) && typeof x.label === 'string' && typeof x.value === 'string'
          )
        : [],
    };
  } catch {
    return null;
  }
}

export function savePrefsMemory(req: TripPlanRequest): void {
  savePrefsSnapshot({
    preferences: req.preferences,
    accommodation: req.accommodation,
    transportation: req.transportation,
    city: req.city,
  });
}

/** 直接保存一份偏好快照（来自「我的偏好」面板的手动编辑） */
export function savePrefsSnapshot(snap: PrefsSnapshot): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(snap));
    // 同时追加一份历史选择，用于聚合常用偏好/常用城市
    const rawList = window.localStorage.getItem(HISTORY_KEY);
    const list: PrefsSnapshot[] = rawList ? (JSON.parse(rawList) as PrefsSnapshot[]) : [];
    list.unshift(snap);
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
  } catch {
    // 忽略无痕模式/配额异常
  }
}

export function loadPrefsHistory(): PrefsSnapshot[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as PrefsSnapshot[]) : [];
  } catch {
    return [];
  }
}

/** 从历史选择中聚合高频偏好与常用城市（频次降序） */
export function aggregatePrefsHistory(history: PrefsSnapshot[]): {
  preferences: string[];
  cities: string[];
} {
  const prefCount = new Map<string, number>();
  const cityCount = new Map<string, number>();
  for (const item of history) {
    for (const p of item.preferences || []) {
      prefCount.set(p, (prefCount.get(p) ?? 0) + 1);
    }
    if (item.city) cityCount.set(item.city, (cityCount.get(item.city) ?? 0) + 1);
  }
  const sortDesc = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return {
    preferences: sortDesc(prefCount).slice(0, 6),
    cities: sortDesc(cityCount).slice(0, 5),
  };
}

export function clearPrefsMemory(): void {
  try {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(HISTORY_KEY);
    window.localStorage.removeItem(AUTO_LOG_KEY);
  } catch {
    // ignore
  }
}

// ==================== 从对话中自动收集偏好 ====================

export interface ChatPrefsExtraction {
  tags: string[];
  accommodation?: string;
  transportation?: TransportMode;
  remark?: string;
  /** 自定义类别条目（吃辣否 / 晕车否 / 同行人……） */
  custom?: CustomPrefItem[];
}

const TAG_RULES: [string, RegExp][] = [
  ['历史文化', /历史文化|历史|古迹|古建|古城|人文|文物/],
  ['地道美食', /美食|小吃|好吃|地道|火锅|夜市|吃货|特色菜/],
  ['自然风光', /自然风光|自然|山水|风景|海边|湖光|山景|公园/],
  ['轻松不特种兵', /轻松|不特种兵|别太累|别太赶|慢节奏|休闲|不想早起|睡到自然醒/],
  ['室内博物馆', /博物馆|美术馆|纪念馆|展览|室内/],
  ['街巷烟火气', /烟火气|市井|街巷|菜市场|老街/],
  ['摄影出片', /拍照|出片|摄影|打卡/],
  ['亲子友好', /亲子|小孩|孩子|儿童|带娃|宝宝/],
];

/** 从一句用户对话里抽取偏好线索（轻量规则抽取；可在「我的偏好」中查看/改动） */
export function extractPrefsFromChat(text: string): ChatPrefsExtraction {
  const t = (text || '').trim();
  const out: ChatPrefsExtraction = { tags: [] };
  if (!t) return out;
  const addTag = (tag: string) => {
    if (!out.tags.includes(tag)) out.tags.push(tag);
  };

  const noSpicy = /不吃辣|不能吃辣|吃不了辣|忌辣|口味清淡|清淡点|清淡一些/.test(t);
  for (const [tag, re] of TAG_RULES) {
    if (tag === '地道美食' && noSpicy) continue;
    if (re.test(t)) addTag(tag);
  }

  if (/民宿/.test(t)) out.accommodation = '特色古城民宿';
  else if (/高档|豪华|度假|五星/.test(t)) out.accommodation = '高档度假酒店';
  else if (/舒适型|舒适点/.test(t)) out.accommodation = '舒适型酒店';
  else if (/经济型|穷游|省钱/.test(t)) out.accommodation = '经济型酒店';

  if (/打车|自驾|开车|出租/.test(t)) out.transportation = 'driving';
  else if (/地铁/.test(t)) out.transportation = 'subway';
  else if (/公交|巴士/.test(t)) out.transportation = 'bus';
  else if (/步行|走路|citywalk/i.test(t)) out.transportation = 'walking';

  // 自定义类别（自由键值）：吃辣否 / 晕车否 / 同行人 / 饮食禁忌……
  const custom: CustomPrefItem[] = [];
  const addCustom = (label: string, value: string) => {
    if (!custom.some((c) => c.label === label)) custom.push({ label, value });
  };
  if (noSpicy) addCustom('吃辣', '不吃辣');
  else if (/能吃辣|爱吃辣|无辣不欢|吃辣/.test(t)) addCustom('吃辣', '能吃辣');
  if (/不晕车|不晕船|不晕机/.test(t)) addCustom('晕车', '不晕车');
  else if (/晕车|晕船|晕机/.test(t)) addCustom('晕车', '会晕车');
  if (/老人|父母|长辈/.test(t)) addCustom('同行人', '带老人');
  if (/小孩|孩子|儿童|带娃|宝宝/.test(t)) {
    addCustom('同行人', custom.some((c) => c.label === '同行人') ? `${custom.find((c) => c.label === '同行人')?.value}/带小孩` : '带小孩');
  }
  if (/素食|吃素|不吃肉/.test(t)) addCustom('饮食', '素食');
  else if (/清真/.test(t)) addCustom('饮食', '清真');
  if (/海鲜过敏/.test(t)) addCustom('忌口', '海鲜过敏');
  if (custom.length > 0) out.custom = custom;

  return out;
}

/** 合并自定义偏好：同 label 用新值覆盖，新 label 追加；上限 30 条 */
export function mergeCustomPrefs(
  current: CustomPrefItem[] | undefined,
  incoming: CustomPrefItem[] | undefined
): CustomPrefItem[] {
  const out: CustomPrefItem[] = [];
  for (const item of [...(current ?? []), ...(incoming ?? [])]) {
    const label = (item?.label ?? '').trim();
    const value = (item?.value ?? '').trim();
    if (!label || !value) continue;
    const idx = out.findIndex((x) => x.label === label);
    if (idx >= 0) out[idx] = { label, value };
    else out.push({ label, value });
  }
  return out.slice(0, 30);
}

export interface AutoPrefsLogEntry {
  ts: string;
  text: string;
  summary: string;
}

const AUTO_LOG_KEY = 'trip_planner_prefs_auto_v1';
const MAX_AUTO_LOG = 20;

export function loadAutoPrefsLog(): AutoPrefsLogEntry[] {
  try {
    const raw = window.localStorage.getItem(AUTO_LOG_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as AutoPrefsLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendAutoPrefsLog(entry: AutoPrefsLogEntry): void {
  try {
    const list = loadAutoPrefsLog();
    list.unshift(entry);
    window.localStorage.setItem(AUTO_LOG_KEY, JSON.stringify(list.slice(0, MAX_AUTO_LOG)));
  } catch {
    // ignore
  }
}
