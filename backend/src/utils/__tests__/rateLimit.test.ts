import { describe, expect, it } from 'vitest';
import { BackendError } from '../httpServer.ts';
import {
  ConcurrencyLimiter,
  FixedWindowLimiter,
  enforceLimit,
  formatRetryAfter,
} from '../rateLimit.ts';

describe('FixedWindowLimiter 固定窗口限流', () => {
  it('达到上限后拒绝并给出重试等待秒数，窗口过期后恢复', () => {
    let now = 1_000;
    const limiter = new FixedWindowLimiter({ limit: 3, windowMs: 60_000, now: () => now });
    expect(limiter.consume('k').allowed).toBe(true);
    expect(limiter.consume('k').remaining).toBe(1);
    expect(limiter.consume('k').allowed).toBe(true);
    const denied = limiter.consume('k');
    expect(denied.allowed).toBe(false);
    expect(denied.remaining).toBe(0);
    expect(denied.retryAfterSec).toBe(60);

    // 其它 key 不受影响
    expect(limiter.consume('other').allowed).toBe(true);

    now += 60_001;
    expect(limiter.consume('k').allowed).toBe(true);
  });

  it('enforceLimit 把拒绝转成 429 RATE_LIMITED 且带 Retry-After 秒数', () => {
    const limiter = new FixedWindowLimiter({ limit: 1, windowMs: 3600_000, now: () => 0 });
    enforceLimit(limiter, 'user:1', 'AI 规划次数已达当前上限');
    try {
      enforceLimit(limiter, 'user:1', 'AI 规划次数已达当前上限');
      throw new Error('预期被限流');
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      const e = err as BackendError;
      expect(e.code).toBe('RATE_LIMITED');
      expect(e.httpStatus).toBe(429);
      expect(e.retryAfterSec).toBe(3600);
      expect(e.message).toContain('1 小时');
    }
  });

  it('formatRetryAfter 按秒/分钟/小时给出可读文案', () => {
    expect(formatRetryAfter(30)).toBe('30 秒');
    expect(formatRetryAfter(61)).toBe('2 分钟');
    expect(formatRetryAfter(7200)).toBe('2 小时');
  });
});

describe('ConcurrencyLimiter 并发上限', () => {
  it('满载时拒绝新请求，释放后恢复，重复释放不会把计数减成负数', () => {
    const limiter = new ConcurrencyLimiter(2, '当前请求较多');
    const r1 = limiter.acquire();
    const r2 = limiter.acquire();
    expect(limiter.inFlight).toBe(2);
    try {
      limiter.acquire();
      throw new Error('预期被拒绝');
    } catch (err) {
      expect(err).toBeInstanceOf(BackendError);
      expect((err as BackendError).code).toBe('RATE_LIMITED');
      expect((err as BackendError).httpStatus).toBe(429);
    }
    r1();
    r1();
    expect(limiter.inFlight).toBe(1);
    const r3 = limiter.acquire();
    expect(limiter.inFlight).toBe(2);
    r2();
    r3();
    expect(limiter.inFlight).toBe(0);
  });
});
