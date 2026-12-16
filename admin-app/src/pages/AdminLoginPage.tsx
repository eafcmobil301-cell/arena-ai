import React, { useState } from 'react';
import { Shield, Lock, User } from 'lucide-react';
import { adminFetch, AdminApiError, setAdminCsrf } from '../lib/api';

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: string;
}

export function AdminLoginPage({ onLogin }: { onLogin: (a: AdminUser) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const res = await adminFetch<{ admin: AdminUser; csrfToken: string }>('/api/admin/auth/login', {
        method: 'POST',
        json: { username, password },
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
      <div className="w-full max-w-md rounded-3xl bg-[#0D1422] border border-white/10 p-8 shadow-2xl text-white">
        <div className="flex items-center gap-3 mb-6">
          <img src="/admin/logo-abrin.svg" alt="ابرین" className="h-11 w-11" />
          <div>
            <h1 className="text-lg font-black">پنل مدیریت ابرین</h1>
            <p className="text-xs text-emerald-400 ltr text-right">AbrinCloud Console • Isolated</p>
          </div>
        </div>

        <div className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 text-xs text-slate-300 flex items-center gap-2 mb-6">
          <Shield className="h-4 w-4 text-emerald-400 shrink-0" />
          محیط مدیریتی کاملاً مجزا از سایت اصلی (ورود صرفاً برای مدیران)
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5">نام کاربری یا ایمیل مدیر</label>
            <div className="relative">
              <User className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full rounded-xl bg-white/5 border border-white/15 focus:border-emerald-400 outline-none pr-10 pl-4 py-3 text-sm text-white ltr text-left"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5">رمز عبور</label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl bg-white/5 border border-white/15 focus:border-emerald-400 outline-none pr-10 pl-4 py-3 text-sm text-white ltr text-left"
              />
            </div>
          </div>
          {err && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 px-3.5 py-2.5 text-xs">{err}</div>}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 py-3.5 text-sm font-extrabold cursor-pointer"
          >
            {busy ? 'در حال بررسی...' : 'ورود به پنل مدیریت'}
          </button>
        </form>
        <div className="mt-6 text-center">
          <a href="/" className="text-xs text-slate-400 hover:text-emerald-400">بازگشت به سایت اصلی ←</a>
        </div>
      </div>
    </div>
  );
}
