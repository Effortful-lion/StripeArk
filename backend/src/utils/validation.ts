import { z } from 'zod';
import { BackendError } from './httpServer.ts';

/**
 * 接口入参运行时校验（zod）。
 * 协议里的 TypeScript interface 只在编译期存在，外部 JSON 进入后端后一律先经过这里，
 * 校验通过的值才交给业务逻辑，避免字段类型错乱直接打进 Agent/数据库。
 */

const transportModeSchema = z.enum(['driving', 'walking', 'subway', 'bus', 'transit']);
const mealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);
const stopKindSchema = z.enum(['attraction', 'meal']);
const routeStepKindSchema = z.enum(['walk', 'subway', 'bus', 'railway', 'driving']);

function isValidCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const dateSchema = z
  .string()
  .trim()
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && isValidCalendarDate(v), {
    message: '日期格式须为 YYYY-MM-DD 且是真实存在的日期',
  });

const locationSchema = z
  .object({
    lng: z.number().finite().min(-180, '经度须在 -180~180').max(180, '经度须在 -180~180'),
    lat: z.number().finite().min(-90, '纬度须在 -90~90').max(90, '纬度须在 -90~90'),
  })
  .passthrough();

const routeTransferStepSchema = z
  .object({
    kind: routeStepKindSchema,
    label: z.string().max(200),
    from_stop: z.string().max(200).optional(),
    to_stop: z.string().max(200).optional(),
    stop_count: z.number().finite().optional(),
    distance: z.number().finite().nonnegative().optional(),
    duration: z.number().finite().nonnegative().optional(),
  })
  .passthrough();

const routeSegmentSchema = z
  .object({
    from_index: z.number().int().nonnegative(),
    to_index: z.number().int().nonnegative(),
    mode: transportModeSchema,
    distance: z.number().finite().nonnegative(),
    duration: z.number().finite().nonnegative(),
    instruction: z.string().max(2000).optional(),
    steps: z.array(routeTransferStepSchema).max(200).optional(),
    fallback_reason: z.string().max(500).optional(),
    is_straight_fallback: z.boolean().optional(),
    path: z.array(locationSchema).max(20000),
  })
  .passthrough();

const stopItemSchema = z
  .object({
    id: z.string().min(1).max(120),
    poi_id: z.string().max(120),
    kind: stopKindSchema,
    meal_type: mealTypeSchema.optional(),
    name: z.string().min(1).max(200),
    address: z.string().max(500),
    location: locationSchema,
    start_time: z.string().max(20).optional(),
    visit_duration: z.number().finite().nonnegative().max(100000),
    cost: z.number().finite().nonnegative(),
    rating: z.number().finite().optional(),
    image_url: z.string().max(2000).optional(),
    description: z.string().max(20000),
  })
  .passthrough();

const hotelInfoSchema = z
  .object({
    poi_id: z.string().max(120).optional(),
    name: z.string().min(1).max(200),
    address: z.string().max(500),
    location: locationSchema,
    price_per_night: z.number().finite().nonnegative(),
    rating: z.number().finite().optional(),
    image_url: z.string().max(2000).optional(),
    type: z.string().max(100),
  })
  .passthrough();

const dayPlanSchema = z
  .object({
    day_index: z.number().int().positive().max(60),
    date: z.string().min(1).max(40),
    description: z.string().max(20000),
    transportation: transportModeSchema,
    hotel: hotelInfoSchema.nullish(),
    stops: z.array(stopItemSchema).max(40),
    route_segments: z.array(routeSegmentSchema).max(60),
  })
  .passthrough();

const weatherInfoSchema = z
  .object({
    date: z.string().min(1).max(40),
    day_weather: z.string().max(60),
    night_weather: z.string().max(60),
    day_temp: z.number().finite(),
    night_temp: z.number().finite(),
    wind_direction: z.string().max(60),
    wind_power: z.string().max(60),
  })
  .passthrough();

const budgetSchema = z
  .object({
    total_attractions: z.number().finite().nonnegative(),
    total_hotels: z.number().finite().nonnegative(),
    total_meals: z.number().finite().nonnegative(),
    total_transportation: z.number().finite().nonnegative(),
    total: z.number().finite().nonnegative(),
  })
  .passthrough();

