import { useEffect, useState } from 'react';
import { CreditCard, Save, Download, KeyRound } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';

export function SettingsPage({ notify }: { notify: (t: string, ok?: boolean) => void }) {
  const [s, setS] = useState<Record<string, string>>({});
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');

  useEffect(() => {
    adminFetch<{ settings: Record<string, string> }>('/api/admin/settings').then((r) => setS(r.settings)).catch(() => {});
  }, []);

  const set = (k: string, v: string) => setS((p) => ({ ...p, [k]: v }));

  const save = async () => {
    try {
      await adminFetch('/api/admin/settings', { method: 'PUT', json: { settings: s } });
      notify('تنظیمات با موفقیت ذخیره شد و بلافاصله روی سایت اصلی اعمال گردید.');
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const changePw = async () => {
    try {
      await adminFetch('/api/admin/auth/change-password', { method: 'POST', json: { current_password: curPw, new_password: newPw } });
      setCurPw(''); setNewPw('');
      notify('رمز عبور مدیر تغییر یافت.');
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <h1 className="text-2xl font-black text-slate-950">تنظیمات پرداخت، شماره کارت و سایت</h1>

      {/* Bank Card Settings */}
      <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="flex items-center gap-2 text-base font-extrabold text-slate-950">
          <CreditCard className="h-5 w-5 text-emerald-600" />
          شماره کارت بانکی و قوانین شارژ کیف پول
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div><label className="font-bold block mb-1">شماره کارت ۱۶ رقمی (نمایش به کاربران)</label><input value={s.card_number || ''} onChange={(e) => set('card_number', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 ltr text-left font-mono text-sm" /></div>
          <div><label className="font-bold block mb-1">نام و نام خانوادگی صاحب حساب</label><input value={s.card_holder || ''} onChange={(e) => set('card_holder', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5" /></div>
          <div><label className="font-bold block mb-1">نام بانک</label><input value={s.card_bank || ''} onChange={(e) => set('card_bank', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5" /></div>
          <div><label className="font-bold block mb-1">شماره شبا (اختیاری)</label><input value={s.card_sheba || ''} onChange={(e) => set('card_sheba', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 ltr text-left font-mono" /></div>
          <div><label className="font-bold block mb-1">حداقل شارژ (تومان)</label><input type="number" value={s.min_deposit || ''} onChange={(e) => set('min_deposit', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 ltr" /></div>
          <div><label className="font-bold block mb-1">حداکثر شارژ (تومان)</label><input type="number" value={s.max_deposit || ''} onChange={(e) => set('max_deposit', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 ltr" /></div>
          <div className="sm:col-span-2"><label className="font-bold block mb-1">راهنمای صفحه شارژ</label><textarea rows={2} value={s.payment_instructions || ''} onChange={(e) => set('payment_instructions', e.target.value)} className="w-full rounded-xl border border-slate-300 p-3" /></div>
        </div>
      </div>

      {/* Discounts & Support */}
      <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
        <h2 className="text-base font-extrabold text-slate-950">تخفیف دوره‌ای و اطلاعات پشتیبانی</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div><label className="font-bold block mb-1">تخفیف ۳ ماهه (٪)</label><input type="number" value={s.discount_3m || '5'} onChange={(e) => set('discount_3m', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
          <div><label className="font-bold block mb-1">تخفیف ۶ ماهه (٪)</label><input type="number" value={s.discount_6m || '10'} onChange={(e) => set('discount_6m', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
          <div><label className="font-bold block mb-1">تخفیف سالانه (٪)</label><input type="number" value={s.discount_12m || '15'} onChange={(e) => set('discount_12m', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
          <div><label className="font-bold block mb-1">تلفن پشتیبانی</label><input value={s.support_phone || ''} onChange={(e) => set('support_phone', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
          <div><label className="font-bold block mb-1">ایمیل پشتیبانی</label><input value={s.support_email || ''} onChange={(e) => set('support_email', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
          <div><label className="font-bold block mb-1">لینک تلگرام</label><input value={s.support_telegram || ''} onChange={(e) => set('support_telegram', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
        </div>
        <button onClick={save} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 text-sm font-extrabold cursor-pointer">
          <Save className="h-4 w-4" /> ذخیره تمام تنظیمات
        </button>
      </div>

      {/* Security & Backup */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-3 text-xs">
          <div className="flex items-center gap-2 text-sm font-extrabold"><KeyRound className="h-4 w-4 text-emerald-600" /> تغییر رمز عبور مدیر</div>
          <input type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)} placeholder="رمز فعلی" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr text-left" />
          <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="رمز جدید (حداقل ۸ کاراکتر)" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr text-left" />
          <button onClick={changePw} className="rounded-xl bg-slate-900 text-white px-4 py-2.5 font-bold cursor-pointer">تغییر رمز</button>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-3 text-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-extrabold mb-2"><Download className="h-4 w-4 text-emerald-600" /> پشتیبان‌گیری از اطلاعات سایت</div>
            <p className="text-slate-500 leading-relaxed">دریافت نسخه کامل فایل بکاپ (کاربران، سفارش‌ها، پلن‌ها، رسیدها و تنظیمات).</p>
          </div>
          <a href="/api/admin/backup" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 hover:bg-slate-50 py-2.5 font-bold text-slate-800">
            <Download className="h-4 w-4" /> دانلود فایل بکاپ
          </a>
        </div>
      </div>
    </div>
  );
}
