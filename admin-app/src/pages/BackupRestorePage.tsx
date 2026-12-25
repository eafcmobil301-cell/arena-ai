import React, { useEffect, useState } from 'react';
import {
  DatabaseBackup, Download, Upload, FileSpreadsheet, HardDrive, RotateCcw,
  Trash2, CheckCircle2, AlertTriangle, ShieldCheck, Users, Phone, Server,
  FolderArchive, RefreshCw, Sparkles, FileJson,
} from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, toFa } from '../lib/format';

interface Snapshot {
  name: string;
  kind: 'auto_pre_restore' | 'manual';
  bytes: number;
  created_at: string;
}

interface BackupInfo {
  store_bytes: number;
  uploads_count: number;
  uploads_bytes: number;
  upload_max_filesize: string;
  post_max_size: string;
  last_backup_at: string;
  last_restore_at: string;
  counts: {
    users: number;
    phones: number;
    kyc: number;
    orders: number;
    deposits: number;
    transactions: number;
    tickets: number;
    plans: number;
    os_images: number;
    coupons: number;
    notifications: number;
    blog_posts: number;
    faqs: number;
    admins: number;
    settings: number;
  };
  snapshots: Snapshot[];
}

interface ParsedPreview {
  file: File;
  isFull: boolean;
  exportedAt: string;
  domain: string;
  users: number;
  phones: number;
  kyc: number;
  orders: number;
  deposits: number;
  tickets: number;
  plans: number;
  coupons: number;
  admins: number;
  uploads: number;
}

interface RestoreResult {
  ok: boolean;
  snapshot_created?: string;
  session_kept?: boolean;
  restored: Record<string, number>;
  message: string;
}

const fmtBytes = (b: number) => {
  if (!b || b < 1024) return `${toFa(b || 0)} B`;
  if (b < 1024 * 1024) return `${toFa((b / 1024).toFixed(1))} KB`;
  return `${toFa((b / 1024 / 1024).toFixed(2))} MB`;
};

