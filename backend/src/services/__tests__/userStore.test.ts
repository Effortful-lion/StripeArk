import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TripPlan } from '../../../../shared/protocol.ts';
import {
  closeUserDb,
  listTrips,
  saveTrip,
  syncTripPlan,
} from '../userStore.ts';

/** trips.user_id 有外键约束，先落一个最小用户行 */
function seedUser(tempDir: string, userId: string): void {
  listTrips(userId); // 触发建表
  const db = new DatabaseSync(path.join(tempDir, 'user_data.sqlite'));
  try {
    db.prepare(
      'INSERT OR IGNORE INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)'
    ).run(userId, `${userId}@qq.com`, 'x', new Date().toISOString());
  } finally {
    db.close();
  }
}

function makePlan(planId: string, notes: string): TripPlan {
  return {
    plan_id: planId,
    city: '西安',
    start_date: '2026-12-26',
    end_date: '2026-12-27',
    travel_days: 2,
    days: [],
    weather_info: [],
    overall_suggestions: '',
    budget: {
      total: 0,
      total_attractions: 0,
      total_hotels: 0,
      total_meals: 0,
      total_transportation: 0,
    },
    trip_notes: notes,
  } as unknown as TripPlan;
}

describe('AI 微调同步历史行程', () => {
  let tempDir: string;
  const savedEnv = new Map<string, string | undefined>();

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stripeark-userstore-test-'));
    closeUserDb();
    if (!savedEnv.has('SQLITE_CACHE_PATH')) {
      savedEnv.set('SQLITE_CACHE_PATH', process.env.SQLITE_CACHE_PATH);
    }
    process.env.SQLITE_CACHE_PATH = path.join(tempDir, 'amap_cache.sqlite');
  });

  afterEach(() => {
    closeUserDb();
    for (const [key, val] of savedEnv) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    savedEnv.clear();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('已存在的行程只刷新内容并保留用户自定义标题', () => {
    seedUser(tempDir, 'u_sync_1');
    const original = makePlan('plan_sync_1', '原始备注');
    saveTrip('u_sync_1', original, '我的西安两日行');

    const modified = makePlan('plan_sync_1', 'AI 微调后的备注');
    expect(syncTripPlan('u_sync_1', modified)).toBe('updated');

    const [record] = listTrips('u_sync_1');
    expect(record.title).toBe('我的西安两日行');
    expect((record.plan as unknown as { trip_notes: string }).trip_notes).toBe(
      'AI 微调后的备注'
    );
  });

  it('尚未入库的行程会补插入，避免登录后首次微调丢失', () => {
    seedUser(tempDir, 'u_sync_2');
    const plan = makePlan('plan_sync_2', '首次微调');
    expect(syncTripPlan('u_sync_2', plan)).toBe('inserted');

    const [record] = listTrips('u_sync_2');
    expect(record.id).toBe('plan_sync_2');
    expect(record.title).toContain('西安');
  });

  it('行程属于其它账号时不越权覆盖', () => {
    seedUser(tempDir, 'u_owner_a');
    seedUser(tempDir, 'u_owner_b');
    const original = makePlan('plan_sync_3', '账号A的版本');
    saveTrip('u_owner_a', original, 'A 的标题');

    const intruder = makePlan('plan_sync_3', '账号B的版本');
    expect(syncTripPlan('u_owner_b', intruder)).toBe('conflict');

    const [record] = listTrips('u_owner_a');
    expect((record.plan as unknown as { trip_notes: string }).trip_notes).toBe(
      '账号A的版本'
    );
    expect(listTrips('u_owner_b')).toHaveLength(0);
  });
});
