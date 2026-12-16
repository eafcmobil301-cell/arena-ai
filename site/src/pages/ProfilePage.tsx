import React, { useState } from 'react';
import { DashboardShell } from '../components/layout/DashboardShell';
import { useApp } from '../lib/auth';
import { apiFetch, ApiError, type User } from '../lib/api';
import { useToast } from '../components/ui/Toast';

export function ProfilePage() {
  const { user, setUser } = useApp();
  const { push } = useToast();
  const [name, setName] = useState(user?.display_name || '');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [busy, setBusy] = useState(false);

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ user: User }>('/api/auth/profile', { method: 'PATCH', json: { display_name: name } });
      setUser(res.user);
      push('success', 'نام نمایشی بروزرسانی شد.');
    } catch (e2) {
      push('error', e2 instanceof ApiError ? e2.message : 'خطا');
    } finally { setBusy(false); }
  };

  const savePw = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/auth/change-password', { method: 'POST', json: { current_password: curPw, new_password: newPw } });
      setCurPw(''); setNewPw('');
      push('success', 'رمز عبور با موفقیت تغییر یافت.');
    } catch (e2) {
      push('error', e2 instanceof ApiError ? e2.message : 'خطا');
    } finally { setBusy(false); }
  };

  return (
    <DashboardShell title="پروفایل و امنیت">
      <div className="max-w-xl mx-auto space-y-6">
        <form onSubmit={saveName} className="rounded-3xl bg-white border border-slate-200 p-6 space-y-4">
          <h2 className="text-lg font-black text-slate-950">اطلاعات حساب</h2>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">ایمیل</label>
            <input disabled value={user?.email || ''} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm ltr text-left text-slate-500" />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">نام نمایشی</label>
            <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm" />
          </div>
          <button disabled={busy} className="rounded-xl bg-slate-900 text-white px-5 py-2.5 text-sm font-bold cursor-pointer">ذخیره نام</button>
        </form>

        <form onSubmit={savePw} className="rounded-3xl bg-white border border-slate-200 p-6 space-y-4">
          <h2 className="text-lg font-black text-slate-950">تغییر رمز عبور</h2>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">رمز عبور فعلی</label>
            <input type="password" required value={curPw} onChange={(e) => setCurPw(e.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm ltr text-left" />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">رمز عبور جدید (حداقل ۶ کاراکتر)</label>
            <input type="password" required minLength={6} value={newPw} onChange={(e) => setNewPw(e.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm ltr text-left" />
          </div>
          <button disabled={busy} className="rounded-xl bg-emerald-600 text-white px-5 py-2.5 text-sm font-bold cursor-pointer">تغییر رمز عبور</button>
        </form>
      </div>
    </DashboardShell>
  );
}