export function BackupRestorePage({
  notify,
  onChanged,
}: {
  notify: (t: string, ok?: boolean) => void;
  onChanged: () => void;
}) {
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [snapBusy, setSnapBusy] = useState(false);

  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<ParsedPreview | null>(null);
  const [parseErr, setParseErr] = useState('');
  const [keepSession, setKeepSession] = useState(true);
  const [restoreUploads, setRestoreUploads] = useState(true);
  const [restoring, setRestoring] = useState(false);
  const [result, setResult] = useState<RestoreResult | null>(null);

  const load = () => {
    adminFetch<BackupInfo>('/api/admin/backup/info')
      .then(setInfo)
      .catch((e) => { if (e instanceof AdminApiError) notify(e.message, false); })
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const inspectFile = async (file: File | null) => {
    setParseErr('');
    setResult(null);
    setPreview(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json') && file.type && !file.type.includes('json')) {
      setParseErr('لطفاً فقط فایل بکاپ با پسوند .json انتخاب کنید.');
      return;
    }
    try {
      const txt = await file.text();
      const raw = JSON.parse(txt);
      const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw;
      for (const req of ['settings', 'users', 'vps_plans', 'admin_users']) {
        if (!data || typeof data[req] !== 'object' || data[req] === null || (req !== 'settings' && !Array.isArray(data[req]))) {
          setParseErr(`فایل انتخاب‌شده یک بکاپ معتبر اَبرین نیست (بخش «${req}» یافت نشد).`);
          return;
        }
      }
      if (!data.admin_users.length) {
        setParseErr('فایل بکاپ باید حداقل یک حساب مدیر داشته باشد.');
        return;
      }
      const kycArr = Array.isArray(data.kyc_submissions) ? data.kyc_submissions : [];
      const phones = new Set(kycArr.map((k: { mobile?: string }) => String(k?.mobile || '').replace(/\D/g, '')).filter(Boolean)).size;
      const uploadsObj = data._uploads && typeof data._uploads === 'object' ? data._uploads : {};
      const meta = data._backup_meta || {};
      setPreview({
        file,
        isFull: Boolean(meta.full || Object.keys(uploadsObj).length > 0),
        exportedAt: String(meta.exported_at || ''),
        domain: String(meta.domain || data.settings?.domain || ''),
        users: data.users.length,
        phones,
        kyc: kycArr.length,
        orders: Array.isArray(data.vps_orders) ? data.vps_orders.length : 0,
        deposits: Array.isArray(data.wallet_deposits) ? data.wallet_deposits.length : 0,
        tickets: Array.isArray(data.tickets) ? data.tickets.length : 0,
        plans: data.vps_plans.length,
        coupons: Array.isArray(data.coupons) ? data.coupons.length : 0,
        admins: data.admin_users.length,
        uploads: Object.keys(uploadsObj).length,
      });
    } catch {
      setParseErr('فایل JSON خراب یا ناقص است و قابل خواندن نیست.');
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0] || null;
    inspectFile(f);
  };

  const runRestore = async () => {
    if (!preview) return;
    const ok = confirm(
      `آیا مطمئن هستید؟\nتمام اطلاعات فعلی سایت با محتوای فایل «${preview.file.name}» جایگزین می‌شود.\n(قبل از جایگزینی، یک بکاپ ایمنی خودکار روی سرور ذخیره می‌شود.)`
    );
    if (!ok) return;
    setRestoring(true);
    setParseErr('');
    try {
      const fd = new FormData();
      fd.append('backup', preview.file);
      fd.append('keep_session', keepSession ? '1' : '0');
      fd.append('restore_uploads', restoreUploads ? '1' : '0');
      const r = await adminFetch<RestoreResult>('/api/admin/backup/restore', {
        method: 'POST',
        body: fd,
      });
      setResult(r);
      setPreview(null);
      notify('تمام اطلاعات بکاپ با موفقیت روی سایت پیاده شد!');
      if (r.session_kept === false) {
        setTimeout(() => window.location.reload(), 1800);
      } else {
        load();
        onChanged();
      }
    } catch (e) {
      setParseErr(e instanceof AdminApiError ? e.message : 'خطا در پیاده‌سازی فایل بکاپ.');
      notify('خطا در بازگردانی بکاپ', false);
    } finally {
      setRestoring(false);
    }
  };

  const createSnapshot = async () => {
    setSnapBusy(true);
    try {
      const r = await adminFetch<{ message: string }>('/api/admin/backup/snapshot', { method: 'POST' });
      notify(r.message || 'بکاپ فوری روی سرور ذخیره شد.');
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
    finally { setSnapBusy(false); }
  };

  const restoreSnapshot = async (name: string) => {
    if (!confirm(`سایت به وضعیت اسنپ‌شات «${name}» برگردانده شود؟`)) return;
    setRestoring(true);
    try {
      const r = await adminFetch<RestoreResult>(`/api/admin/backup/snapshots/${encodeURIComponent(name)}/restore`, { method: 'POST' });
      setResult(r);
      notify('سایت با موفقیت به اسنپ‌شات انتخابی بازگردانده شد.');
      load();
      onChanged();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
    finally { setRestoring(false); }
  };

  const deleteSnapshot = async (name: string) => {
    if (!confirm(`فایل اسنپ‌شات «${name}» از سرور حذف شود؟`)) return;
    await adminFetch(`/api/admin/backup/snapshots/${encodeURIComponent(name)}`, { method: 'DELETE' });
    notify('اسنپ‌شات حذف شد.');
    load();
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950 flex items-center gap-2.5">
            <span className="h-10 w-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <DatabaseBackup className="h-5 w-5" />
            </span>
            دانلود و دادن بکاپ فایل
          </h1>
          <p className="text-xs text-slate-500 mt-1.5">
            از تمام اطلاعات و شماره‌های سایت یکجا خروجی بگیرید، یا فایل بکاپ را وارد کنید تا کل سایت به‌صورت خودکار روی هاست پیاده شود.
          </p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 cursor-pointer">
          <RefreshCw className="h-3.5 w-3.5" /> بروزرسانی آمار
        </button>
      </div>

      {/* Live Stats Strip */}
      {info && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {[
            { icon: Users, label: 'کل کاربران', val: toFa(info.counts.users), sub: `${toFa(info.counts.admins)} مدیر`, cls: 'text-indigo-600 bg-indigo-50' },
            { icon: Phone, label: 'شماره‌های ثبت‌شده', val: toFa(info.counts.phones), sub: `${toFa(info.counts.kyc)} پرونده KYC`, cls: 'text-emerald-600 bg-emerald-50' },
            { icon: Server, label: 'سفارش / رسید', val: `${toFa(info.counts.orders)} / ${toFa(info.counts.deposits)}`, sub: `${toFa(info.counts.tickets)} تیکت`, cls: 'text-sky-600 bg-sky-50' },
            { icon: FolderArchive, label: 'فایل‌ها و مدارک', val: toFa(info.uploads_count), sub: fmtBytes(info.uploads_bytes), cls: 'text-amber-600 bg-amber-50' },
            { icon: HardDrive, label: 'حجم اطلاعات سایت', val: fmtBytes(info.store_bytes), sub: info.last_backup_at ? `آخرین: ${fmtDate(info.last_backup_at, false)}` : 'هنوز بکاپ گرفته نشده', cls: 'text-slate-700 bg-slate-100' },
          ].map((c) => {
            const Ic = c.icon;
            return (
              <div key={c.label} className="rounded-2xl bg-white border border-slate-200 p-4 flex items-center gap-3">
                <span className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${c.cls}`}>
                  <Ic className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 font-semibold truncate">{c.label}</div>
                  <div className="text-base font-black text-slate-950 tabular-nums">{c.val}</div>
                  <div className="text-[10px] text-slate-400 truncate">{c.sub}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Restore Success Banner */}
      {result && (
        <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-300 p-5 space-y-3">
          <div className="flex items-center gap-2 text-emerald-900 font-black text-sm">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            {result.message}
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-bold text-emerald-900">
            <span className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1">کاربران: {toFa(result.restored.users || 0)}</span>
            <span className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1">شماره‌ها: {toFa(result.restored.phones || 0)}</span>
            <span className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1">سفارش‌ها: {toFa(result.restored.orders || 0)}</span>
            <span className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1">رسیدها: {toFa(result.restored.deposits || 0)}</span>
            <span className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1">تیکت‌ها: {toFa(result.restored.tickets || 0)}</span>
            <span className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1">پلن‌ها: {toFa(result.restored.plans || 0)}</span>
            <span className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1">کد تخفیف: {toFa(result.restored.coupons || 0)}</span>
            <span className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1">فایل‌ها/عکس‌ها: {toFa(result.restored.uploads || 0)}</span>
          </div>
          {result.snapshot_created && (
            <div className="text-[11px] text-emerald-800">
              یک کپی ایمنی از اطلاعات قبلی قبل از بازگردانی با نام <code className="ltr font-mono bg-white px-1.5 py-0.5 rounded">{result.snapshot_created}</code> روی سرور ذخیره شد.
            </div>
          )}
          {result.session_kept === false && (
            <div className="text-xs font-bold text-amber-800">حساب مدیر تغییر کرده است؛ در حال انتقال به صفحه ورود...</div>
          )}
        </div>
      )}

      {/* Two Main Columns: Download Backup vs Import/Restore Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. EXPORT / DOWNLOAD BACKUP */}
        <div className="rounded-3xl bg-white border border-slate-200 p-6 flex flex-col justify-between space-y-5 shadow-xs">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-lg shadow-emerald-600/20">
                <Download className="h-6 w-6" />
              </div>
              <div>
                <span className="text-[11px] font-extrabold text-emerald-700">بخش اول • خروجی گرفتن</span>
                <h2 className="text-lg font-black text-slate-950">بکاپ کامل سایت</h2>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-[1.9]">
              با زدن دکمه زیر، <strong>تمام شماره‌ها و اطلاعات سایت</strong> در یک فایل واحد دانلود می‌شود:
              کاربران، شماره‌های موبایل، کدهای ملی، تاریخ تولد، ایمیل‌ها، رمزهای عبور، مدیران و دسترسی‌ها، شماره کارت بانکی و تنظیمات،
              موجودی کیف پول‌ها، دفتر کل تراکنش‌ها، رسیدها، سفارش‌های VPS (و IP/رمز سرورها)، تیکت‌ها، کدهای تخفیف، اعلان‌ها، تعرفه‌ها، سیستم‌عامل‌ها، مقالات وبلاگ و سوالات متداول.
            </p>

            <div className="space-y-2.5 pt-1">
              <a
                href="/api/admin/backup?full=1"
                onClick={() => setTimeout(load, 1500)}
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-4 text-sm font-black shadow-lg shadow-emerald-600/20 transition-all"
              >
                <Download className="h-5 w-5" />
                دانلود بکاپ کامل سایت (اطلاعات + شماره‌ها + عکس‌ها)
              </a>

              <a
                href="/api/admin/backup"
                onClick={() => setTimeout(load, 1500)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white px-4 py-3 text-xs font-extrabold transition-colors"
              >
                <FileJson className="h-4 w-4 text-emerald-400" />
                دانلود بکاپ سبک (فقط تمام اطلاعات و شماره‌ها — بدون عکس)
              </a>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href="/api/admin/export/phones"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 px-3 py-2.5 text-xs font-bold transition-colors"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  لیست شماره‌ها (اکسل CSV)
                </a>
                <button
                  type="button"
                  disabled={snapBusy}
                  onClick={createSnapshot}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 hover:bg-emerald-50 hover:border-emerald-300 text-slate-800 px-3 py-2.5 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  {snapBusy ? 'در حال ذخیره...' : 'ذخیره بکاپ روی سرور'}
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-[11px] text-slate-600 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              فایل بکاپ کامل شامل عکس کارت‌های ملی و رسیدهای پرداخت هم هست — آن را در جای امن (مثل کامپیوتر شخصی یا گوگل درایو) نگه دارید.
            </span>
          </div>
        </div>

        {/* 2. IMPORT / RESTORE BACKUP */}
        <div className="rounded-3xl bg-white border border-slate-200 p-6 flex flex-col justify-between space-y-5 shadow-xs">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0 shadow-lg">
                <Upload className="h-6 w-6" />
              </div>
              <div>
                <span className="text-[11px] font-extrabold text-amber-700">بخش دوم • پیاده‌سازی خودکار</span>
                <h2 className="text-lg font-black text-slate-950">وارد کردن بکاپ</h2>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-[1.9]">
              فایل بکاپ (`.json`) که قبلاً از سایت گرفته‌اید را اینجا بدهید تا <strong>تمام اطلاعات، شماره‌ها، کاربران، سفارش‌ها، تنظیمات و عکس‌ها به‌صورت خودکار روی سایت پیاده شود</strong>.
              قبل از اعمال تغییرات، یک کپی ایمنی از وضعیت فعلی روی سرور ذخیره می‌گردد.
            </p>

            {/* Dropzone */}
            <label
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={`block rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer transition-all ${
                dragOver
                  ? 'border-emerald-500 bg-emerald-50'
                  : preview
                  ? 'border-emerald-400 bg-emerald-50/40'
                  : 'border-slate-300 bg-slate-50 hover:border-emerald-400 hover:bg-emerald-50/30'
              }`}
            >
              <Upload className="h-8 w-8 mx-auto text-emerald-600 mb-2" />
              <div className="text-xs font-black text-slate-900">
                {preview ? preview.file.name : 'فایل بکاپ (.json) را اینجا بکشید و رها کنید یا کلیک کنید'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {preview
                  ? `حجم فایل: ${fmtBytes(preview.file.size)} • ${preview.isFull ? 'بکاپ کامل (شامل عکس‌ها)' : 'بکاپ اطلاعات'}`
                  : `پشتیبانی از بکاپ کامل و سبک ${info ? `• سقف آپلود سرور: ${info.upload_max_filesize}` : ''}`}
              </div>
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  inspectFile(e.target.files?.[0] || null);
                  e.target.value = '';
                }}
              />
            </label>

            {parseErr && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-700 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{parseErr}</span>
              </div>
            )}

            {/* File Content Preview */}
            {preview && (
              <div className="rounded-2xl bg-slate-950 text-white p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="font-extrabold text-emerald-300">پیش‌نمایش محتوای فایل بکاپ ✓</span>
                  {preview.exportedAt && <span className="text-[10px] text-slate-400">{fmtDate(preview.exportedAt)}</span>}
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-center">
                  {[
                    ['کاربران', preview.users],
                    ['شماره‌ها', preview.phones],
                    ['سفارش‌ها', preview.orders],
                    ['رسیدها', preview.deposits],
                    ['عکس/فایل', preview.uploads],
                    ['تیکت‌ها', preview.tickets],
                    ['پلن‌ها', preview.plans],
                    ['کد تخفیف', preview.coupons],
                    ['مدیران', preview.admins],
                    ['KYC', preview.kyc],
                  ].map(([l, v]) => (
                    <div key={l as string} className="rounded-xl bg-white/10 px-2 py-1.5">
                      <div className="font-black text-emerald-300 tabular-nums">{toFa(v as number)}</div>
                      <div className="text-[10px] text-slate-300">{l as string}</div>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5 pt-1 text-[11px]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={keepSession} onChange={(e) => setKeepSession(e.target.checked)} className="accent-emerald-400" />
                    حفظ نشست فعلی من (بعد از بازگردانی از پنل خارج نشوم)
                  </label>
                  {preview.uploads > 0 && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={restoreUploads} onChange={(e) => setRestoreUploads(e.target.checked)} className="accent-emerald-400" />
                      بازگردانی {toFa(preview.uploads)} فایل و عکس مدارک/رسیدها
                    </label>
                  )}
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={runRestore}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-3 text-xs font-black cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    {restoring ? 'در حال پیاده‌سازی روی سایت...' : 'پیاده‌سازی خودکار بکاپ روی سایت'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="rounded-xl border border-white/20 px-3.5 py-3 text-xs font-bold text-slate-300 hover:bg-white/10 cursor-pointer"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-[11px] text-amber-900 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              بازگردانی فایل بکاپ، تمام اطلاعات فعلی سایت را با نسخه داخل فایل جایگزین می‌کند؛ اما نسخه قبلی به‌صورت خودکار در لیست پایین ذخیره می‌شود.
            </span>
          </div>
        </div>
      </div>

      {/* Server-side Automatic & Manual Snapshots */}
      <div className="rounded-3xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-black text-slate-950">بکاپ‌های خودکار و فوری ذخیره‌شده روی سرور</h2>
            <p className="text-xs text-slate-500 mt-0.5">پیش از هر بار وارد کردن بکاپ، یک کپی ایمنی اینجا ذخیره می‌شود تا با یک کلیک قابل برگشت باشد.</p>
          </div>
          {info?.last_restore_at && (
            <span className="text-[11px] font-bold text-slate-500 bg-slate-100 rounded-lg px-2.5 py-1">
              آخرین بازگردانی: {fmtDate(info.last_restore_at)}
            </span>
          )}
        </div>

        {loading ? (
          <div className="text-center text-xs text-slate-400 py-6">در حال بارگذاری...</div>
        ) : !info?.snapshots.length ? (
          <div className="rounded-2xl bg-slate-50 border border-slate-100 p-8 text-center text-xs text-slate-400">
            هنوز بکاپ روی سرور ذخیره نشده است. برای ساخت اولین اسنپ‌شات دکمه «ذخیره بکاپ روی سرور» را بزنید.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden text-xs">
            {info.snapshots.map((sn) => (
              <div key={sn.name} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-slate-900 ltr">{sn.name}</span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${sn.kind === 'auto_pre_restore' ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>
                      {sn.kind === 'auto_pre_restore' ? 'ایمنی خودکار (قبل از بازگردانی)' : 'ذخیره دستی'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{fmtDate(sn.created_at)} • حجم: {fmtBytes(sn.bytes)}</div>
                </div>
                <div className="flex items-center gap-2">
                  <a href={`/api/admin/backup/snapshots/${encodeURIComponent(sn.name)}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 hover:bg-slate-100 px-2.5 py-1.5 font-bold text-slate-700">
                    <Download className="h-3.5 w-3.5" /> دانلود
                  </a>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => restoreSnapshot(sn.name)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-emerald-600 text-white px-3 py-1.5 font-bold cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> بازگشت به این نسخه
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSnapshot(sn.name)}
                    className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="حذف"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
