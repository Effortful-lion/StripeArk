import nodemailer from 'nodemailer';
import { getConfig, isSmtpReady } from '../config.ts';

/**
 * 邮箱验证码发信模块。
 * 生产默认使用真实 QQ 邮箱 SMTP（nodemailer）；单测可通过 setMailerForTest 注入假实现，
 * 生产代码不允许回退到任何假发信/固定验证码。
 */

export type MailerErrorCode = 'SMTP_NOT_CONFIGURED' | 'SMTP_SEND_FAILED';

export class MailerError extends Error {
  readonly code: MailerErrorCode;
  constructor(code: MailerErrorCode, message: string) {
    super(message);
    this.name = 'MailerError';
    this.code = code;
  }
}

export interface VerificationMailer {
  send(to: string, code: string, ttlMinutes: number): Promise<void>;
}

let testMailer: VerificationMailer | null = null;

/** 仅供单测注入假 mailer；传 null 恢复生产真实 SMTP。 */
export function setMailerForTest(mailer: VerificationMailer | null): void {
  testMailer = mailer;
}

export function isTestMailerActive(): boolean {
  return testMailer !== null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 发送注册验证码邮件。成功返回；失败抛 MailerError（不含上游原始响应/凭据）。
 */
export async function sendVerificationCodeEmail(
  to: string,
  code: string,
  ttlMinutes: number
): Promise<void> {
  if (testMailer) {
    try {
      await testMailer.send(to, code, ttlMinutes);
      return;
    } catch {
      throw new MailerError('SMTP_SEND_FAILED', '验证码邮件发送失败，请稍后重试');
    }
  }

  const cfg = getConfig();
  if (!isSmtpReady(cfg)) {
    throw new MailerError('SMTP_NOT_CONFIGURED', '邮箱服务未配置，暂时无法发送验证码，请稍后重试');
  }

  const transporter = nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpSecure,
    auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const subject = '【行迹 StripeArk】QQ 邮箱注册验证码';
  const text = [
    '你好，',
    '',
    `你正在注册「行迹 StripeArk」，本次邮箱验证码为：${code}`,
    `验证码 ${ttlMinutes} 分钟内有效（本次有效期 ${ttlMinutes} 分钟），请勿泄露给他人。`,
    '如非本人操作，请忽略本邮件，你的账号不会被创建。',
    '',
    '—— 行迹 StripeArk',
  ].join('\n');
  const html = [
    '<p>你好，</p>',
    '<p>你正在注册「行迹 StripeArk」，本次邮箱验证码为：</p>',
    `<p style="font-size:24px;font-weight:700;letter-spacing:4px;">${escapeHtml(code)}</p>`,
    `<p>验证码 ${ttlMinutes} 分钟内有效，请勿泄露给他人。</p>`,
    '<p>如非本人操作，请忽略本邮件，你的账号不会被创建。</p>',
    '<p>—— 行迹 StripeArk</p>',
  ].join('');

  try {
    const info = await transporter.sendMail({
      from: cfg.smtpFrom,
      to,
      subject,
      text,
      html,
    });
    if (!Array.isArray(info.accepted) || info.accepted.length === 0) {
      throw new Error('smtp_no_accepted_recipient');
    }
  } catch {
    // 不把上游错误原文/凭据带出；日志只记录本错误码
    throw new MailerError('SMTP_SEND_FAILED', '验证码邮件发送失败，请稍后重试');
  } finally {
    transporter.close();
  }
}