export const tripPlanSchema = z
  .object({
    plan_id: z.string().min(1).max(120),
    city: z.string().min(1).max(80),
    start_date: z.string().min(1).max(40),
    end_date: z.string().min(1).max(40),
    travel_days: z.number().int().min(1).max(60),
    days: z.array(dayPlanSchema).min(1).max(30),
    weather_info: z.array(weatherInfoSchema).max(60),
    overall_suggestions: z.string().max(60000),
    budget: budgetSchema,
    updated_at: z.string().min(1).max(60),
    unassigned_stops: z.array(stopItemSchema).max(60).optional(),
    trip_notes: z.string().max(10000).optional(),
  })
  .passthrough();

const tripPaceSchema = z.enum(['relaxed', 'balanced', 'intensive']);

export const tripPlanRequestSchema = z
  .object({
    city: z.string().trim().min(1, '目的地不能为空').max(80, '目的地过长'),
    start_date: dateSchema,
    end_date: dateSchema,
    travel_days: z.number().int('出行天数须为整数').min(1, '出行天数须为 1–14 天').max(14, '出行天数须为 1–14 天'),
    transportation: transportModeSchema,
    accommodation: z.string().trim().max(80).default(''),
    preferences: z.array(z.string().trim().max(40)).max(20).default([]),
    free_text_input: z.string().max(2000, '额外要求最多 2000 字').optional(),
    pace: tripPaceSchema.optional(),
    origin_city: z.string().trim().max(80, '出发城市名称过长').optional(),
  })
  .superRefine((val, ctx) => {
    if (val.end_date < val.start_date) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_date'], message: '结束日期不能早于开始日期' });
    }
  });

export const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(8000),
});

export const tripChatRequestSchema = z.object({
  message: z.string().trim().min(1, '对话内容不能为空').max(2000, '单条指令最多 2000 字'),
  trip_plan: tripPlanSchema,
  history: z.array(chatMessageSchema).max(60).default([]),
  active_day_index: z.number().int().positive().max(60).optional(),
  selected_stop_id: z.string().max(120).optional(),
});

export const routeCalcRequestSchema = z.object({
  city: z.string().trim().min(1, 'city 不能为空').max(80),
  mode: transportModeSchema,
  points: z.array(locationSchema).min(1, '至少需要 1 个坐标点').max(30, '单次最多 30 个坐标点'),
});

const QQ_EMAIL_MESSAGE = '仅支持 QQ 邮箱注册（如 123456@qq.com）';

export const qqEmailSchema = z
  .string({ required_error: QQ_EMAIL_MESSAGE, invalid_type_error: QQ_EMAIL_MESSAGE })
  .trim()
  .toLowerCase()
  .max(254, QQ_EMAIL_MESSAGE)
  .regex(/^[a-z0-9._%+-]+@qq\.com$/i, QQ_EMAIL_MESSAGE);

export const authSendCodeRequestSchema = z.object({
  email: qqEmailSchema,
});

export const authRegisterRequestSchema = z.object({
  email: qqEmailSchema,
  password: z.string().min(6, '密码长度须为 6–128 位').max(128, '密码长度须为 6–128 位'),
  code: z
    .string({ required_error: '请输入 6 位数字验证码', invalid_type_error: '请输入 6 位数字验证码' })
    .trim()
    .regex(/^\d{6}$/, '请输入 6 位数字验证码'),
});

export const authLoginRequestSchema = z.object({
  email: z.string().trim().min(1, '邮箱不能为空').max(254),
  password: z.string().min(1, '密码不能为空').max(128),
});

const customPrefSchema = z.object({
  label: z.string().trim().min(1, '自定义偏好的类别不能为空').max(40),
  value: z.string().trim().max(200),
});

export const profileUpdateSchema = z.object({
  preferences: z.array(z.string().trim().max(40)).max(30).optional(),
  accommodation: z.string().trim().max(80).optional(),
  transportation: transportModeSchema.optional(),
  favorite_cities: z.array(z.string().trim().max(40)).max(20).optional(),
  companion_note: z.string().max(500).optional(),
  custom_prefs: z.array(customPrefSchema).max(50).optional(),
});

export const tripSaveRequestSchema = z.object({
  plan: tripPlanSchema,
  title: z.string().trim().max(100).optional(),
});

export const shareCreateRequestSchema = z.object({
  plan: tripPlanSchema,
});

/**
 * 校验请求体，失败时抛出带中文可读信息的 BackendError（HTTP 400）。
 * 只取校验后的值，zod 默认会剔除 schema 中未声明的字段（passthrough 的行程域对象除外）。
 */
export function parseBody<T>(schema: z.ZodTypeAny, raw: unknown, label = '请求体'): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue.path.length > 0 ? issue.path.join('.') : label;
    throw new BackendError('INVALID_PARAMS', `参数校验失败：${path} ${issue.message}`, 400);
  }
  return result.data as T;
}
