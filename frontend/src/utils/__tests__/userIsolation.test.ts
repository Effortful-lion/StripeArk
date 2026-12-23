import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripPlan } from '@/types/protocol';
import { makeTestPlan } from './fixture';

const SAMPLE_PLAN: TripPlan = makeTestPlan();

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('游客单次体验与多账号工作区物理隔离', () => {
  const localMem = createMemoryStorage();
  const sessionMem = createMemoryStorage();
  const cloudDb = new Map<string, Array<{ id: string; user_id: string; title: string; plan: typeof SAMPLE_PLAN; created_at: string; updated_at: string }>>();

  beforeEach(() => {
    vi.resetModules();
    localMem.clear();
    sessionMem.clear();
    cloudDb.clear();

    // 注入浏览器 window / localStorage / sessionStorage 桩
    vi.stubGlobal('window', {
      localStorage: localMem,
      sessionStorage: sessionMem,
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });

    // Mock 后端 API：按 Authorization Bearer token 模拟未登录单次限额与多用户独立云端库
    let guestIpUsed = 0;
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const auth = headers.Authorization || '';
      const tokenUser = auth.startsWith('Bearer token_')
        ? auth.replace('Bearer token_', '')
        : null;

      const jsonRes = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });

      if (url.endsWith('/api/trip/plan') || url.endsWith('/api/trip/plan/stream')) {
        const reqBody = JSON.parse(String(init?.body || '{}')) as { city: string };
        if (!tokenUser) {
          if (guestIpUsed >= 1) {
            return jsonRes(401, {
              success: false,
              error_code: 'AUTH_REQUIRED',
              message: '未登录游客默认仅支持免费查询 1 次路线，请先登录',
              data: null,
            });
          }
          guestIpUsed += 1;
        }
        return jsonRes(200, {
          success: true,
          message: 'ok',
          data: {
            ...SAMPLE_PLAN,
            plan_id: `plan_${reqBody.city}_${tokenUser ?? 'guest'}`,
            city: reqBody.city,
          },
        });
      }

      if (url.endsWith('/api/trips') && (!init?.method || init.method === 'GET')) {
        const list = tokenUser ? cloudDb.get(tokenUser) ?? [] : [];
        return jsonRes(200, { success: true, message: 'ok', data: list });
      }

      if (url.endsWith('/api/trips') && init?.method === 'POST') {
        if (!tokenUser) {
          return jsonRes(401, { success: false, error_code: 'AUTH_REQUIRED', message: '请先登录', data: null });
        }
        const payload = JSON.parse(String(init.body || '{}')) as { plan: typeof SAMPLE_PLAN; title?: string };
        const cur = cloudDb.get(tokenUser) ?? [];
        const now = new Date().toISOString();
        const rec = {
          id: payload.plan.plan_id,
          user_id: tokenUser,
          title: payload.title || `${payload.plan.city} · ${payload.plan.travel_days}日路线`,
          plan: payload.plan,
          created_at: now,
          updated_at: now,
        };
        cloudDb.set(tokenUser, [rec, ...cur.filter((x) => x.id !== rec.id)]);
        return jsonRes(200, { success: true, message: 'ok', data: rec });
      }

      return jsonRes(200, { success: true, message: 'ok', data: {} });
    });
  });

  it('未登录仅能查 1 次且不落历史库；登录认领后，退出再换账号 B 完全物理隔离不串数据', async () => {
    // 预置旧版遗留全局键，验证启动即清理不串入游客态
    localMem.setItem('trip_planner_v1_state', JSON.stringify(SAMPLE_PLAN));
    localMem.setItem('trip_planner_saved_plans_v1', JSON.stringify([{ id: 'old', title: '旧全局脏数据', savedAt: '', plan: SAMPLE_PLAN }]));

    const { useTripStore } = await import('@/stores/tripStore');
    const { setAuthToken } = await import('@/services/auth');

    // 1. 游客启动：旧全局键被清除，历史列表严格为空
    expect(localMem.getItem('trip_planner_v1_state')).toBeNull();
    expect(useTripStore.getState().activeOwnerUserId).toBeNull();
    expect(useTripStore.getState().savedPlans).toHaveLength(0);

    // 2. 游客第 1 次免费查询放行，但 savedPlans 依然为空（不开放历史库）
    const baseReq = {
      city: '泉州',
      start_date: '2026-12-25',
      end_date: '2026-12-26',
      travel_days: 2,
      transportation: 'driving' as const,
      accommodation: '舒适型酒店',
      preferences: ['历史文化'],
    };
    const ok1 = await useTripStore.getState().generatePlan(baseReq);
    expect(ok1).toBe(true);
    expect(useTripStore.getState().tripPlan?.city).toBe('泉州');
    expect(useTripStore.getState().guestTrialUsed).toBe(true);
    expect(useTripStore.getState().isGuestTrialPlan).toBe(true);
    expect(useTripStore.getState().savedPlans).toHaveLength(0);

    // 3. 游客第 2 次查询被 401 AUTH_REQUIRED 拦截
    const ok2 = await useTripStore.getState().generatePlan({ ...baseReq, city: '南京' });
    expect(ok2).toBe(false);
    expect(useTripStore.getState().planErrorCode).toBe('AUTH_REQUIRED');

    // 4. 游客当场注册/登录为账号 Alice -> 自动认领刚才试用的“泉州”路线进入 Alice 专属桶
    setAuthToken('token_u_alice');
    await useTripStore.getState().activateUserWorkspace('u_alice');
    expect(useTripStore.getState().activeOwnerUserId).toBe('u_alice');
    expect(useTripStore.getState().isGuestTrialPlan).toBe(false);
    expect(useTripStore.getState().savedPlans.map((p) => p.plan.city)).toEqual(['泉州']);

    // 5. Alice 退出登录 -> 屏幕与内存立即清场，不残留任何 Alice 数据
    setAuthToken('');
    useTripStore.getState().clearWorkspaceOnLogout();
    expect(useTripStore.getState().activeOwnerUserId).toBeNull();
    expect(useTripStore.getState().tripPlan).toBeNull();
    expect(useTripStore.getState().savedPlans).toHaveLength(0);

    // 6. 同一浏览器登录第二个账号 Bob -> 完全看不到 Alice 的“泉州”，生成“杭州”只进 Bob 自己的桶
    setAuthToken('token_u_bob');
    await useTripStore.getState().activateUserWorkspace('u_bob');
    expect(useTripStore.getState().activeOwnerUserId).toBe('u_bob');
    expect(useTripStore.getState().tripPlan).toBeNull();
    expect(useTripStore.getState().savedPlans).toHaveLength(0);

    const bobOk = await useTripStore.getState().generatePlan({ ...baseReq, city: '杭州' });
    expect(bobOk).toBe(true);
    expect(useTripStore.getState().savedPlans.map((p) => p.plan.city)).toEqual(['杭州']);

    // 7. 切回 Alice -> 依然只有 Alice 自己的“泉州”，完全没有 Bob 的“杭州”
    setAuthToken('');
    useTripStore.getState().clearWorkspaceOnLogout();
    setAuthToken('token_u_alice');
    await useTripStore.getState().activateUserWorkspace('u_alice');
    expect(useTripStore.getState().savedPlans.map((p) => p.plan.city)).toEqual(['泉州']);
    expect(useTripStore.getState().tripPlan?.city).toBe('泉州');
  });
});
