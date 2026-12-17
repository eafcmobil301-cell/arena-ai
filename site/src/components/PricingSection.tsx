import { useMemo, useState } from 'react';
import { Check, Cpu, HardDrive, MemoryStick, Globe, ArrowLeft, Info, Monitor, Terminal } from 'lucide-react';
import { useApp } from '../lib/auth';
import { useRouter } from '../lib/router';
import { formatRamShort, formatToman, toFa } from '../lib/format';
import { BorderBeam } from './magicui/border-beam';
import { ScrollRise3D, Tilt3DCard } from './Scroll3D';
import type { VpsPlan } from '../lib/api';

type OsFilter = 'all' | 'linux' | 'windows';

export function PricingSection({
  initialOs = 'all',
  title = 'تعرفه‌های شفاف خرید VPS آمریکا',
  subtitle = 'دقیقاً نصف میانگین شرکت‌های ابری به‌روز بازار ایران — همراه با ترافیک بالا و آی‌پی اختصاصی Dual-stack.',
  onSelectPlan,
}: {
  initialOs?: OsFilter;
  title?: string;
  subtitle?: string;
  onSelectPlan?: (plan: VpsPlan, osFamily: OsFilter, months: number) => void;
}) {
  const { plans, settings, user } = useApp();
  const { navigate } = useRouter();
  const [osFilter, setOsFilter] = useState<OsFilter>(initialOs);
  const [months, setMonths] = useState<1 | 3 | 6 | 12>(1);

  const discounts: Record<number, number> = {
    1: 0,
    3: Number(settings?.discount_3m || 5),
    6: Number(settings?.discount_6m || 10),
    12: Number(settings?.discount_12m || 15),
  };

  const visiblePlans = useMemo(() => {
    if (osFilter === 'windows') return plans.filter((p) => p.windows_supported);
    return plans;
  }, [plans, osFilter]);

  const handleOrder = (plan: VpsPlan) => {
    if (onSelectPlan) {
      onSelectPlan(plan, osFilter, months);
      return;
    }
    const qs = new URLSearchParams({
      plan: String(plan.id),
      months: String(months),
      ...(osFilter !== 'all' ? { os: osFilter } : {}),
    }).toString();
    const target = `/dashboard/buy?${qs}`;
    if (user && user.profile_completed) navigate(target);
    else if (user) navigate(`/register?step=onboarding&next=${encodeURIComponent(target)}`);
    else navigate(`/register?next=${encodeURIComponent(target)}`);
  };

  return (
    <section id="pricing" className="py-20 sm:py-24 bg-[#F7F9FC] scroll-mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="max-w-2xl mx-auto text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1 text-xs font-bold text-emerald-800 mb-4">
            ۵۰٪ ارزان‌تر از میانگین رقبای ابری
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-slate-950 tracking-tight leading-tight">{title}</h2>
          <p className="mt-3 text-slate-600 text-[15px] sm:text-base leading-relaxed">{subtitle}</p>
        </div>

        {/* Controls */}
        <div className="mt-10 flex flex-col md:flex-row items-center justify-center gap-4">
          {/* OS Switch */}
          <div className="inline-flex items-center rounded-2xl bg-white border border-slate-200 p-1.5 shadow-xs">
            {[
              { id: 'all', label: 'همه سیستم‌عامل‌ها', icon: null },
              { id: 'linux', label: 'لینوکس (SSH)', icon: Terminal },
              { id: 'windows', label: 'ویندوز (RDP)', icon: Monitor },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = osFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setOsFilter(tab.id as OsFilter)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    active ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {Icon && <Icon className="h-4 w-4" />}
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Billing cycle */}
          <div className="inline-flex items-center rounded-2xl bg-white border border-slate-200 p-1.5 shadow-xs">
            {([1, 3, 6, 12] as const).map((m) => {
              const active = months === m;
              const d = discounts[m];
              return (
                <button
                  key={m}
                  onClick={() => setMonths(m)}
                  className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    active ? 'bg-emerald-500 text-slate-950 font-bold shadow-xs' : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {m === 1 ? 'ماهانه' : `${toFa(m)} ماهه`}
                  {d > 0 && (
                    <span className={`mr-1 text-[11px] ${active ? 'text-slate-900/80' : 'text-emerald-600'}`}>
                      ({toFa(d)}٪-)
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Grid of 6 exact plans */}
        <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {visiblePlans.map((plan, idx) => {
            const popular = Boolean(plan.is_popular);
            const disc = discounts[months] || 0;
            const winExtra = osFilter === 'windows' ? Number(plan.windows_extra_toman || 0) : 0;
            const monthlyBase = Number(plan.price_toman) + winExtra;
            const monthlyEffective = Math.round((monthlyBase * (100 - disc)) / 100);
            const compPrice = Number(plan.competitor_price_toman || 0);
            const savePct = compPrice > monthlyEffective ? Math.round(((compPrice - monthlyEffective) / compPrice) * 100) : 0;
            const saveToman = Math.max(0, compPrice - monthlyEffective);

            return (
              <ScrollRise3D key={plan.id} delay={idx % 3} distance={75} tilt={13} className="h-full">
                <Tilt3DCard dark={popular} maxTilt={6} className="h-full rounded-3xl">
                  <div
                    className={`relative h-full rounded-3xl p-7 flex flex-col justify-between transition-all duration-300 overflow-hidden ${
                      popular
                        ? 'bg-[#070B12] text-white border border-emerald-500/50 shadow-2xl shadow-emerald-950/25 lg:-translate-y-1.5'
                        : 'bg-white text-slate-900 border border-slate-200/90 hover:border-emerald-400/70 hover:shadow-xl hover:shadow-slate-900/5'
                    }`}
                  >
                    {popular && <BorderBeam size={260} duration={9} colorFrom="#34D399" colorTo="#06B6D4" borderWidth={1.8} />}

                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className={`text-xl font-black ${popular ? 'text-white' : 'text-slate-950'}`}>{plan.name}</h3>
                      <p className={`text-xs mt-1 ${popular ? 'text-slate-400' : 'text-slate-500'}`}>{plan.location}</p>
                    </div>
                    {plan.badge && (
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                          popular
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  {/* Price block */}
                  <div className={`mt-6 pb-6 border-b ${popular ? 'border-white/10' : 'border-slate-100'}`}>
                    {compPrice > 0 && (
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className={`text-xs line-through tabular-nums ${popular ? 'text-slate-500' : 'text-slate-400'}`}>
                          {formatToman(compPrice)} تومان
                        </span>
                        {savePct > 0 && (
                          <span className="rounded-md bg-emerald-500/15 text-emerald-500 px-1.5 py-0.5 text-[11px] font-bold tabular-nums">
                            {toFa(savePct)}٪ ارزان‌تر
                          </span>
                        )}
                      </div>
                    )}
                    <div className="flex items-baseline gap-1.5">
                      <span className={`text-3xl sm:text-[34px] font-black tabular-nums tracking-tight ${popular ? 'text-white' : 'text-slate-950'}`}>
                        {formatToman(monthlyEffective)}
                      </span>
                      <span className={`text-xs font-semibold ${popular ? 'text-slate-400' : 'text-slate-500'}`}>
                        تومان / ماهانه
                      </span>
                    </div>
                    {saveToman > 0 && (
                      <p className={`text-xs mt-1.5 tabular-nums ${popular ? 'text-emerald-400' : 'text-emerald-700'}`}>
                        صرفه‌جویی {formatToman(saveToman)} تومان در هر ماه
                      </p>
                    )}
                    {months > 1 && (
                      <p className={`text-[11px] mt-1 tabular-nums ${popular ? 'text-slate-400' : 'text-slate-500'}`}>
                        مجموع صورت‌حساب {toFa(months)} ماهه: {formatToman(monthlyEffective * months)} تومان
                      </p>
                    )}
                  </div>

                  {/* Core hardware specs */}
                  <ul className="mt-6 space-y-3 text-sm">
                    <li className="flex items-center justify-between">
                      <span className={`inline-flex items-center gap-2 ${popular ? 'text-slate-300' : 'text-slate-600'}`}>
                        <MemoryStick className="h-4 w-4 text-emerald-500" /> حافظه رم (RAM)
                      </span>
                      <strong className="ltr font-bold tabular-nums">{formatRamShort(plan.ram_mb)}</strong>
                    </li>
                    <li className="flex items-center justify-between">
                      <span className={`inline-flex items-center gap-2 ${popular ? 'text-slate-300' : 'text-slate-600'}`}>
                        <Cpu className="h-4 w-4 text-emerald-500" /> پردازنده (Processing)
                      </span>
                      <strong className="ltr font-bold tabular-nums">{plan.vcpu} vCPUs</strong>
                    </li>
                    <li className="flex items-center justify-between">
                      <span className={`inline-flex items-center gap-2 ${popular ? 'text-slate-300' : 'text-slate-600'}`}>
                        <HardDrive className="h-4 w-4 text-emerald-500" /> فضای ذخیره‌سازی
                      </span>
                      <strong className="ltr font-bold tabular-nums">{plan.ssd_gb} GB SSD</strong>
                    </li>
                    <li className="flex items-center justify-between">
                      <span className={`inline-flex items-center gap-2 ${popular ? 'text-slate-300' : 'text-slate-600'}`}>
                        <Globe className="h-4 w-4 text-emerald-500" /> ترافیک ماهانه
                      </span>
                      <strong className="ltr font-bold tabular-nums">{plan.transfer_tb} TB Transfer</strong>
                    </li>
                  </ul>

                  {/* OS & Network mini checklist */}
                  <div className={`mt-5 pt-4 border-t space-y-2 text-xs ${popular ? 'border-white/10 text-slate-300' : 'border-slate-100 text-slate-600'}`}>
                    <div className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      <span>شبکه <span className="ltr font-semibold">Dual-stack (IPv4 + IPv6)</span> ثابت</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      <span>
                        {plan.windows_supported
                          ? 'پشتیبانی کامل از لینوکس و ویندوز سرور'
                          : 'مخصوص سیستم‌عامل‌های لینوکس (Ubuntu / Debian)'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-7">
                  <button
                    onClick={() => handleOrder(plan)}
                    className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl py-3.5 px-5 text-sm font-bold transition-all cursor-pointer ${
                      popular
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/25'
                        : 'bg-slate-900 hover:bg-emerald-600 text-white'
                    }`}
                  >
                    سفارش {plan.name}
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  {plan.description && (
                    <p className={`mt-3 text-[11px] leading-relaxed text-center ${popular ? 'text-slate-400' : 'text-slate-500'}`}>
                      {plan.description}
                    </p>
                  )}
                </div>
                  </div>
                </Tilt3DCard>
              </ScrollRise3D>
            );
          })}
        </div>

        <div className="mt-8 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-xs text-slate-600 flex items-start gap-2.5 max-w-4xl mx-auto">
          <Info className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>شفافیت قیمت‌گذاری:</strong> قیمت مرجع خط‌خورده برای پلن‌های ۲ تا ۱۶ گیگابایت رم بر اساس میانگین لیست قیمت منتشرشده رقبای ابری به‌روز بازار ایران (پویاسازان و پارس‌آپتایم در آبان/آذر ۱۴۰۵) محاسبه شده و پلن‌های ۵۱۲ مگابایت و ۱ گیگابایت به‌صورت متناسب با همان رده برآورد شده‌اند. برای استفاده روان از ویندوز سرور (RDP)، پلن‌های ۲ گیگابایت رم به بالا پیشنهاد می‌شود.
          </p>
        </div>
      </div>
    </section>
  );
}
