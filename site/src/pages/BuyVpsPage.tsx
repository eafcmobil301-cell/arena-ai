import { useEffect, useMemo, useState } from 'react';
import { Lock, Monitor, Terminal, Check, Wallet, ShoppingCart, ShieldAlert, ArrowLeft, Tag } from 'lucide-react';
import { DashboardShell } from '../components/layout/DashboardShell';
import { Link, useRouter } from '../lib/router';
import { useApp } from '../lib/auth';
import { apiFetch, ApiError } from '../lib/api';
import { formatRamShort, formatToman, toFa } from '../lib/format';
import { useToast } from '../components/ui/Toast';

export function BuyVpsPage() {
  const { user, plans, osImages, settings, refreshAuth } = useApp();
  const { query, navigate } = useRouter();
  const { push } = useToast();

  const initialPlanId = Number(query.get('plan')) || 0;
  const initialMonths = ([1, 3, 6, 12].includes(Number(query.get('months'))) ? Number(query.get('months')) : 1) as 1 | 3 | 6 | 12;
  const initialOsFam = query.get('os') === 'windows' ? 'windows' : 'linux';

  const [selectedPlanId, setSelectedPlanId] = useState<number>(initialPlanId);
  const [osFamily, setOsFamily] = useState<'linux' | 'windows'>(initialOsFam);
  const [selectedOsId, setSelectedOsId] = useState<number>(0);
  const [months, setMonths] = useState<1 | 3 | 6 | 12>(initialMonths);
  const [hostname, setHostname] = useState('my-vps.unlimited313.site');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    if (plans.length && !plans.some((p) => p.id === selectedPlanId)) {
      const def = plans.find((p) => p.is_popular) || plans[0];
      setSelectedPlanId(def.id);
    }
  }, [plans, selectedPlanId]);

  const plan = useMemo(() => plans.find((p) => p.id === selectedPlanId) || null, [plans, selectedPlanId]);

  const compatibleOs = useMemo(() => {
    if (!plan) return [];
    return osImages.filter((o) => {
      if (o.family !== osFamily) return false;
      if (o.family === 'windows' && !plan.windows_supported) return false;
      return plan.ram_mb >= o.min_ram_mb;
    });
  }, [osImages, osFamily, plan]);

  useEffect(() => {
    if (plan && !plan.windows_supported && osFamily === 'windows') setOsFamily('linux');
  }, [plan, osFamily]);

  useEffect(() => {
    if (compatibleOs.length && !compatibleOs.some((o) => o.id === selectedOsId)) {
      setSelectedOsId(compatibleOs[0].id);
    }
  }, [compatibleOs, selectedOsId]);

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount_toman: number } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);

  const discPct = months === 3 ? Number(settings?.discount_3m || 5) : months === 6 ? Number(settings?.discount_6m || 10) : months === 12 ? Number(settings?.discount_12m || 15) : 0;
  const monthlyPrice = plan ? Number(plan.price_toman) + (osFamily === 'windows' ? Number(plan.windows_extra_toman || 0) : 0) : 0;
  const subtotalPrice = Math.round((monthlyPrice * months * (100 - discPct)) / 100);
  const couponDiscount = appliedCoupon ? Math.min(subtotalPrice, appliedCoupon.discount_toman) : 0;
  const totalPrice = Math.max(0, subtotalPrice - couponDiscount);
  const kycRequired = settings?.kyc_required_for_purchase !== '0';
  const kycApproved = !kycRequired || user?.kyc_status === 'approved';
  const hasBalance = (user?.wallet_balance || 0) >= totalPrice;

  const applyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponBusy(true);
    try {
      const r = await apiFetch<{ coupon: { code: string }; discount_toman: number }>('/api/coupons/validate', {
        method: 'POST',
        json: { code, subtotal_toman: subtotalPrice },
      });
      setAppliedCoupon({ code: r.coupon.code, discount_toman: r.discount_toman });
      push('success', `کد تخفیف ${r.coupon.code} اعمال شد (${formatToman(r.discount_toman)} تومان تخفیف).`);
    } catch (e) {
      setAppliedCoupon(null);
      push('error', e instanceof ApiError ? e.message : 'کد تخفیف نامعتبر است.');
    } finally {
      setCouponBusy(false);
    }
  };

  useEffect(() => { setAppliedCoupon(null); }, [selectedPlanId, months, osFamily]);

  const handlePurchase = async () => {
    if (!plan || !selectedOsId || !kycApproved) return;
    setBusy(true);
    try {
      await apiFetch('/api/orders', {
        method: 'POST',
        json: {
          plan_id: plan.id,
          os_id: selectedOsId,
          billing_months: months,
          hostname,
          coupon_code: appliedCoupon?.code || undefined,
        },
      });
      await refreshAuth();
      push('success', 'سفارش VPS شما با موفقیت ثبت شد! در حال انتقال به سرویس‌های من...');
      navigate('/dashboard/services');
    } catch (e) {
      push('error', e instanceof ApiError ? e.message : 'خطا در ثبت سفارش.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardShell title="خرید VPS آمریکا">
      <div className="mb-6">
        <h1 className="text-2xl font-black text-slate-950">خرید و پیکربندی سرور مجازی (VPS)</h1>
        <p className="text-sm text-slate-600 mt-1">پلن سخت‌افزاری، سیستم‌عامل (لینوکس یا ویندوز) و دوره پرداخت را انتخاب کنید.</p>
      </div>

      {/* HARD KYC GATE OVERLAY CARD */}
      {!kycApproved && (
        <div data-testid="kyc-purchase-lock" className="mb-8 rounded-3xl border-2 border-rose-300 bg-white p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="h-14 w-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-lg font-black text-slate-950">امکان خرید VPS پیش از تأیید احراز هویت قفل است</h2>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed max-w-2xl">
                  {user?.kyc_status === 'pending'
                    ? 'مدارک احراز هویت شما ارسال شده و هم‌اکنون در صف بررسی مدیریت است. به محض تأیید، دکمه خرید به‌صورت خودکار برای شما فعال می‌شود.'
                    : 'برای حفظ امنیت شبکه و تمیز ماندن آی‌پی‌های آمریکا، تا زمانی که احراز هویت شما توسط مدیریت تأیید نشود، سیستم اجازه ثبت سفارش نمی‌دهد.'}
                </p>
              </div>
            </div>
            <Link
              to="/dashboard/kyc"
              className="shrink-0 inline-flex items-center gap-2 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white px-6 py-3.5 text-sm font-extrabold"
            >
              <Lock className="h-4 w-4" />
              {user?.kyc_status === 'pending' ? 'پیگیری احراز هویت' : 'تکمیل احراز هویت'}
            </Link>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7">
        {/* Configurator */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Plan picker */}
          <div className="rounded-3xl bg-white border border-slate-200 p-6">
            <h2 className="text-base font-extrabold text-slate-950 mb-4">۱. انتخاب پلن سرور آمریکا (US-East)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {plans.map((p) => {
                const active = p.id === selectedPlanId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlanId(p.id)}
                    className={`text-right rounded-2xl border-2 p-4 transition-all cursor-pointer ${
                      active ? 'border-emerald-500 bg-emerald-50/50 shadow-xs' : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-950">{p.name}</span>
                      {p.is_popular ? <span className="text-[10px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded-full">پرفروش</span> : null}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 ltr justify-end">
                      <span>{formatRamShort(p.ram_mb)} RAM</span>
                      <span>• {p.vcpu} vCPU</span>
                      <span>• {p.ssd_gb} GB SSD</span>
                      <span>• {p.transfer_tb} TB</span>
                    </div>
                    <div className="mt-3 flex items-baseline justify-between pt-2.5 border-t border-slate-200/70">
                      <span className="text-[11px] line-through text-slate-400 tabular-nums">{formatToman(p.competitor_price_toman)}</span>
                      <span className="text-base font-black text-emerald-700 tabular-nums">{formatToman(p.price_toman)} <span className="text-[11px] font-semibold">ت/ماه</span></span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. OS picker */}
          <div className="rounded-3xl bg-white border border-slate-200 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-base font-extrabold text-slate-950">۲. انتخاب سیستم‌عامل</h2>
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setOsFamily('linux')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${osFamily === 'linux' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
                >
                  <Terminal className="h-3.5 w-3.5" /> لینوکس
                </button>
                <button
                  type="button"
                  disabled={!plan?.windows_supported}
                  onClick={() => setOsFamily('windows')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${osFamily === 'windows' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
                >
                  <Monitor className="h-3.5 w-3.5" /> ویندوز سرور
                </button>
              </div>
            </div>

            {!plan?.windows_supported && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 mb-3">
                پلن ۵۱۲ مگابایت فقط از لینوکس پشتیبانی می‌کند. برای ویندوز سرور، پلن ۱ گیگابایت به بالا انتخاب کنید.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {compatibleOs.map((o) => {
                const active = o.id === selectedOsId;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setSelectedOsId(o.id)}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-semibold transition-all cursor-pointer ${
                      active ? 'border-emerald-500 bg-emerald-50 text-emerald-950' : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <span className="ltr">{o.name}</span>
                    {active && <Check className="h-4 w-4 text-emerald-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Billing cycle & Hostname */}
          <div className="rounded-3xl bg-white border border-slate-200 p-6 space-y-5">
            <div>
              <h2 className="text-base font-extrabold text-slate-950 mb-3">۳. دوره پرداخت</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {([1, 3, 6, 12] as const).map((m) => {
                  const d = m === 3 ? Number(settings?.discount_3m || 5) : m === 6 ? Number(settings?.discount_6m || 10) : m === 12 ? Number(settings?.discount_12m || 15) : 0;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMonths(m)}
                      className={`rounded-xl border py-3 px-3 text-center cursor-pointer transition-all ${
                        months === m ? 'border-emerald-500 bg-emerald-50 text-emerald-950 font-extrabold' : 'border-slate-200 text-slate-700 font-semibold'
                      }`}
                    >
                      <div className="text-sm">{m === 1 ? 'ماهانه' : `${toFa(m)} ماهه`}</div>
                      {d > 0 && <div className="text-[11px] text-emerald-700 mt-0.5">{toFa(d)}٪ تخفیف</div>}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام میزبان (Hostname — اختیاری)</label>
              <input
                type="text"
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none px-4 py-2.5 text-sm ltr text-left"
              />
            </div>
          </div>
        </div>

        {/* Sticky Order Summary */}
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-24 rounded-3xl bg-[#070B12] text-white p-6 border border-white/10 shadow-xl">
            <h3 className="text-base font-extrabold border-b border-white/10 pb-4">خلاصه سفارش</h3>
            {plan && (
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-slate-400">پلن:</span><span className="font-bold">{plan.name}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">مشخصات:</span><span className="ltr font-semibold text-xs">{formatRamShort(plan.ram_mb)} / {plan.vcpu}vCPU / {plan.ssd_gb}GB</span></div>
                <div className="flex justify-between"><span className="text-slate-400">ترافیک:</span><span className="ltr font-semibold">{plan.transfer_tb} TB</span></div>
                <div className="flex justify-between"><span className="text-slate-400">سیستم‌عامل:</span><span className="ltr text-xs font-semibold">{osImages.find((o) => o.id === selectedOsId)?.name || '—'}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">دوره:</span><span className="font-semibold">{toFa(months)} ماهه</span></div>
                {/* Coupon Code Box */}
                <div className="pt-3 border-t border-white/10">
                  <label className="text-[11px] text-slate-400 font-bold mb-1.5 flex items-center gap-1"><Tag className="h-3 w-3 text-emerald-400" /> کد تخفیف (اختیاری)</label>
                  <div className="flex gap-1.5">
                    <input
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="مثلاً ABRIN20"
                      className="flex-1 min-w-0 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white ltr text-left font-mono outline-none focus:border-emerald-400"
                    />
                    <button
                      type="button"
                      disabled={couponBusy || !couponInput.trim()}
                      onClick={applyCoupon}
                      className="rounded-xl bg-white/15 hover:bg-emerald-500 hover:text-slate-950 text-white px-3 py-2 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      اعمال
                    </button>
                  </div>
                  {appliedCoupon && (
                    <div className="mt-1.5 flex items-center justify-between text-xs text-emerald-300 font-bold">
                      <span>کد {appliedCoupon.code}:</span>
                      <span>−{formatToman(couponDiscount)} تومان</span>
                    </div>
                  )}
                </div>
                <div className="flex justify-between pt-3 border-t border-white/10">
                  <span className="text-slate-400">مبلغ قابل پرداخت:</span>
                  <span className="text-xl font-black text-emerald-400 tabular-nums">{formatToman(totalPrice)} <span className="text-xs">تومان</span></span>
                </div>
                <div className="flex justify-between text-xs pt-2">
                  <span className="text-slate-400">موجودی کیف پول شما:</span>
                  <span className={`font-bold tabular-nums ${hasBalance ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {formatToman(user?.wallet_balance || 0)} تومان
                  </span>
                </div>
              </div>
            )}

            <div className="mt-6 space-y-2.5">
              {!kycApproved ? (
                <button
                  type="button"
                  disabled
                  data-testid="submit-order-btn"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-700 text-slate-300 py-3.5 text-sm font-bold cursor-not-allowed"
                >
                  <Lock className="h-4 w-4" /> نیازمند تأیید احراز هویت
                </button>
              ) : !hasBalance ? (
                <Link
                  to={`/dashboard/wallet?amount=${Math.max(0, totalPrice - (user?.wallet_balance || 0))}`}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 py-3.5 text-sm font-extrabold"
                >
                  <Wallet className="h-4 w-4" />
                  شارژ کیف پول (کسری: {formatToman(totalPrice - (user?.wallet_balance || 0))} ت)
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={busy || !plan || !selectedOsId}
                  onClick={handlePurchase}
                  data-testid="submit-order-btn"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 py-3.5 text-sm font-extrabold cursor-pointer"
                >
                  <ShoppingCart className="h-4 w-4" />
                  {busy ? 'در حال ثبت سفارش...' : 'پرداخت از کیف پول و ثبت سفارش'}
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
