import React, { useEffect, useState } from 'react';
import { ShieldCheck, Clock, AlertTriangle, Upload, CheckCircle2, FileText } from 'lucide-react';
import { DashboardShell } from '../components/layout/DashboardShell';
import { apiFetch, ApiError } from '../lib/api';
import { useApp } from '../lib/auth';
import { formatJalali, isValidIranMobile, isValidIranNationalCode, normalizeIranMobile, toAsciiDigits, toFa } from '../lib/format';
import { useToast } from '../components/ui/Toast';
import { Link } from '../lib/router';

interface KycSub {
  id: number;
  first_name: string;
  last_name: string;
  mobile: string;
  national_code: string;
  birth_date: string;
  doc_type: 'national_card' | 'shenasnameh';
  document_file_id: string;
  status: string;
  admin_note: string;
  created_at: string;
  reviewed_at: string | null;
}

export function KycPage() {
  const { user, refreshAuth } = useApp();
  const { push } = useToast();

  const [status, setStatus] = useState(user?.kyc_status || 'not_submitted');
  const [submissions, setSubmissions] = useState<KycSub[]>([]);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [mobile, setMobile] = useState('');
  const [nationalCode, setNationalCode] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [docType, setDocType] = useState<'national_card' | 'shenasnameh'>('national_card');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiFetch<{ kyc_status: typeof status; submissions: KycSub[] }>('/api/kyc');
    setStatus(res.kyc_status);
    setSubmissions(res.submissions);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const latest = submissions[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normMobile = normalizeIranMobile(mobile);
    const normNc = toAsciiDigits(nationalCode).replace(/\D/g, '');
    const normBirth = toAsciiDigits(birthDate).trim().replace(/[-.]/g, '/');
    if (!isValidIranMobile(normMobile)) return push('error', 'شماره موبایل معتبر وارد کنید (مثال: 09123456789).');
    if (!isValidIranNationalCode(normNc, false)) return push('error', 'کد ملی باید دقیقاً ۱۰ رقم باشد.');
    if (!/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(normBirth)) {
      return push('error', 'تاریخ تولد را به فرمت شمسی وارد کنید (مثال: 1375/06/15).');
    }
    if (!file) return push('error', 'لطفاً تصویر کارت ملی یا شناسنامه را بارگذاری کنید.');

    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('first_name', firstName.trim());
      fd.append('last_name', lastName.trim());
      fd.append('mobile', normMobile);
      fd.append('national_code', normNc);
      fd.append('birth_date', normBirth);
      fd.append('doc_type', docType);
      fd.append('document', file);
      await apiFetch('/api/kyc', { method: 'POST', body: fd });
      push('success', 'مدارک احراز هویت ارسال شد و در انتظار تأیید مدیریت است.');
      await refreshAuth();
      await load();
    } catch (e2) {
      push('error', e2 instanceof ApiError ? e2.message : 'خطا در ارسال مدارک.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardShell title="احراز هویت">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-2xl font-black text-slate-950">احراز هویت کاربران</h1>
        <p className="text-sm text-slate-600 mt-1 mb-6">
          اطلاعات و مدارک شما به‌صورت کاملاً خصوصی نگهداری می‌شوند و فقط برای تأیید هویت و حفظ امنیت آی‌پی‌های اختصاصی بررسی می‌گردند.
        </p>

        {status === 'approved' && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50 p-7 text-center space-y-3 mb-6">
            <CheckCircle2 className="h-14 w-14 text-emerald-600 mx-auto" />
            <h2 className="text-xl font-black text-emerald-950">احراز هویت شما تأیید شده است</h2>
            <p className="text-sm text-emerald-800">حساب شما کامل است و هم‌اکنون می‌توانید هر پلن VPS آمریکا را بدون محدودیت خریداری کنید.</p>
            <Link to="/dashboard/buy" className="inline-flex rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 text-sm font-extrabold mt-2">
              ورود به صفحه خرید VPS
            </Link>
          </div>
        )}

        {status === 'pending' && (
          <div className="rounded-3xl border-2 border-amber-300 bg-amber-50 p-7 text-center space-y-3 mb-6">
            <Clock className="h-14 w-14 text-amber-600 mx-auto" />
            <h2 className="text-xl font-black text-amber-950">در معرض تأیید (در انتظار بررسی مدیریت)</h2>
            <p className="text-sm text-amber-900 leading-relaxed max-w-lg mx-auto">
              درخواست احراز هویت شما با موفقیت به پنل مدیریت ارسال شده است. پس از بررسی و تأیید توسط مدیر، وضعیت به «تأیید شده» تغییر کرده و امکان خرید VPS فعال می‌شود.
            </p>
            {latest && (
              <div className="mt-4 inline-block text-right rounded-2xl bg-white border border-amber-200 px-5 py-3 text-xs text-slate-700 space-y-1">
                <div>نام و نام خانوادگی: <strong>{latest.first_name} {latest.last_name}</strong></div>
                <div>کد ملی: <strong className="ltr">{latest.national_code}</strong> • موبایل: <strong className="ltr">{latest.mobile}</strong></div>
                <div>تاریخ تولد: <strong>{latest.birth_date}</strong> • ارسال: {formatJalali(latest.created_at)}</div>
              </div>
            )}
          </div>
        )}

        {status === 'rejected' && latest && (
          <div className="rounded-2xl border border-rose-300 bg-rose-50 p-5 mb-6 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-sm text-rose-900">
              <strong className="font-extrabold">درخواست قبلی شما رد شده است.</strong>
              {latest.admin_note && <p className="text-xs mt-1">علت اعلام‌شده توسط مدیر: {latest.admin_note}</p>}
              <p className="text-xs mt-1">لطفاً فرم زیر را با اطلاعات و تصویر واضح مجدداً ارسال کنید.</p>
            </div>
          </div>
        )}

        {(status === 'not_submitted' || status === 'rejected') && (
          <form onSubmit={handleSubmit} className="rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">نام *</label>
                <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="مثلاً: علی" className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none px-4 py-3 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">نام خانوادگی *</label>
                <input required value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="مثلاً: رضایی" className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none px-4 py-3 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره موبایل *</label>
                <input required inputMode="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="09123456789" className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none px-4 py-3 text-sm ltr text-left" />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700">کد ملی (۱۰ رقمی) *</label>
                  <span className={`text-[11px] font-bold tabular-nums ${toAsciiDigits(nationalCode).replace(/\D/g, '').length === 10 ? 'text-emerald-600' : 'text-slate-400'}`}>
                    {toFa(toAsciiDigits(nationalCode).replace(/\D/g, '').length)} / ۱۰ رقم
                  </span>
                </div>
                <input
                  required
                  inputMode="numeric"
                  value={nationalCode}
                  onChange={(e) => setNationalCode(toAsciiDigits(e.target.value).replace(/\D/g, '').slice(0, 10))}
                  placeholder="0012345678"
                  className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none px-4 py-3 text-sm ltr text-left font-mono tracking-wider"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">تاریخ تولد (شمسی — سال/ماه/روز) *</label>
                <input required value={birthDate} onChange={(e) => setBirthDate(e.target.value)} placeholder="1376/08/24" className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none px-4 py-3 text-sm ltr text-left" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">نوع مدرک هویتی *</label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { id: 'national_card', label: 'کارت ملی' },
                  { id: 'shenasnameh', label: 'شناسنامه' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDocType(opt.id as 'national_card' | 'shenasnameh')}
                    className={`rounded-xl border-2 py-3 text-sm font-bold cursor-pointer transition-all ${
                      docType === opt.id ? 'border-emerald-500 bg-emerald-50 text-emerald-950' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                تصویر {docType === 'national_card' ? 'روی کارت ملی' : 'صفحه اول شناسنامه'} *
              </label>
              <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-500 bg-slate-50 p-6 cursor-pointer transition-colors">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setFile(f);
                    setPreview(f && f.type.startsWith('image/') ? URL.createObjectURL(f) : '');
                  }}
                />
                {preview ? (
                  <img src={preview} alt="پیش‌نمایش مدرک" className="max-h-52 rounded-xl border border-slate-200 object-contain" />
                ) : file ? (
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-700"><FileText className="h-5 w-5" /> {file.name}</div>
                ) : (
                  <>
                    <Upload className="h-8 w-8 text-slate-400 mb-2" />
                    <span className="text-sm font-bold text-slate-700">برای بارگذاری تصویر مدرک کلیک کنید</span>
                    <span className="text-xs text-slate-500 mt-1">تصویر واضح و خوانا — JPG، PNG، WebP یا PDF (حداکثر ۵ مگابایت)</span>
                  </>
                )}
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 py-3.5 text-sm font-extrabold cursor-pointer"
            >
              <ShieldCheck className="h-5 w-5" />
              {busy ? 'در حال ارسال مدارک...' : 'ثبت و ارسال برای احراز هویت'}
            </button>
          </form>
        )}
      </div>
    </DashboardShell>
  );
}
