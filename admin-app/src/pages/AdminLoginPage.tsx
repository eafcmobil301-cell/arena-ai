import React, { useState } from 'react';
import { Shield, Lock, User, Mail, Sparkles } from 'lucide-react';
import { adminFetch, AdminApiError, setAdminCsrf } from '../lib/api';

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: string;
  permissions?: string[];
}

export function AdminLoginPage({ onLogin, needsSetup = false }: { onLogin: (a: AdminUser) => void; needsSetup?: boolean }) {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (needsSetup) {
      if (password.length < 8) {
        setErr('رمز عبور مدیر حداقل باید ۸ کاراکتر باشد.');
        return;
      }
      if (password !== confirmPassword) {
        setErr('رمز عبور و تکرار آن یکسان نیستند.');
        return;
      }
    }
    setBusy(true);
    try {
      const endpoint = needsSetup ? '/api/admin/auth/setup' : '/api/admin/auth/login';
      const payload = needsSetup ? { username, email, password } : { username, password };
      const res = await adminFetch<{ admin: AdminUser; csrfToken: string }>(endpoint, {
        method: 'POST',
        json: payload,
      });
      setAdminCsrf(res.csrfToken);
      onLogin(res.admin);
    } catch (e2) {
      setErr(e2 instanceof AdminApiError ? e2.message : 'خطا در ورود.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070B12] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-[#0D1422] border border-white/10 p-6 sm:p-8 shadow-2xl text-white">
        <div className="flex items-center gap-3 mb-6">
          <img src="/admin/logo-abrin.svg" alt="ابرین" className="h-11 w-11" />
          <div>
            <h1 className="text-lg font-black">{needsSetup ? 'راه‌اندازی اولیه پنل مدیریت' : 'پنل مدیریت ابرین'}</h1>
            <p className="text-xs text-emerald-400 ltr text-right">AbrinCloud Console • Isolated</p>
          </div>
        </div>

        <div className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 mb-6 ${
          needsSetup
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
            : 'bg-white/5 border-white/10 text-slate-300'
        }`}>
          {needsSetup ? <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" /> : <Shield className="h-4 w-4 text-emerald-400 shrink-0" />}
          {needsSetup
            ? 'سایت بدون نیاز به دیتابیس آماده است! فقط نام کاربری و رمز مدیر کل را برای اولین‌بار تعیین کنید.'
            : 'محیط مدیریتی کاملاً مجزا از سایت اصلی (ورود صرفاً برای مدیران)'}
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5">
              {needsSetup ? 'نام کاربری مدیر' : 'نام کاربری یا ایمیل مدیر'}
            </label>
            <div className="relative">
              <User className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                required
                minLength={needsSetup ? 3 : 1}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full rounded-xl bg-white/5 border border-white/15 focus:border-emerald-400 outline-none pr-10 pl-4 py-3 text-sm text-white ltr text-left"
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">ایمیل مدیر</label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@unlimited313.site"
                  className="w-full rounded-xl bg-white/5 border border-white/15 focus:border-emerald-400 outline-none pr-10 pl-4 py-3 text-sm text-white ltr text-left"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5">
              {needsSetup ? 'رمز عبور قوی (حداقل ۸ کاراکتر)' : 'رمز عبور'}
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={needsSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl bg-white/5 border border-white/15 focus:border-emerald-400 outline-none pr-10 pl-4 py-3 text-sm text-white ltr text-left"
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">تکرار رمز عبور</label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl bg-white/5 border border-white/15 focus:border-emerald-400 outline-none pr-10 pl-4 py-3 text-sm text-white ltr text-left"
                />
              </div>
            </div>
          )}

          {err && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 px-3.5 py-2.5 text-xs">{err}</div>}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 py-3.5 text-sm font-extrabold cursor-pointer"
          >
            {busy ? 'در حال بررسی...' : needsSetup ? 'ساخت حساب مدیر و ورود' : 'ورود به پنل مدیریت'}
          </button>
        </form>
        <div className="mt-6 text-center">
          <a href="/" className="text-xs text-slate-400 hover:text-emerald-400">بازگشت به سایت اصلی ←</a>
        </div>
      </div>
    </div>
  );
}
