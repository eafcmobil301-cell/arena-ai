import { useEffect, useState } from 'react';
import { ShieldCheck, Plus, Pencil, Trash2, X, Check } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, toFa } from '../lib/format';

interface AdminRec {
  id?: number;
  username: string;
  email: string;
  full_name: string;
  role: 'superadmin' | 'finance' | 'support' | 'kyc_reviewer' | 'custom';
  is_active: boolean;
  permissions: string[];
  password?: string;
  last_login_at?: string | null;
}

const ROLE_LABELS: Record<string, { label: string; cls: string }> = {
  superadmin: { label: 'مدیر کل (دسترسی کامل)', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  finance: { label: 'مالی و پرداخت', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  support: { label: 'پشتیبانی و تیکت', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  kyc_reviewer: { label: 'بررسی احراز هویت', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  custom: { label: 'دسترسی سفارشی', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const ROLE_PRESETS: Record<string, string[]> = {
  superadmin: ['overview', 'deposits', 'kyc', 'orders', 'plans', 'users', 'tickets', 'transactions', 'coupons', 'notifications', 'seo', 'settings', 'admins', 'logs', 'backup'],
  finance: ['overview', 'deposits', 'transactions', 'orders', 'coupons'],
  support: ['overview', 'tickets', 'users', 'orders', 'notifications'],
  kyc_reviewer: ['overview', 'kyc', 'users', 'tickets'],
};

const PERM_META: Array<[string, string]> = [
  ['overview', 'داشبورد و آمار کلی'],
  ['deposits', 'پرداخت‌ها و رسیدها'],
  ['kyc', 'احراز هویت (KYC)'],
  ['orders', 'سفارش‌ها و تحویل VPS'],
  ['plans', 'تعرفه‌ها و سیستم‌عامل'],
  ['users', 'کاربران و پرونده ۳۶۰°'],
  ['tickets', 'تیکت‌های پشتیبانی'],
  ['transactions', 'دفتر کل تراکنش‌ها'],
  ['coupons', 'کدهای تخفیف'],
  ['notifications', 'اعلان‌ها و پیام همگانی'],
  ['seo', 'سئو، وبلاگ و FAQ'],
  ['settings', 'کارت بانکی، تنظیمات و سیستم'],
  ['admins', 'مدیریت مدیران و نقش‌ها'],
  ['logs', 'گزارش عملیات (Audit Log)'],
  ['backup', 'پشتیبان‌گیری و بازگردانی'],
];

const EMPTY: AdminRec = {
  username: '', email: '', full_name: '', role: 'support', is_active: true,
  permissions: [...ROLE_PRESETS.support], password: '',
};

export function AdminsPage({ notify, currentAdminId }: { notify: (t: string, ok?: boolean) => void; currentAdminId: number }) {
  const [rows, setRows] = useState<AdminRec[]>([]);
  const [edit, setEdit] = useState<AdminRec | null>(null);

  const load = () => {
    adminFetch<{ admins: AdminRec[] }>('/api/admin/admins').then((r) => setRows(r.admins)).catch((e) => {
      if (e instanceof AdminApiError) notify(e.message, false);
    });
  };
  useEffect(load, []);

  const changeRole = (role: AdminRec['role']) => {
    if (!edit) return;
    setEdit({
      ...edit,
      role,
      permissions: ROLE_PRESETS[role] ? [...ROLE_PRESETS[role]] : edit.permissions,
    });
  };

  const togglePerm = (perm: string) => {
    if (!edit || edit.role === 'superadmin') return;
    const has = edit.permissions.includes(perm);
    setEdit({
      ...edit,
      role: 'custom',
      permissions: has ? edit.permissions.filter((p) => p !== perm) : [...edit.permissions, perm],
    });
  };

  const save = async () => {
    if (!edit) return;
    try {
      if (edit.id) {
        await adminFetch(`/api/admin/admins/${edit.id}`, { method: 'PUT', json: edit });
        notify('اطلاعات و سطح دسترسی مدیر بروزرسانی شد.');
      } else {
        await adminFetch('/api/admin/admins', { method: 'POST', json: edit });
        notify('مدیر جدید ایجاد شد.');
      }
      setEdit(null);
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const del = async (a: AdminRec) => {
    if (!a.id || !confirm(`حساب مدیر «${a.username}» حذف شود؟`)) return;
    try {
      await adminFetch(`/api/admin/admins/${a.id}`, { method: 'DELETE' });
      notify('مدیر حذف شد.');
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950 flex items-center gap-2"><ShieldCheck className="h-6 w-6 text-emerald-600" /> مدیران و سطح دسترسی‌ها (RBAC)</h1>
          <p className="text-xs text-slate-500 mt-1">می‌توانید چند مدیر/اپراتور تعریف کنید و دقیقاً مشخص کنید هرکدام به کدام بخش‌ها دسترسی داشته باشند.</p>
        </div>
        <button onClick={() => setEdit({ ...EMPTY })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-extrabold cursor-pointer">
          <Plus className="h-4 w-4" /> افزودن مدیر جدید
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {rows.map((a) => {
          const rm = ROLE_LABELS[a.role] || ROLE_LABELS.custom;
          return (
            <div key={a.id} className={`rounded-2xl bg-white border p-5 space-y-3 ${a.is_active ? 'border-slate-200' : 'border-rose-200 bg-rose-50/30 opacity-80'}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-black text-slate-950 text-sm">{a.full_name} {a.id === currentAdminId && <span className="text-[10px] bg-slate-900 text-white px-1.5 py-0.5 rounded">شما</span>}</div>
                  <div className="text-xs text-slate-500 ltr text-right font-mono">@{a.username}</div>
                  <div className="text-[11px] text-slate-400 ltr text-right">{a.email}</div>
                </div>
                <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold shrink-0 ${rm.cls}`}>{rm.label}</span>
              </div>
              <div className="text-[11px] text-slate-600 flex items-center justify-between border-t border-slate-100 pt-2.5">
                <span>دسترسی‌ها: <strong>{a.role === 'superadmin' ? 'همه بخش‌ها' : `${toFa(a.permissions.length)} بخش`}</strong></span>
                <span className={a.is_active ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>{a.is_active ? 'فعال' : 'غیرفعال'}</span>
              </div>
              <div className="text-[11px] text-slate-400">آخرین ورود: {fmtDate(a.last_login_at)}</div>
              <div className="flex gap-2 pt-1">
                <button onClick={() => setEdit({ ...a, password: '' })} className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 hover:bg-slate-50 py-2 text-xs font-bold cursor-pointer">
                  <Pencil className="h-3.5 w-3.5" /> ویرایش دسترسی
                </button>
                {a.id !== currentAdminId && (
                  <button onClick={() => del(a)} className="rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 px-3 py-2 cursor-pointer">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {edit && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setEdit(null)}>
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-black">{edit.id ? `ویرایش مدیر — ${edit.username}` : 'ایجاد مدیر جدید'}</h2>
              <button onClick={() => setEdit(null)} className="cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {!edit.id && (
                <div><label className="font-bold block mb-1">نام کاربری (انگلیسی) *</label><input value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value })} placeholder="operator1" className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" /></div>
              )}
              <div><label className="font-bold block mb-1">نام و نام خانوادگی</label><input value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
              <div><label className="font-bold block mb-1">ایمیل</label><input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
              <div><label className="font-bold block mb-1">{edit.id ? 'رمز عبور جدید (اختیاری)' : 'رمز عبور (حداقل ۸ کاراکتر) *'}</label><input type="password" value={edit.password || ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
              <div>
                <label className="font-bold block mb-1">نقش پیش‌فرض</label>
                <select value={edit.role} onChange={(e) => changeRole(e.target.value as AdminRec['role'])} className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white">
                  <option value="superadmin">مدیر کل (دسترسی کامل به همه چیز)</option>
                  <option value="finance">مالی (رسیدها، تراکنش‌ها، سفارش‌ها، تخفیف)</option>
                  <option value="support">پشتیبانی (تیکت، کاربران، سفارش‌ها، اعلان)</option>
                  <option value="kyc_reviewer">بررسی احراز هویت (KYC، کاربران، تیکت)</option>
                  <option value="custom">سفارشی (انتخاب دستی زیر)</option>
                </select>
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 font-bold cursor-pointer bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 w-full">
                  <input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} />
                  حساب مدیر فعال باشد
                </label>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-xs font-extrabold text-slate-800">دسترسی‌های جزئی هر بخش {edit.role === 'superadmin' && <span className="text-emerald-600">(مدیر کل همه تیک‌ها را دارد)</span>}</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {PERM_META.map(([key, label]) => {
                  const checked = edit.role === 'superadmin' || edit.permissions.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={edit.role === 'superadmin'}
                      onClick={() => togglePerm(key)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-right text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-75 ${
                        checked ? 'bg-emerald-50 border-emerald-400 text-emerald-950' : 'bg-white border-slate-200 text-slate-500'
                      }`}
                    >
                      <span className={`h-4 w-4 rounded flex items-center justify-center shrink-0 ${checked ? 'bg-emerald-600 text-white' : 'border border-slate-300'}`}>
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button onClick={save} className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-3 text-sm font-extrabold cursor-pointer">
              ذخیره مدیر
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
