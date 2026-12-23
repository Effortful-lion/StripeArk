import { describe, expect, it } from 'vitest';
import { BackendError } from '../httpServer.ts';
import {
  authRegisterRequestSchema,
  parseBody,
  profileUpdateSchema,
  routeCalcRequestSchema,
  tripChatRequestSchema,
  tripPlanRequestSchema,
  tripSaveRequestSchema,
} from '../validation.ts';
import { makeTestPlan } from './fixture.ts';

const validPlanReq = {
  city: '成都',
  start_date: '2026-12-25',
  end_date: '2026-12-26',
  travel_days: 2,
  transportation: 'transit',
  accommodation: '舒适型酒店',
  preferences: ['历史文化'],
};

function firstIssue(fn: () => unknown): BackendError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(BackendError);
    return err as BackendError;
  }
  throw new Error('预期校验失败，但实际通过了');
}

describe('行程生成请求校验', () => {
  it('合法请求通过，并去掉首尾空白', () => {
    const parsed = parseBody<typeof validPlanReq>(tripPlanRequestSchema, {
      ...validPlanReq,
      city: '  成都  ',
    });
    expect(parsed.city).toBe('成都');
  });

  it('缺少城市 / 天数越界 / 非法交通方式 / 日期倒置都被拒绝', () => {
    const e1 = firstIssue(() => parseBody(tripPlanRequestSchema, { ...validPlanReq, city: '   ' }));
    expect(e1.code).toBe('INVALID_PARAMS');
    expect(e1.httpStatus).toBe(400);
    expect(e1.message).toContain('city');

    const e2 = firstIssue(() => parseBody(tripPlanRequestSchema, { ...validPlanReq, travel_days: 99 }));
    expect(e2.message).toContain('travel_days');

    const e3 = firstIssue(() =>
      parseBody(tripPlanRequestSchema, { ...validPlanReq, transportation: 'rocket' })
    );
    expect(e3.message).toContain('transportation');

    const e4 = firstIssue(() =>
      parseBody(tripPlanRequestSchema, { ...validPlanReq, start_date: '2026-12-27', end_date: '2026-12-26' })
    );
    expect(e4.message).toContain('结束日期不能早于开始日期');

    const e5 = firstIssue(() =>
      parseBody(tripPlanRequestSchema, { ...validPlanReq, start_date: '2026-02-30' })
    );
    expect(e5.message).toContain('start_date');
  });
});

describe('行程对象与对话请求校验', () => {
  it('合法行程通过，扩展字段被保留（passthrough 不丢未来协议字段）', () => {
    const plan = { ...makeTestPlan(), future_field: { keep: true } };
    const parsed = parseBody<{ plan: typeof plan; title?: string }>(tripSaveRequestSchema, {
      plan,
      title: ' 成都两日 ',
    });
    expect(parsed.title).toBe('成都两日');
    expect(parsed.plan.plan_id).toBe('plan_test_backend_1');
    expect((parsed.plan as Record<string, unknown>).future_field).toEqual({ keep: true });
  });

  it('行程缺少必要结构（如预算/坐标越界）被拒绝', () => {
    const bad = makeTestPlan();
    // @ts-expect-error 故意破坏预算字段模拟坏请求
    delete bad.budget;
    const e1 = firstIssue(() => parseBody(tripSaveRequestSchema, { plan: bad }));
    expect(e1.message).toContain('budget');

    const badLoc = makeTestPlan();
    badLoc.days[0].stops[0].location.lat = 999;
    const e2 = firstIssue(() => parseBody(tripSaveRequestSchema, { plan: badLoc }));
    expect(e2.message).toContain('days.0.stops.0.location.lat');
  });

  it('对话请求：空消息拒绝，合法消息通过且历史默认空数组', () => {
    const plan = makeTestPlan();
    const e = firstIssue(() =>
      parseBody(tripChatRequestSchema, { message: '   ', trip_plan: plan, history: [] })
    );
    expect(e.message).toContain('message');

    const parsed = parseBody<{ message: string; history: unknown[] }>(tripChatRequestSchema, {
      message: '把第 1 天下午换成室内',
      trip_plan: plan,
    });
    expect(parsed.message).toBe('把第 1 天下午换成室内');
    expect(parsed.history).toEqual([]);
  });
});

describe('其他接口入参校验', () => {
  it('坐标点越界与交通方式非法被拒绝', () => {
    const e = firstIssue(() =>
      parseBody(routeCalcRequestSchema, {
        city: '成都',
        mode: 'walking',
        points: [{ lng: 200, lat: 30 }],
      })
    );
    expect(e.message).toContain('points.0.lng');
  });

  it('注册仅允许 QQ 邮箱并校验密码与验证码', () => {
    expect(() =>
      parseBody(authRegisterRequestSchema, { email: 'not-an-email', password: '123456', code: '123456' })
    ).toThrow();
    expect(() =>
      parseBody(authRegisterRequestSchema, { email: 'a@b.com', password: '123456', code: '123456' })
    ).toThrow();
    expect(() =>
      parseBody(authRegisterRequestSchema, { email: 'user@qq.com', password: '123', code: '123456' })
    ).toThrow();
    expect(() => parseBody(authRegisterRequestSchema, { email: 'user@qq.com', password: '123456' })).toThrow();
    const parsed = parseBody<{ email: string; code: string }>(authRegisterRequestSchema, {
      email: ' User@QQ.COM ',
      password: '123456',
      code: ' 123456 ',
    });
    expect(parsed.email).toBe('user@qq.com');
    expect(parsed.code).toBe('123456');
  });

  it('偏好档案：非法交通方式/空类别拒绝，未知字段被剔除', () => {
    expect(() => parseBody(profileUpdateSchema, { transportation: 'teleport' })).toThrow();
    expect(() =>
      parseBody(profileUpdateSchema, { custom_prefs: [{ label: ' ', value: 'x' }] })
    ).toThrow();
    const parsed = parseBody<Record<string, unknown>>(profileUpdateSchema, {
      preferences: ['历史文化'],
      custom_prefs: [{ label: '吃辣', value: '不吃辣' }],
      hacked: 'should-be-removed',
    });
    expect(parsed.hacked).toBeUndefined();
    expect(parsed.preferences).toEqual(['历史文化']);
  });
});
