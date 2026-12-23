import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeUserDb,
  getUserDatabase,
  loginUser,
  registerUser,
  sendEmailVerificationCode,
  setUserStoreClockForTest,
} from '../userStore.ts';
import { setMailerForTest } from '../mailer.ts';
import { BackendError, sendApiError } from '../../utils/httpServer.ts';
import { dispatchApiRequest } from '../../routes/apiRoutes.ts';
import { authLimiter, emailCodeIpLimiter } from '../../utils/rateLimit.ts';

interface SentMail {
  to: string;
  code: string;
  ttlMinutes: number;
}

function installFakeMailer(sent: SentMail[], fail = false): void {
  setMailerForTest({
    send: async (to, code, ttlMinutes) => {
      if (fail) throw new Error('fake smtp failure');
      sent.push({ to, code, ttlMinutes });
    },
  });
}

function codeRow(email: string): {
  code_hash: string;
  salt: string;
  attempts: number;
  used_at: number | null;
  invalidated_at: number | null;
} | undefined {
  return getUserDatabase()
    .prepare('SELECT code_hash, salt, attempts, used_at, invalidated_at FROM email_verification_codes WHERE email = ? ORDER BY id DESC LIMIT 1')
    .get(email) as never;
}

function countRows(table: string): number {
  return (getUserDatabase().prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number }).c;
}

async function expectBackendError(fn: () => unknown | Promise<unknown>): Promise<BackendError> {
  try {
    await fn();
  } catch (err) {
    expect(err).toBeInstanceOf(BackendError);
    return err as BackendError;
  }
  throw new Error('预期抛出 BackendError');
}

