'use client';

import { useState } from 'react';
import { NICKNAME_MAX, NICKNAME_MIN, PASSWORD_REGEX, PHONE_REGEX } from '@/lib/auth-client';

export function AuthForm({ nextUrl }: { nextUrl: string }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [phone, setPhone] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  function validate(): boolean {
    const errs: Record<string, string> = {};
    const input = phone.trim();
    const isAdminLogin = mode === 'login' && input === 'admin';
    if (!isAdminLogin && !PHONE_REGEX.test(input)) errs.phone = '请输入正确的手机号';
    if (mode === 'register') {
      const n = nickname.trim();
      if (n.length < NICKNAME_MIN || n.length > NICKNAME_MAX) errs.nickname = `昵称需 ${NICKNAME_MIN}-${NICKNAME_MAX} 个字符`;
    }
    if (!PASSWORD_REGEX.test(password)) errs.password = '密码需 8-20 位，且同时包含字母和数字（仅允许字母与数字）';
    if (mode === 'register' && password !== confirm) errs.confirm = '两次输入的密码不一致';
    setFieldErr(errs);
    return Object.keys(errs).length === 0;
  }

  async function submit() {
    setError('');
    if (!validate()) return;
    setBusy(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: mode === 'login'
          ? JSON.stringify({ phone: phone.trim(), password })
          : JSON.stringify({ phone: phone.trim(), nickname: nickname.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '操作失败');
        if (data.field) setFieldErr((prev) => ({ ...prev, [data.field === 'account' ? 'phone' : data.field]: data.error }));
        return;
      }
      window.location.href = nextUrl.startsWith('/') && !nextUrl.startsWith('//') ? nextUrl : '/';
    } catch {
      setError(controller.signal.aborted ? '请求超时，请稍后重试' : '网络异常，请稍后重试');
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="tabs" style={{ marginBottom: 20 }}>
          <button type="button" className={`tab ${mode === 'login' ? 'active' : ''}`} onClick={() => { setMode('login'); setError(''); setFieldErr({}); }}>登录</button>
          <button type="button" className={`tab ${mode === 'register' ? 'active' : ''}`} onClick={() => { setMode('register'); setError(''); setFieldErr({}); }}>注册账号</button>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
          <div className="field">
            <label>手机号</label>
            <input value={phone} onChange={(e) => { setPhone(e.target.value); setFieldErr((p) => ({ ...p, phone: '' })); }}
              placeholder="请输入手机号"
              maxLength={11} inputMode={mode === 'login' ? 'text' : 'numeric'} autoComplete="username" />
            {fieldErr.phone && <span className="field-error">{fieldErr.phone}</span>}
          </div>

          {mode === 'register' && (
            <div className="field">
              <label>昵称</label>
              <input value={nickname} onChange={(e) => { setNickname(e.target.value); setFieldErr((p) => ({ ...p, nickname: '' })); }}
                placeholder="请输入昵称" maxLength={20} />
              {fieldErr.nickname && <span className="field-error">{fieldErr.nickname}</span>}
            </div>
          )}

          <div className="field">
            <label>密码</label>
            <input type="password" value={password} onChange={(e) => { setPassword(e.target.value); setFieldErr((p) => ({ ...p, password: '' })); }}
              placeholder="请输入密码" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            {fieldErr.password && <span className="field-error">{fieldErr.password}</span>}
          </div>

          {mode === 'register' && (
            <div className="field">
              <label>确认密码</label>
              <input type="password" value={confirm} onChange={(e) => { setConfirm(e.target.value); setFieldErr((p) => ({ ...p, confirm: '' })); }}
                placeholder="再次输入密码" autoComplete="new-password" />
              {fieldErr.confirm && <span className="field-error">{fieldErr.confirm}</span>}
            </div>
          )}

          {error && <div className="notice notice-error">{error}</div>}
          <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '10px 0', marginTop: 6 }} disabled={busy}>
            {busy ? '处理中...' : mode === 'register' ? '注册并登录' : '登录'}
          </button>
        </form>
      </div>
    </div>
  );
}
