import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, LogIn, UserPlus, X } from 'lucide-react';
import { login, register, sendCode } from '@/services/auth';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (email: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // 注册验证码流程：codeStep 为 'code' 时展示验证码输入框
  const [codeStep, setCodeStep] = useState<'idle' | 'code'>('idle');
  const [code, setCode] = useState('');
  const [sendingCode, setSendingCode] = useState(false);
  const [codeExpiresIn, setCodeExpiresIn] = useState<number | null>(null);
  const [resendAfter, setResendAfter] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setError('');
      setShowPassword(false);
      setCodeStep('idle');
      setCode('');
      setCodeExpiresIn(null);
      setResendAfter(null);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('请填写邮箱和密码');
      return;
    }
    setSubmitting(true);
    try {
      const data =
        mode === 'login'
          ? await login(cleanEmail, password)
          : await register(cleanEmail, password, code.trim());
      setPassword('');
      setCode('');
      setCodeStep('idle');
      onSuccess(data.user.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendCode = async (e: React.FormEvent | React.MouseEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('请先填写邮箱');
      return;
    }
    setSendingCode(true);
    try {
      const data = await sendCode(cleanEmail);
      setCodeStep('code');
      setCodeExpiresIn(data.expires_in);
      setResendAfter(data.resend_after);
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码发送失败，请重试');
    } finally {
      setSendingCode(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 p-5 sm:p-6 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            {mode === 'login' ? (
              <LogIn className="w-5 h-5 text-blue-600" />
            ) : (
              <UserPlus className="w-5 h-5 text-blue-600" />
            )}
            <h2 className="font-bold text-slate-900">
              {mode === 'login' ? '登录行迹' : '注册行迹账号'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">邮箱</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="123456@qq.com"
              className="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              autoComplete="email"
            />
          </div>

          {mode === 'register' && codeStep === 'idle' && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">密码</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="至少 6 位"
                  className="w-full pl-3 pr-10 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {mode === 'register' && codeStep === 'code' && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">验证码（6 位数字）</label>
              <div className="relative">
                <input
                  type="tel"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  maxLength={6}
                  placeholder="000000"
                  className="w-full pl-3 pr-10 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  autoComplete="one-time-code"
                />
                <button
                  type="button"
                  disabled={sendingCode}
                  onClick={handleSendCode}
                  aria-label="重新发送验证码"
                  className={`absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 text-xs rounded border ${sendingCode ? 'opacity-50 cursor-not-allowed' : 'text-blue-600 hover:text-blue-700 hover:bg-blue-50'}`}
                >
                  {sendingCode ? '发送中...' : resendAfter !== null ? `剩余 ${resendAfter}s` : '获取验证码'}
                </button>
              </div>
              {codeExpiresIn !== null && (
                <p className="mt-1 text-[11px] text-slate-500">
                  验证码 {codeExpiresIn} 秒内有效，如未收到请检查垃圾邮件箱。
                </p>
              )}
            </div>
          )}

          {mode === 'register' && codeStep === 'idle' && (
            <button
              type="button"
              onClick={handleSendCode}
              disabled={sendingCode || !email.trim()}
              className={`w-full py-2.5 rounded-xl border ${sendingCode ? 'opacity-50 cursor-not-allowed' : 'border-blue-600 bg-blue-50 text-blue-600 hover:bg-blue-100 text-sm font-semibold transition disabled:opacity-50'}`}
            >
              {sendingCode ? '发送中...' : '获取验证码 →'}
            </button>
          )}

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || (!code && mode === 'register' && codeStep === 'code')}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50 transition"
          >
            {submitting ? '处理中...' : mode === 'login' ? '登录' : '注册并登录'}
          </button>
        </form>

        <div className="mt-4 text-center text-xs text-slate-500">
          {mode === 'login' ? '还没有账号？' : '已有账号？'}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError('');
              setCodeStep('idle');
              setCode('');
            }}
            className="ml-1 text-blue-600 font-semibold hover:underline"
          >
            {mode === 'login' ? '立即注册' : '去登录'}
          </button>
        </div>
        <p className="mt-3 text-[11px] text-slate-400 leading-relaxed">
          仅支持 QQ 邮箱注册（如 123456@qq.com）。登录后行程与偏好按账号独立隔离同步；未登录游客默认仅支持免费体验 1 次查询。
        </p>
      </div>
    </div>
  );
};