async function startTestServer(): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(async (req, res) => {
    try {
      await dispatchApiRequest(req, res);
    } catch (err) {
      sendApiError(res, err);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function postJson(
  url: string,
  body: unknown
): Promise<{ status: number; text: string; json: Record<string, unknown>; headers: Headers }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as Record<string, unknown>, headers: res.headers };
}

describe('QQ 邮箱注册验证码（真实 SMTP 模块仅以 fake mailer 做单测）', () => {
  const savedEnv = new Map<string, string | undefined>();
  let tempDir: string;
  let sent: SentMail[];
  let now: number;

  function setEnv(key: string, value: string): void {
    if (!savedEnv.has(key)) savedEnv.set(key, process.env[key]);
    process.env[key] = value;
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    closeUserDb();
    setUserStoreClockForTest(null);
    setMailerForTest(null);
    authLimiter.reset();
    emailCodeIpLimiter.reset();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stripeark-email-code-test-'));
    setEnv('SQLITE_CACHE_PATH', path.join(tempDir, 'amap_cache.sqlite'));
    setEnv('JWT_SECRET', 'unit-test-jwt-secret');
    setEnv('SMTP_USER', '');
    setEnv('SMTP_PASS', '');
    setEnv('SMTP_FROM', '');
    setEnv('EMAIL_CODE_TTL_MINUTES', '10');
    setEnv('EMAIL_CODE_RESEND_COOLDOWN_SECONDS', '60');
    setEnv('EMAIL_CODE_MAX_ATTEMPTS', '5');
    setEnv('EMAIL_CODE_HOURLY_LIMIT', '5');
    setEnv('EMAIL_CODE_DAILY_LIMIT', '10');
    sent = [];
    now = 1_800_000_000_000;
  });

  afterEach(() => {
    closeUserDb();
    setUserStoreClockForTest(null);
    setMailerForTest(null);
    authLimiter.reset();
    emailCodeIpLimiter.reset();
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
    for (const [k, v] of savedEnv.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    savedEnv.clear();
  });

  it('非 QQ 邮箱 send-code/register 均拒绝且不发信、不建号', async () => {
    installFakeMailer(sent);
    for (const email of ['user@gmail.com', 'user@example.com', 'user@temp-mail.org', 'not-an-email']) {
      const err = await expectBackendError(() => sendEmailVerificationCode(email));
      expect(err.httpStatus).toBe(400);
      expect(err.message).toContain('仅支持 QQ 邮箱注册');
      const regErr = await expectBackendError(() => registerUser(email, '123456', '123456'));
      expect(regErr.httpStatus).toBe(400);
      expect(regErr.message).toContain('仅支持 QQ 邮箱注册');
    }
    expect(sent).toHaveLength(0);
    expect(countRows('email_verification_codes')).toBe(0);
    expect(countRows('users')).toBe(0);
  });

  it('邮箱 trim/大小写规范化；发送成功响应只含 expires_in/resend_after，不返回/不明文存储验证码', async () => {
    installFakeMailer(sent);
    const data = await sendEmailVerificationCode('  NewUser.QQ@QQ.COM  ');
    expect(data).toEqual({ expires_in: 600, resend_after: 60 });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('newuser.qq@qq.com');
    expect(sent[0].ttlMinutes).toBe(10);
    expect(Object.keys(data).sort()).toEqual(['expires_in', 'resend_after']);
    const row = codeRow('newuser.qq@qq.com');
    expect(row).toBeTruthy();
    expect(row?.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(row?.code_hash).not.toBe(sent[0].code);
    expect(row?.salt).not.toBe(sent[0].code);
    expect(JSON.stringify(data)).not.toContain(sent[0].code);
  });

  it('验证码正确 → 注册成功返回 token/user、可登录、响应不泄漏 code/hash', async () => {
    installFakeMailer(sent);
    await sendEmailVerificationCode('ok@qq.com');
    const code = sent[0].code;
    expect(code).toMatch(/^\d{6}$/);
    const auth = registerUser(' OK@QQ.COM ', 'password123', code);
    expect(auth.token.split('.')).toHaveLength(3);
    expect(auth.user.email).toBe('ok@qq.com');
    expect(countRows('users')).toBe(1);
    expect(JSON.stringify(auth)).not.toContain(code);
    expect(JSON.stringify(auth)).not.toContain('code_hash');
    const login = loginUser('ok@qq.com', 'password123');
    expect(login.user.id).toBe(auth.user.id);
    expect(codeRow('ok@qq.com')?.used_at).not.toBeNull();
  });

  it('验证码错误计入尝试次数；错误 5 次后正确码也失效（第 6 次提示尝试次数过多）', async () => {
    installFakeMailer(sent);
    await sendEmailVerificationCode('try@qq.com');
    const real = sent[0].code;
    const wrong = real === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 5; i++) {
      const err = await expectBackendError(() => registerUser('try@qq.com', 'password123', wrong));
      expect(err.httpStatus).toBe(400);
      expect(err.message).toContain('验证码错误');
      expect(codeRow('try@qq.com')?.attempts).toBe(i);
    }
    const tooMany = await expectBackendError(() => registerUser('try@qq.com', 'password123', real));
    expect(tooMany.httpStatus).toBe(400);
    expect(tooMany.message).toContain('尝试次数过多');
    expect(countRows('users')).toBe(0);
  });

  it('验证码过期 → 明确过期错误且不建号', async () => {
    installFakeMailer(sent);
    setUserStoreClockForTest(() => now);
    await sendEmailVerificationCode('expire@qq.com');
    now += 10 * 60_000 + 1;
    const err = await expectBackendError(() => registerUser('expire@qq.com', 'password123', sent[0].code));
    expect(err.httpStatus).toBe(400);
    expect(err.message).toContain('验证码已过期');
    expect(countRows('users')).toBe(0);
  });

  it('一次性：注册成功后同码再用失败（409 且提示已使用/已注册）', async () => {
    installFakeMailer(sent);
    await sendEmailVerificationCode('once@qq.com');
    const code = sent[0].code;
    registerUser('once@qq.com', 'password123', code);
    const err = await expectBackendError(() => registerUser('once@qq.com', 'password123', code));
    expect(err.httpStatus).toBe(409);
    expect(err.message).toContain('已使用');
    expect(err.message).toContain('已注册');
    expect(countRows('users')).toBe(1);
  });

  it('重发冷却 60 秒：立即重发被拒且提示含等待秒数，冷却后可重发（旧码失效）', async () => {
    installFakeMailer(sent);
    setUserStoreClockForTest(() => now);
    await sendEmailVerificationCode('cool@qq.com');
    const firstCode = sent[0].code;
    const err = await expectBackendError(() => sendEmailVerificationCode('cool@qq.com'));
    expect(err.httpStatus).toBe(429);
    expect(err.code).toBe('RATE_LIMITED');
    expect(err.message).toContain('60 秒');
    expect(err.retryAfterSec).toBe(60);

    now += 30_000;
    const err2 = await expectBackendError(() => sendEmailVerificationCode('cool@qq.com'));
    expect(err2.message).toContain('30 秒');

    now += 30_000;
    await sendEmailVerificationCode('cool@qq.com');
    expect(sent).toHaveLength(2);
    const oldCode = firstCode === '000000' ? '111111' : '000000';
    if (sent[1].code !== firstCode) {
      const oldErr = await expectBackendError(() => registerUser('cool@qq.com', 'password123', oldCode));
      expect(oldErr.httpStatus).toBe(400);
    }
    registerUser('cool@qq.com', 'password123', sent[1].code);
    expect(countRows('users')).toBe(1);
  });

  it('已验证邮箱 send-code 返回 409 该邮箱已注册，请直接登录，不发信', async () => {
    installFakeMailer(sent);
    await sendEmailVerificationCode('exists@qq.com');
    registerUser('exists@qq.com', 'password123', sent[0].code);
    const before = sent.length;
    const err = await expectBackendError(() => sendEmailVerificationCode('exists@qq.com'));
    expect(err.httpStatus).toBe(409);
    expect(err.message).toBe('该邮箱已注册，请直接登录');
    expect(sent).toHaveLength(before);
  });

  it('每邮箱小时上限与每日上限', async () => {
    installFakeMailer(sent);
    setEnv('EMAIL_CODE_RESEND_COOLDOWN_SECONDS', '0');
    setEnv('EMAIL_CODE_HOURLY_LIMIT', '2');
    setEnv('EMAIL_CODE_DAILY_LIMIT', '100');
    await sendEmailVerificationCode('hourly@qq.com');
    await sendEmailVerificationCode('hourly@qq.com');
    const hourErr = await expectBackendError(() => sendEmailVerificationCode('hourly@qq.com'));
    expect(hourErr.httpStatus).toBe(429);
    expect(hourErr.message).toContain('1 小时内');
    expect(hourErr.message).toContain('上限');

    setEnv('EMAIL_CODE_HOURLY_LIMIT', '100');
    setEnv('EMAIL_CODE_DAILY_LIMIT', '2');
    await sendEmailVerificationCode('daily@qq.com');
    await sendEmailVerificationCode('daily@qq.com');
    const dayErr = await expectBackendError(() => sendEmailVerificationCode('daily@qq.com'));
    expect(dayErr.httpStatus).toBe(429);
    expect(dayErr.message).toContain('24 小时内');
    expect(dayErr.message).toContain('上限');
  });

  it('send-code 专用 IP 限流：默认 10/min，第 11 次 429 + Retry-After', async () => {
    installFakeMailer(sent);
    const srv = await startTestServer();
    try {
      for (let i = 1; i <= 10; i++) {
        const r = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: `ip${i}@qq.com` });
        expect(r.status).toBe(200);
        expect(r.json.success).toBe(true);
        expect(r.json.message).toBe('验证码已发送');
        const data = r.json.data as Record<string, unknown>;
        expect(data).toEqual({ expires_in: 600, resend_after: 60 });
        expect(JSON.stringify(r.json)).not.toContain(sent[i - 1].code);
      }
      const blocked = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: 'ip11@qq.com' });
      expect(blocked.status).toBe(429);
      expect(blocked.json.success).toBe(false);
      expect(String(blocked.json.message)).toContain('过于频繁');
      expect(blocked.headers.get('retry-after')).toBeTruthy();
    } finally {
      await srv.close();
    }
  });

  it('SMTP 未配置 → HTTP 503 中文可操作文案、不建号、清理本次验证码且不占冷却', async () => {
    setMailerForTest(null);
    const srv = await startTestServer();
    try {
      const r = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: 'nocfg@qq.com' });
      expect(r.status).toBe(503);
      expect(r.json.success).toBe(false);
      expect(String(r.json.message)).toContain('邮箱服务未配置');
      expect(r.text).not.toContain('SMTP');
      expect(countRows('email_verification_codes')).toBe(0);
      expect(countRows('users')).toBe(0);

      // 失败不占冷却：配置可用后同一邮箱立即可重发
      installFakeMailer(sent);
      const retry = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: 'nocfg@qq.com' });
      expect(retry.status).toBe(200);
      expect(sent).toHaveLength(1);
    } finally {
      await srv.close();
    }
  });

  it('SMTP 发送失败 → HTTP 502 文案、清理验证码可立即重试、注册无码失败且不建号', async () => {
    setMailerForTest({ send: async () => { throw new Error('upstream raw detail should not leak'); } });
    const srv = await startTestServer();
    try {
      const r = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: 'fail@qq.com' });
      expect(r.status).toBe(502);
      expect(r.json.success).toBe(false);
      expect(String(r.json.message)).toContain('验证码邮件发送失败');
      expect(r.text).not.toContain('upstream raw detail');
      expect(countRows('email_verification_codes')).toBe(0);
      expect(countRows('users')).toBe(0);

      installFakeMailer(sent);
      const retry = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: 'fail@qq.com' });
      expect(retry.status).toBe(200);
      registerUser('fail@qq.com', 'password123', sent[0].code);
      expect(countRows('users')).toBe(1);
    } finally {
      await srv.close();
    }
  });

  it('HTTP 注册：非 QQ / 缺 code / 验证码错误返回中文 400；正确 code 返回 token+user 且可登录', async () => {
    installFakeMailer(sent);
    const srv = await startTestServer();
    try {
      const badEmail = await postJson(`${srv.baseUrl}/api/auth/register`, {
        email: 'x@gmail.com', password: 'password123', code: '123456',
      });
      expect(badEmail.status).toBe(400);
      expect(String(badEmail.json.message)).toContain('仅支持 QQ 邮箱注册');

      const missingCode = await postJson(`${srv.baseUrl}/api/auth/register`, {
        email: 'x@qq.com', password: 'password123',
      });
      expect(missingCode.status).toBe(400);
      expect(String(missingCode.json.message)).toContain('请输入 6 位数字验证码');

      const send = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: 'http@qq.com' });
      expect(send.status).toBe(200);
      const code = sent[0].code;
      const wrongCode = code === '000000' ? '111111' : '000000';
      const wrong = await postJson(`${srv.baseUrl}/api/auth/register`, {
        email: 'http@qq.com', password: 'password123', code: wrongCode,
      });
      expect(wrong.status).toBe(400);
      expect(String(wrong.json.message)).toContain('验证码错误');

      const ok = await postJson(`${srv.baseUrl}/api/auth/register`, {
        email: 'http@qq.com', password: 'password123', code,
      });
      expect(ok.status).toBe(200);
      expect(ok.json.success).toBe(true);
      expect(ok.json.message).toBe('注册成功');
      const data = ok.json.data as { token: string; user: { email: string } };
      expect(data.user.email).toBe('http@qq.com');
      expect(data.token).toBeTruthy();
      expect(ok.text).not.toContain(code);
      expect(loginUser('http@qq.com', 'password123').user.email).toBe('http@qq.com');
    } finally {
      await srv.close();
    }
  });

  it('旧非 QQ 邮箱账号仍可正常登录（仅新注册限 QQ 邮箱）', async () => {
    installFakeMailer(sent);
    await sendEmailVerificationCode('legacy@qq.com');
    registerUser('legacy@qq.com', 'password123', sent[0].code);
    getUserDatabase().prepare('UPDATE users SET email = ? WHERE email = ?').run('legacy@example.com', 'legacy@qq.com');
    const login = loginUser('legacy@example.com', 'password123');
    expect(login.user.email).toBe('legacy@example.com');
  });

  it('send-code 请求参数仅接受 QQ 邮箱且 trim+lowercase', async () => {
    installFakeMailer(sent);
    const srv = await startTestServer();
    try {
      const bad = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: 'a@gmail.com' });
      expect(bad.status).toBe(400);
      expect(String(bad.json.message)).toContain('仅支持 QQ 邮箱注册');
      const ok = await postJson(`${srv.baseUrl}/api/auth/send-code`, { email: '  Mixed@QQ.COM ' });
      expect(ok.status).toBe(200);
      expect(sent[0].to).toBe('mixed@qq.com');
    } finally {
      await srv.close();
    }
  });
});
