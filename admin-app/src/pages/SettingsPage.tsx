import { useEffect, useState } from 'react';
import {
  CreditCard, Save, Download, Upload, KeyRound, Sliders, Cpu,
  HardDrive, RefreshCw, Trash2, ShieldAlert,
} from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, toFa } from '../lib/format';

interface SystemInfo {
  php_version: string;
  server_software: string;
  storage_engine: string;
  store_bytes: number;
  uploads_count: number;
  uploads_bytes: number;
  has_backup: boolean;
  storage_writable: boolean;
  server_time_utc: string;
  active_user_sessions: number;
  active_admin_sessions: number;
  counts: Record<string, number>;
  extensions: Record<string, boolean>;
}

interface SessData {
  admin_sessions: Array<{ id: number; username: string; full_name: string; ip: string; user_agent: string; created_at: string; is_current: boolean }>;
  user_sessions: Array<{ id: number; email: string; display_name: string; ip: string; user_agent: string; created_at: string }>;
}

const fmtBytes = (b: number) => {
  if (b < 1024) return `${toFa(b)} B`;
  if (b < 1024 * 1024) return `${toFa((b / 1024).toFixed(1))} KB`;
  return `${toFa((b / 1024 / 1024).toFixed(2))} MB`;
};

export function SettingsPage({ notify, onOpenBackup }: { notify: (t: string, ok?: boolean) => void; onOpenBackup?: () => void }) {
  const [tab, setTab] = useState<'billing' | 'site' | 'system' | 'backup' | 'security'>('billing');
  const [s, setS] = useState<Record<string, string>>({});
  const [sys, setSys] = useState<SystemInfo | null>(null);
  const [sess, setSess] = useState<SessData | null>(null);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    adminFetch<{ settings: Record<string, string> }>('/api/admin/settings').then((r) => setS(r.settings)).catch(() => {});
  }, []);

  const loadSystem = () => {
    adminFetch<SystemInfo>('/api/admin/system').then(setSys).catch(() => {});
    adminFetch<SessData>('/api/admin/sessions').then(setSess).catch(() => {});
  };

  useEffect(() => { if (tab === 'system') loadSystem(); }, [tab]);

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

  const revokeSess = async (kind: 'admin' | 'user', id: number) => {
    await adminFetch(`/api/admin/sessions/${kind}/${id}`, { method: 'DELETE' });
    notify('نشست لغو شد.');
    loadSystem();
  };

  const pruneSess = async () => {
    const r = await adminFetch<{ removed: number }>('/api/admin/sessions/prune', { method: 'POST' });
    notify(`${toFa(r.removed)} نشست منقضی پاکسازی شد.`);
    loadSystem();
  };

  const handleRestore = async (file: File | null) => {
    if (!file) return;
    if (!confirm('آیا مطمئن هستید؟ اطلاعات فعلی با فایل بکاپ جایگزین می‌شود (قبل از آن یک کپی ایمنی خودکار گرفته می‌شود).')) return;
    setRestoring(true);
    try {
      const fd = new FormData();
      fd.append('backup', file);
      fd.append('keep_session', '1');
      fd.append('restore_uploads', '1');
      const r = await adminFetch<{ message: string }>('/api/admin/backup/restore', { method: 'POST', body: fd });
      notify(r.message || 'بازگردانی انجام شد.');
    } catch (e) {
      notify(e instanceof AdminApiError ? e.message : 'فایل JSON معتبر نیست.', false);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">مرکز تنظیمات و کنترل سیستم</h1>
          <p className="text-xs text-slate-500 mt-1">کارت بانکی، حالت تعمیر، قوانین احراز هویت، نشست‌های فعال و پشتیبان‌گیری.</p>
        </div>
        <div className="inline-flex flex-wrap rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold gap-0.5">
          {[
            ['billing', 'کارت بانکی و مالی', CreditCard],
            ['site', 'سایت و قوانین', Sliders],
            ['system', 'سیستم و نشست‌ها', Cpu],
            ['backup', 'پشتیبان و بازگردانی', HardDrive],
            ['security', 'رمز عبور مدیر', KeyRound],
          ].map(([id, label, Icon]) => {
            const Ic = Icon as typeof CreditCard;
            return (
              <button key={id as string} onClick={() => setTab(id as typeof tab)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg cursor-pointer ${tab === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
                <Ic className="h-3.5 w-3.5" /> {label as string}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'billing' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><label className="font-bold block mb-1">شماره کارت ۱۶ رقمی (نمایش به کاربران)</label><input value={s.card_number || ''} onChange={(e) => set('card_number', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 ltr text-left font-mono text-sm" /></div>
            <div><label className="font-bold block mb-1">نام صاحب حساب</label><input value={s.card_holder || ''} onChange={(e) => set('card_holder', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5" /></div>
            <div><label className="font-bold block mb-1">نام بانک</label><input value={s.card_bank || ''} onChange={(e) => set('card_bank', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5" /></div>
            <div><label className="font-bold block mb-1">شماره شبا (اختیاری)</label><input value={s.card_sheba || ''} onChange={(e) => set('card_sheba', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 ltr text-left font-mono" /></div>
            <div><label className="font-bold block mb-1">حداقل شارژ (تومان)</label><input type="number" value={s.min_deposit || ''} onChange={(e) => set('min_deposit', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 ltr" /></div>
            <div><label className="font-bold block mb-1">حداکثر شارژ (تومان)</label><input type="number" value={s.max_deposit || ''} onChange={(e) => set('max_deposit', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 ltr" /></div>
            <div className="sm:col-span-2"><label className="font-bold block mb-1">راهنمای صفحه شارژ کیف پول</label><textarea rows={2} value={s.payment_instructions || ''} onChange={(e) => set('payment_instructions', e.target.value)} className="w-full rounded-xl border border-slate-300 p-3" /></div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100">
            <div><label className="font-bold block mb-1">تخفیف ۳ ماهه (٪)</label><input type="number" value={s.discount_3m || '5'} onChange={(e) => set('discount_3m', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
            <div><label className="font-bold block mb-1">تخفیف ۶ ماهه (٪)</label><input type="number" value={s.discount_6m || '10'} onChange={(e) => set('discount_6m', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
            <div><label className="font-bold block mb-1">تخفیف سالانه (٪)</label><input type="number" value={s.discount_12m || '15'} onChange={(e) => set('discount_12m', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
            <div><label className="font-bold block mb-1">نرخ مرجع دلار (تومان)</label><input type="number" value={s.usd_rate_toman || '287200'} onChange={(e) => set('usd_rate_toman', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
          </div>
          <button onClick={save} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 text-sm font-extrabold cursor-pointer"><Save className="h-4 w-4" /> ذخیره تنظیمات مالی</button>
        </div>
      )}

      {tab === 'site' && (
        <div className="space-y-5 text-xs">
          <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
            <h2 className="text-sm font-black text-slate-900">سوئیچ‌های کنترلی و قوانین سایت</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                ['maintenance_mode', 'حالت تعمیر و نگهداری (Maintenance)', 'سایت اصلی موقتاً بسته و پیام تعمیر نمایش داده می‌شود (/admin باز می‌ماند).', false],
                ['registration_enabled', 'امکان ثبت‌نام کاربر جدید', 'در صورت خاموش بودن، فقط کاربران فعلی می‌توانند وارد شوند.', true],
                ['kyc_required_for_purchase', 'الزام تأیید احراز هویت برای خرید VPS', 'تا پیش از تأیید مدیر، دکمه خرید قفل و API مسدود است.', true],
                ['national_code_strict', 'بررسی سخت‌گیرانه رقم کنترل کد ملی', 'خاموش = هر کد ملی ۱۰ رقمی پذیرفته می‌شود (پیشنهادی). روشن = چک الگوریتم ریاضی ایران.', false],
                ['announcement_enabled', 'نمایش نوار اعلان بالای سایت', 'بنر اطلاع‌رسانی در بالای صفحات عمومی نمایش داده می‌شود.', false],
                ['google_demo_enabled', 'پنجره انتخاب حساب آزمایشی گوگل', 'در سایت واقعی (بدون نیاز به ورود دمو) خاموش بگذارید.', false],
              ].map(([key, title, desc, defaultOn]) => {
                const checked = defaultOn ? s[key as string] !== '0' : s[key as string] === '1';
                return (
                  <label key={key as string} className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-colors ${checked ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/50'}`}>
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={checked} onChange={(e) => set(key as string, e.target.checked ? '1' : '0')} />
                    <div>
                      <div className="font-extrabold text-slate-900">{title as string}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">{desc as string}</div>
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div><label className="font-bold block mb-1">متن پیام حالت تعمیر</label><input value={s.maintenance_message || ''} onChange={(e) => set('maintenance_message', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
              <div><label className="font-bold block mb-1">متن نوار اعلان بالای سایت</label><input value={s.announcement_text || ''} onChange={(e) => set('announcement_text', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
            <h2 className="text-sm font-black text-slate-900">اطلاعات تماس و شبکه‌های اجتماعی</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><label className="font-bold block mb-1">نام برند</label><input value={s.brand_name || ''} onChange={(e) => set('brand_name', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
              <div><label className="font-bold block mb-1">شعار (Tagline)</label><input value={s.tagline || ''} onChange={(e) => set('tagline', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
              <div><label className="font-bold block mb-1">ساعات پاسخگویی</label><input value={s.support_hours || ''} onChange={(e) => set('support_hours', e.target.value)} placeholder="همه‌روزه ۹ تا ۲۴" className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
              <div><label className="font-bold block mb-1">تلفن پشتیبانی</label><input value={s.support_phone || ''} onChange={(e) => set('support_phone', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
              <div><label className="font-bold block mb-1">ایمیل پشتیبانی</label><input value={s.support_email || ''} onChange={(e) => set('support_email', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
              <div><label className="font-bold block mb-1">لینک تلگرام</label><input value={s.support_telegram || ''} onChange={(e) => set('support_telegram', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
              <div><label className="font-bold block mb-1">لینک واتساپ</label><input value={s.support_whatsapp || ''} onChange={(e) => set('support_whatsapp', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
              <div><label className="font-bold block mb-1">لینک اینستاگرام</label><input value={s.support_instagram || ''} onChange={(e) => set('support_instagram', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
            </div>
            <button onClick={save} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 text-sm font-extrabold cursor-pointer"><Save className="h-4 w-4" /> ذخیره تمام تنظیمات</button>
          </div>
        </div>
      )}

      {tab === 'system' && (
        <div className="space-y-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black">وضعیت لحظه‌ای سرور و فضای ذخیره‌سازی</h2>
            <div className="flex gap-2">
              <button onClick={pruneSess} className="rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold cursor-pointer">پاکسازی نشست‌های منقضی</button>
              <button onClick={loadSystem} className="inline-flex items-center gap-1 rounded-xl bg-slate-900 text-white px-3 py-2 font-bold cursor-pointer"><RefreshCw className="h-3.5 w-3.5" /> بروزرسانی</button>
            </div>
          </div>
          {sys && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-1.5">
                <div className="text-slate-400">موتور اجرا</div>
                <div className="font-black text-slate-900 ltr text-right">{sys.php_version}</div>
                <div className="text-[11px] text-emerald-700 font-bold">{sys.storage_engine}</div>
              </div>
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-1.5">
                <div className="text-slate-400">حجم فایل داده / آپلودها</div>
                <div className="font-black text-slate-900">{fmtBytes(sys.store_bytes)} / {fmtBytes(sys.uploads_bytes)}</div>
                <div className="text-[11px] text-slate-500">{toFa(sys.uploads_count)} فایل آپلودشده • بکاپ خودکار: {sys.has_backup ? 'فعال ✓' : '—'}</div>
              </div>
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-1.5">
                <div className="text-slate-400">نشست‌های آنلاین فعال</div>
                <div className="font-black text-slate-900">{toFa(sys.active_admin_sessions)} مدیر • {toFa(sys.active_user_sessions)} کاربر</div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {Object.entries(sys.extensions).map(([k, ok]) => (
                    <span key={k} className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{k}{ok ? '✓' : '✗'}</span>
                  ))}
                </div>
              </div>
            </div>
          )}
          {sess && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
                <h3 className="font-extrabold">نشست‌های فعال مدیران ({toFa(sess.admin_sessions.length)})</h3>
                {sess.admin_sessions.map((x) => (
                  <div key={x.id} className="rounded-xl bg-slate-50 border border-slate-100 p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold">{x.username} {x.is_current && <span className="text-[10px] text-emerald-700">(فعلی)</span>}</div>
                      <div className="text-[10px] text-slate-500 ltr text-right font-mono">{x.ip} • {fmtDate(x.created_at)}</div>
                    </div>
                    {!x.is_current && <button onClick={() => revokeSess('admin', x.id)} className="text-rose-600 p-1.5 hover:bg-rose-50 rounded-lg cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>}
                  </div>
                ))}
              </div>
              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5 max-h-96 overflow-y-auto">
                <h3 className="font-extrabold">نشست‌های فعال کاربران ({toFa(sess.user_sessions.length)})</h3>
                {!sess.user_sessions.length && <div className="text-slate-400 py-4 text-center">نشست فعالی وجود ندارد.</div>}
                {sess.user_sessions.map((x) => (
                  <div key={x.id} className="rounded-xl bg-slate-50 border border-slate-100 p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold truncate">{x.display_name || x.email}</div>
                      <div className="text-[10px] text-slate-500 ltr text-right font-mono">{x.ip} • {fmtDate(x.created_at)}</div>
                    </div>
                    <button onClick={() => revokeSess('user', x.id)} className="text-rose-600 p-1.5 hover:bg-rose-50 rounded-lg cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'backup' && (
        <div className="space-y-4">
          {onOpenBackup && (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-bold text-emerald-900">بخش اختصاصی و کامل «دانلود و دادن بکاپ» (همراه با عکس مدارک، خروجی اکسل شماره‌ها و پیش‌نمایش) در منوی اصلی اضافه شده است.</span>
              <button onClick={onOpenBackup} className="rounded-xl bg-emerald-600 text-white px-4 py-2 font-extrabold cursor-pointer">ورود به بخش دانلود و دادن بکاپ</button>
            </div>
          )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
          <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-3 flex flex-col justify-between">
            <div>
              <h2 className="text-sm font-black flex items-center gap-2"><Download className="h-4 w-4 text-emerald-600" /> دانلود نسخه پشتیبان کامل (JSON)</h2>
              <p className="text-slate-500 mt-1.5 leading-relaxed">شامل تمام کاربران، شماره‌ها، مدیران، سفارش‌ها، پلن‌ها، کدهای تخفیف، رسیدها، تیکت‌ها، مقالات، تنظیمات و فایل‌ها است.</p>
            </div>
            <a href="/api/admin/backup?full=1" className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-3 font-extrabold">
              <Download className="h-4 w-4" /> دانلود فایل بکاپ کامل
            </a>
          </div>
          <div className="rounded-2xl bg-white border border-amber-200 p-6 space-y-3 flex flex-col justify-between">
            <div>
              <h2 className="text-sm font-black flex items-center gap-2 text-amber-900"><ShieldAlert className="h-4 w-4 text-amber-600" /> بازگردانی از فایل پشتیبان (Restore)</h2>
              <p className="text-slate-500 mt-1.5 leading-relaxed">فایل JSON بکاپ قبلی را انتخاب کنید. پیش از بازگردانی، یک کپی ایمنی خودکار از وضعیت فعلی در پوشه خصوصی <code className="ltr">_storage</code> ذخیره می‌شود.</p>
            </div>
            <label className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 py-3 font-extrabold cursor-pointer">
              <Upload className="h-4 w-4" /> {restoring ? 'در حال بازگردانی...' : 'انتخاب فایل JSON و بازگردانی'}
              <input type="file" accept=".json,application/json" className="hidden" disabled={restoring} onChange={(e) => handleRestore(e.target.files?.[0] || null)} />
            </label>
          </div>
        </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-3 text-xs max-w-md">
          <div className="flex items-center gap-2 text-sm font-extrabold"><KeyRound className="h-4 w-4 text-emerald-600" /> تغییر رمز عبور حساب فعلی شما</div>
          <input type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)} placeholder="رمز فعلی" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr text-left" />
          <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="رمز جدید (حداقل ۸ کاراکتر)" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr text-left" />
          <button onClick={changePw} className="rounded-xl bg-slate-900 hover:bg-emerald-600 text-white px-5 py-2.5 font-bold cursor-pointer">تغییر رمز عبور</button>
        </div>
      )}
    </div>
  );
}
