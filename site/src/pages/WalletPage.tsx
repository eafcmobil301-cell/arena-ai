import React, { useEffect, useState } from 'react';
import { Wallet, Copy, Check, Upload, CreditCard, CheckCircle2, ArrowLeft, FileText } from 'lucide-react';
import { DashboardShell } from '../components/layout/DashboardShell';
import { apiFetch, ApiError } from '../lib/api';
import { useApp } from '../lib/auth';
import { useRouter } from '../lib/router';
import { DEPOSIT_STATUS_LABELS, formatCardNumber, formatJalali, formatToman, toAsciiDigits } from '../lib/format';
import { useToast } from '../components/ui/Toast';

interface WalletData {
  balance: number;
  payment: { card_number: string; card_holder: string; card_bank: string; card_sheba: string; min_deposit: number; max_deposit: number; instructions: string };
  deposits: Array<{ id: number; amount_toman: number; card_number_snapshot: string; tracking_code: string; receipt_file_id: string; status: string; admin_note: string; paid_at: string; created_at: string }>;
  transactions: Array<{ id: number; type: string; amount_toman: number; balance_after: number; description: string; created_at: string }>;
}

const QUICK_AMOUNTS = [1550000, 2300000, 3800000, 6430000, 12330000];

export function WalletPage() {
  const { refreshAuth } = useApp();
  const { query } = useRouter();
  const { push } = useToast();

  const [data, setData] = useState<WalletData | null>(null);
  const [amount, setAmount] = useState(query.get('amount') || '');
  const [step, setStep] = useState<1 | 2 | 3>(query.get('amount') ? 2 : 1);
  const [trackingCode, setTrackingCode] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () => apiFetch<WalletData>('/api/wallet').then(setData).catch(() => {});
  useEffect(() => {
    load();
    refreshAuth();
  }, [refreshAuth]);

  const numericAmount = Number(toAsciiDigits(amount).replace(/[^\d]/g, '')) || 0;

  const handleFile = (f: File | null) => {
    setFile(f);
    if (f && f.type.startsWith('image/')) {
      setPreview(URL.createObjectURL(f));
    } else {
      setPreview('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      push('error', 'لطفاً تصویر یا PDF رسید پرداخت را بارگذاری کنید.');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('amount_toman', String(numericAmount));
      fd.append('tracking_code', trackingCode);
      fd.append('receipt', file);
      await apiFetch('/api/wallet/deposits', { method: 'POST', body: fd });
      push('success', 'رسید پرداخت با موفقیت ارسال شد! پس از تأیید مدیریت، کیف پولتان شارژ می‌شود.');
      setStep(3);
      setFile(null);
      setPreview('');
      setTrackingCode('');
      load();
    } catch (e2) {
      push('error', e2 instanceof ApiError ? e2.message : 'خطا در ثبت رسید.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardShell title="شارژ کیف پول">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7">
        {/* Top-up wizard */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-3xl bg-[#070B12] text-white p-6 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-400">موجودی فعلی کیف پول</div>
              <div className="text-3xl font-black text-emerald-400 tabular-nums mt-1">
                {formatToman(data?.balance || 0)} <span className="text-sm font-semibold text-slate-300">تومان</span>
              </div>
            </div>
            <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Wallet className="h-6 w-6 text-emerald-400" />
            </div>
          </div>

          <div className="rounded-3xl bg-white border border-slate-200 p-6 sm:p-7">
            <h1 className="text-xl font-black text-slate-950 mb-1">افزایش موجودی (کارت‌به‌کارت)</h1>
            <p className="text-xs text-slate-500 mb-6">مبلغ را وارد کنید ← به شماره کارت فعال واریز نمایید ← تصویر رسید را بارگذاری و تأیید کنید.</p>

            {/* Step 1: Enter Amount */}
            {step === 1 && (
              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-2">مبلغ شارژ (به تومان)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="مثلاً 3800000"
                    className="w-full rounded-2xl border-2 border-slate-200 focus:border-emerald-500 outline-none px-4 py-3.5 text-lg font-black tabular-nums ltr text-left"
                  />
                  {numericAmount > 0 && (
                    <div className="text-xs font-bold text-emerald-700 mt-1.5 tabular-nums">{formatToman(numericAmount)} تومان</div>
                  )}
                </div>

                <div>
                  <div className="text-xs font-semibold text-slate-500 mb-2">انتخاب سریع معادل تعرفه‌ها:</div>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_AMOUNTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setAmount(String(q))}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold tabular-nums cursor-pointer transition-all ${
                          numericAmount === q ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-emerald-400'
                        }`}
                      >
                        {formatToman(q)} ت
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const min = data?.payment.min_deposit || 200000;
                    if (numericAmount < min) {
                      push('error', `حداقل مبلغ شارژ ${formatToman(min)} تومان است.`);
                      return;
                    }
                    setStep(2);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-3.5 text-sm font-extrabold cursor-pointer"
                >
                  نمایش شماره کارت و ادامه
                  <ArrowLeft className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Step 2: Show Card + Upload Receipt */}
            {step === 2 && data && (
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3">
                  <span className="text-xs font-bold text-emerald-900">مبلغ انتخابی: <strong className="text-base tabular-nums">{formatToman(numericAmount)} تومان</strong></span>
                  <button type="button" onClick={() => setStep(1)} className="text-xs font-bold text-emerald-700 underline cursor-pointer">تغییر مبلغ</button>
                </div>

                {/* Bank Card Display */}
                <div className="rounded-2xl bg-gradient-to-bl from-slate-900 via-[#0F1E2E] to-emerald-950 text-white p-6 border border-emerald-500/30 shadow-lg">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span className="inline-flex items-center gap-1.5"><CreditCard className="h-4 w-4 text-emerald-400" /> {data.payment.card_bank || 'شماره کارت رسمی'}</span>
                    <span>کارت‌به‌کارت</span>
                  </div>
                  <div className="mt-5 flex items-center justify-between gap-2">
                    <div className="text-xl sm:text-2xl font-mono font-black tracking-widest ltr text-left text-white">
                      {formatCardNumber(data.payment.card_number)}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(toAsciiDigits(data.payment.card_number).replace(/\D/g, ''));
                        setCopied(true);
                        push('info', 'شماره کارت کپی شد.');
                        setTimeout(() => setCopied(false), 2000);
                      }}
                      className="rounded-xl bg-white/10 hover:bg-white/20 px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      کپی
                    </button>
                  </div>
                  <div className="mt-4 pt-3 border-t border-white/10 text-sm font-bold text-emerald-200">
                    به نام: {data.payment.card_holder}
                  </div>
                  {data.payment.card_sheba && (
                    <div className="mt-1 text-[11px] font-mono text-slate-400 ltr text-right">{data.payment.card_sheba}</div>
                  )}
                </div>

                {data.payment.instructions && (
                  <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                    {data.payment.instructions}
                  </p>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره پیگیری / ارجاع (اختیاری)</label>
                  <input
                    type="text"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                    placeholder="مثلاً 654321"
                    className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none px-4 py-2.5 text-sm ltr text-left"
                  />
                </div>

                {/* Receipt Upload Box */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">بارگذاری تصویر رسید پرداخت *</label>
                  <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-500 bg-slate-50 hover:bg-emerald-50/30 p-6 cursor-pointer transition-colors">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => handleFile(e.target.files?.[0] || null)}
                    />
                    {preview ? (
                      <img src={preview} alt="پیش‌نمایش رسید" className="max-h-48 rounded-xl border border-slate-200 object-contain" />
                    ) : file ? (
                      <div className="flex items-center gap-2 text-sm font-bold text-emerald-700"><FileText className="h-5 w-5" /> {file.name}</div>
                    ) : (
                      <>
                        <Upload className="h-8 w-8 text-slate-400 mb-2" />
                        <span className="text-sm font-bold text-slate-700">برای انتخاب تصویر رسید کلیک کنید</span>
                        <span className="text-xs text-slate-500 mt-1">JPG، PNG، WebP یا PDF — حداکثر ۵ مگابایت</span>
                      </>
                    )}
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 py-3.5 text-sm font-extrabold cursor-pointer"
                >
                  {busy ? 'در حال ارسال رسید...' : 'تأیید و ارسال رسید به مدیریت'}
                </button>
              </form>
            )}

            {/* Step 3: Submitted */}
            {step === 3 && (
              <div className="text-center py-8 space-y-4">
                <CheckCircle2 className="h-14 w-14 text-emerald-500 mx-auto" />
                <h2 className="text-xl font-black text-slate-950">رسید پرداخت شما ثبت شد!</h2>
                <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                  رسید و زمان پرداخت شما برای پنل مدیریت ارسال شد. بلافاصله پس از بررسی و تأیید مدیر، مبلغ به موجودی کیف پولتان اضافه می‌شود.
                </p>
                <button onClick={() => { setStep(1); setAmount(''); }} className="rounded-xl bg-slate-900 text-white px-5 py-2.5 text-sm font-bold cursor-pointer">
                  ثبت شارژ جدید
                </button>
              </div>
            )}
          </div>
        </div>

        {/* History sidebar */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-3xl bg-white border border-slate-200 p-6">
            <h2 className="text-base font-extrabold text-slate-950 mb-4">درخواست‌های شارژ و رسیدها</h2>
            {!data?.deposits.length ? (
              <p className="text-xs text-slate-500 text-center py-6">هنوز رسیدی ارسال نکرده‌اید.</p>
            ) : (
              <div className="space-y-3">
                {data.deposits.map((d) => {
                  const st = DEPOSIT_STATUS_LABELS[d.status] || DEPOSIT_STATUS_LABELS.pending;
                  return (
                    <div key={d.id} className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-black text-slate-900 tabular-nums">{formatToman(d.amount_toman)} تومان</span>
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${st.tone}`}>{st.label}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1.5 flex items-center justify-between">
                        <span>{formatJalali(d.paid_at || d.created_at)}</span>
                        <a href={`/api/files/${d.receipt_file_id}`} target="_blank" rel="noreferrer" className="text-emerald-700 font-bold hover:underline">
                          مشاهده رسید
                        </a>
                      </div>
                      {d.admin_note && <div className="mt-2 text-[11px] text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">پاسخ مدیر: {d.admin_note}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-3xl bg-white border border-slate-200 p-6">
            <h2 className="text-base font-extrabold text-slate-950 mb-4">گردش حساب کیف پول</h2>
            {!data?.transactions.length ? (
              <p className="text-xs text-slate-500 text-center py-6">تراکنشی ثبت نشده است.</p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {data.transactions.map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between gap-2 text-xs py-2 border-b border-slate-100 last:border-0">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">{tx.description}</div>
                      <div className="text-[10px] text-slate-400">{formatJalali(tx.created_at)}</div>
                    </div>
                    <span className={`font-extrabold tabular-nums ltr shrink-0 ${tx.amount_toman >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {tx.amount_toman >= 0 ? '+' : ''}{formatToman(tx.amount_toman)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
