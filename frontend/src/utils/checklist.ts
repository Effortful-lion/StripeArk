import type { TripPlan } from '@/types/protocol';

/** 行前清单：按行程内容 + 天气 + 用户偏好（同行人/晕车等）自动生成，勾选状态按 plan_id 本地持久化 */

export interface ChecklistItem {
  id: string;
  group: string;
  label: string;
}

export interface ChecklistHints {
  companionNote?: string;
  customPrefs?: { label: string; value: string }[];
}

const CHECK_KEY = 'trip_planner_checklist_v1';

export function loadChecklistChecks(planId: string): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(CHECK_KEY);
    if (!raw) return {};
    const all = JSON.parse(raw) as Record<string, Record<string, boolean>>;
    return all[planId] ?? {};
  } catch {
    return {};
  }
}

export function saveChecklistChecks(planId: string, checks: Record<string, boolean>): void {
  try {
    const raw = window.localStorage.getItem(CHECK_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, Record<string, boolean>>) : {};
    all[planId] = checks;
    window.localStorage.setItem(CHECK_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

export function generateChecklist(plan: TripPlan, hints: ChecklistHints = {}): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const add = (id: string, group: string, label: string) => {
    if (!items.some((i) => i.id === id)) items.push({ id, group, label });
  };

  const allStops = plan.days.flatMap((d) => d.stops ?? []);
  const allText = allStops.map((s) => s.name).join(' ');
  const hasMuseum = /博物馆|纪念馆|博物院/.test(allText);
  const hasHotel = plan.days.some((d) => Boolean(d.hotel));
  const modes = plan.days.map((d) => d.transportation);
  const mayDrive = modes.includes('driving');

  const weather = plan.weather_info ?? [];
  const temps = weather
    .flatMap((w) => [w.day_temp, w.night_temp])
    .filter((n): n is number => Number.isFinite(n));
  const minT = temps.length ? Math.min(...temps) : null;
  const maxT = temps.length ? Math.max(...temps) : null;
  const anyRain = weather.some((w) => /雨|雪|雷/.test(`${w.day_weather || ''}${w.night_weather || ''}`));

  const note = `${hints.companionNote || ''} ${(hints.customPrefs ?? [])
    .map((c) => `${c.label} ${c.value}`)
    .join(' ')}`;
  const hasElder = /老人|父母|长辈|老年/.test(note);
  const hasKid = /小孩|孩子|儿童|带娃|宝宝|亲子/.test(note);
  const motionSick = /晕车|晕船|晕机/.test(note) && !/不晕车|不晕船|不晕机/.test(note);

  // 证件
  add('id-card', '证件与票据', '身份证（必带）');
  if (hasElder) add('senior-card', '证件与票据', '老年证/身份证（景区优惠）');
  else add('discount-card', '证件与票据', '学生证/教师证/医护证等优惠证件（如有）');
  if (mayDrive) add('driver-license', '证件与票据', '驾驶证（自驾/租车用）');
  if (hasHotel) add('hotel-booking', '证件与票据', '酒店订单/预订确认');
  if (hasMuseum) add('museum-booking', '证件与票据', '博物馆/纪念馆提前预约（公众号）');

  // 电子设备
  add('phone-charger', '电子设备', '手机充电器 + 数据线');
  add('power-bank', '电子设备', '充电宝（≤100Wh 可随身携带）');
  add('earphones', '电子设备', '耳机（路上用）');

  // 衣物与日用品
  add('walk-shoes', '衣物与日用', '舒适步行鞋');
  if (minT != null && minT < 10) add('warm-coat', '衣物与日用', `保暖外套/羽绒服（最低约 ${minT}℃）`);
  if (maxT != null && maxT >= 24) add('light-clothes', '衣物与日用', '轻薄透气衣物');
  if (anyRain) add('umbrella', '衣物与日用', '雨伞/雨衣（行程期间有雨）');
  add('tissue', '衣物与日用', '纸巾/湿纸巾');
  add('water-bottle', '衣物与日用', '水杯/饮用水');

  // 药品
  add('common-medicine', '药品与健康', '常用药：肠胃药、感冒药、创可贴');
  if (motionSick) add('motion-sickness', '药品与健康', '晕车药（你登记过会晕车）');
  if (hasElder) add('elder-medicine', '药品与健康', '老人日常用药（按需）');
  if (hasKid) add('kid-supplies', '药品与健康', '儿童用品：零食、湿巾、退烧贴等');

  // 其他
  add('cash', '其他', '少量现金（部分小店/摆渡车）');
  add('mask', '其他', '口罩/防晒用品（按需）');

  return items;
}
