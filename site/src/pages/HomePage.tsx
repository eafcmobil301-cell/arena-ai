import { useEffect, useState } from 'react';
import {
  ArrowLeft, CheckCircle2, ChevronDown, Cpu, Globe, HardDrive, Headphones,
  Lock, Monitor, ShieldCheck, Terminal, Wallet, Zap, BookOpen, Clock,
} from 'lucide-react';
import { PublicHeader } from '../components/layout/PublicHeader';
import { PublicFooter } from '../components/layout/PublicFooter';
import { PricingSection } from '../components/PricingSection';
import { ShimmerButton } from '../components/magicui/shimmer-button';
import { Marquee } from '../components/magicui/marquee';
import { MagicCard } from '../components/magicui/magic-card';
import { DotPattern } from '../components/magicui/dot-pattern';
import { BlurFade } from '../components/magicui/blur-fade';
import { Hero3DStage, ScrollFloatImage3D, ScrollRise3D, Tilt3DCard } from '../components/Scroll3D';
import { Link, useRouter } from '../lib/router';
import { useApp } from '../lib/auth';
import { formatToman, toFa } from '../lib/format';
import { updateDocumentSeo } from '../lib/seo';

const OS_STRIP = [
  'Ubuntu 24.04 LTS', 'Windows Server 2025', 'Debian 12 Bookworm', 'Windows Server 2022',
  'AlmaLinux 9', 'Rocky Linux 9', 'Windows Server 2019', 'CentOS Stream 9',
  'Dual-stack IPv4 + IPv6', 'Full Root SSH', 'Remote Desktop RDP', 'US-East SSD Cloud',
];

const DEFAULT_COMPARE = [
  { ramMb: 2048, ram: '2 GB', label: '۲ گیگابایت رم', abrin: 1900000, prev: 3800000, market: 7600000, traffic: '۳ TB ترافیک واقعی ماهانه در ابرین' },
  { ramMb: 4096, ram: '4 GB', label: '۴ گیگابایت رم', abrin: 3215000, prev: 6430000, market: 12860000, traffic: '۴ TB ترافیک واقعی ماهانه در ابرین' },
  { ramMb: 8192, ram: '8 GB', label: '۸ گیگابایت رم', abrin: 6165000, prev: 12330000, market: 24660000, traffic: '۵ TB ترافیک واقعی ماهانه در ابرین' },
  { ramMb: 16384, ram: '16 GB', label: '۱۶ گیگابایت رم', abrin: 11225000, prev: 22450000, market: 44900000, traffic: '۶ TB ترافیک واقعی ماهانه در ابرین' },
];

const USE_CASES = [
  {
    id: 'web',
    label: 'سایت و اپلیکیشن',
    title: 'میزبانی سریع وب‌سایت، وردپرس، API و داکر',
    desc: 'با هارد SSD و ۲ هسته پردازنده روی تمام پلن‌های پایه، پروژه‌های Node.js، Python، PHP، Laravel و Docker را بدون محدودیت هاست اشتراکی و با دسترسی کامل Root اجرا کنید.',
    bullets: ['ترافیک ماهانه ۱ تا ۶ ترابایت بدون قطعی', 'پشتیبانی کامل از Ubuntu 24.04 و Debian 12', 'آی‌پی ثابت IPv4 + IPv6 برای اتصال دامنه و SSL'],
    recPlan: 'ابرین کر (2 GB RAM)',
    os: 'linux' as const,
  },
  {
    id: 'trade',
    label: 'ترید و ویندوز (RDP)',
    title: 'سرور مجازی ویندوز آمریکا با ریموت دسکتاپ روان',
    desc: 'اگر برای ترید، متاتریدر، مرورگر دسکتاپ یا مدیریت حساب‌های بین‌المللی نیاز به یک ویندوز روشن ۲۴ ساعته با آی‌پی ثابت آمریکا دارید، نسخه‌های Windows Server 2022 و 2019 دقیقاً برای شماست.',
    bullets: ['اتصال مستقیم از موبایل و کامپیوتر با Remote Desktop', 'آی‌پی تمیز و حفاظت‌شده به‌دلیل احراز هویت کاربران', 'مناسب اجرای ۲۴ ساعته نرم‌افزارهای تحلیلی'],
    recPlan: 'ابرین پرو (4 GB RAM)',
    os: 'windows' as const,
  },
  {
    id: 'bots',
    label: 'ربات و اتوماسیون',
    title: 'اجرای مداوم ربات تلگرام، n8n و اسکریپت‌های هوش مصنوعی',
    desc: 'دسترسی بدون محدودیت از دیتاسنتر آمریکا به APIهای جهانی (تلگرام، OpenAI، گیت‌هاب، وب‌هوک‌ها و سرویس‌های ابری) با کمترین تاخیر و اقتصادی‌ترین تعرفه.',
    bullets: ['پینگ بسیار پایین به سرورهای API بین‌المللی', 'شروع فوق‌اقتصادی از ۵۱۲ مگابایت تا ۴ گیگابایت رم', 'مناسب n8n، کرانجاب‌ها، کرالر و ربات‌های تجاری'],
    recPlan: 'ابرین استارت (1 GB RAM)',
    os: 'linux' as const,
  },
  {
    id: 'team',
    label: 'تیم‌ها و سازمان',
    title: 'زیرساخت مقیاس‌پذیر برای تیم‌های مهندسی و دیتابیس',
    desc: 'پلن‌های ۸ و ۱۶ گیگابایت رم با ۱۶۰ تا ۳۲۰ گیگابایت فضای SSD برای سرورهای چندکاربره ویندوز، محیط‌های Staging، GitLab Runner و پایگاه‌داده‌های پرترافیک.',
    bullets: ['تا ۳۲۰ گیگابایت SSD و ۶ ترابایت ترافیک', '۵۰٪ کاهش قیمت در تعرفه‌های جدید ابرین', 'پشتیبانی مستقیم تیکتی برای ارتقا و پیگیری'],
    recPlan: 'ابرین اسکیل / اولترا (8–16 GB)',
    os: 'all' as const,
  },
];

export function HomePage() {
  const { settings, plans, faqs, posts } = useApp();
  const { navigate } = useRouter();
  const [compIdx, setCompIdx] = useState(0);
  const [useCaseId, setUseCaseId] = useState('web');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const brand = settings?.brand_name || 'ابرین';

  useEffect(() => {
    if (settings) {
      updateDocumentSeo({
        title: settings.seo_title || `خرید VPS آمریکا | ${brand}`,
        description: settings.seo_description,
        canonicalPath: '/',
        domain: settings.domain,
      });
    }
  }, [settings, brand]);

  const compareRows = DEFAULT_COMPARE.map((row) => {
    const live = plans.find((p) => Number(p.ram_mb) === row.ramMb);
    const abrin = live ? Number(live.price_toman) : row.abrin;
    const prev = live && Number(live.competitor_price_toman) > abrin ? Number(live.competitor_price_toman) : row.prev;
    return { ...row, abrin, prev };
  });
  const activeComp = compareRows[compIdx];
  const maxBar = Math.max(activeComp.market, activeComp.prev, activeComp.abrin);
  const yearlySave = Math.max(0, activeComp.prev - activeComp.abrin) * 12;
  const activeUseCase = USE_CASES.find((u) => u.id === useCaseId) || USE_CASES[0];

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader darkHero />

      <main className="flex-1">
        {/* HERO SECTION — 3D Obsidian Flagship */}
        <section className="relative bg-[#070B12] text-white overflow-hidden">
          <div className="absolute inset-0 bg-arch-grid opacity-55 pointer-events-none" />
          {/* Animated 3D Perspective Grid Floor */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] overflow-hidden">
            <div className="hero-grid-3d w-full h-full" />
          </div>
          {/* Fast WebP backdrop + rich ambient gradients */}
          <div className="absolute inset-0 pointer-events-none">
            <img
              src="/hero-datacenter.webp"
              alt="زیرساخت سرور مجازی و دیتاسنتر ابری آمریکا در ابرین"
              className="w-full h-full object-cover object-left opacity-35 lg:opacity-45"
              fetchPriority="high"
            />
            <div className="absolute inset-0 bg-gradient-to-l from-[#070B12] via-[#070B12]/82 to-[#070B12]/55" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#070B12] via-transparent to-[#070B12]/60" />
            <div
              className="absolute -top-32 left-1/4 w-[620px] h-[420px] rounded-full blur-3xl opacity-30"
              style={{ background: 'radial-gradient(circle, rgba(16,185,129,0.55), rgba(6,182,212,0.22) 55%, transparent 75%)' }}
            />
          </div>

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-16 sm:pt-18 sm:pb-24 lg:pt-22 lg:pb-28">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-6 items-center">
              <div className="lg:col-span-7">
              <BlurFade delay={0.05}>
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 backdrop-blur-md shadow-[0_0_25px_rgba(16,185,129,0.2)]">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  زیرساخت ابری آمریکا (US-East) • Dual-stack SSD
                </div>
              </BlurFade>

              <BlurFade delay={0.12}>
                <h1 className="mt-6 text-4xl sm:text-5xl lg:text-[58px] font-black leading-[1.18] tracking-tight text-white">
                  خرید VPS آمریکا
                  <span className="block mt-2 bg-gradient-to-l from-emerald-300 via-emerald-400 to-cyan-300 bg-clip-text text-transparent">
                    با ۵۰٪ تخفیف در تعرفه‌های جدید
                  </span>
                </h1>
              </BlurFade>

              <BlurFade delay={0.2}>
                <p className="mt-6 text-base sm:text-lg text-slate-300 leading-[1.9] max-w-xl">
                  سرور مجازی قدرتمند در دیتاسنتر آمریکا با حافظه SSD، تا ۶ ترابایت ترافیک ماهانه، آی‌پی اختصاصی ثابت (IPv4 و IPv6)
                  و نصب <strong className="text-white">لینوکس یا ویندوز سرور</strong> — بدون نیاز به کارت ارزی و با پرداخت ریالی در {brand}.
                </p>
              </BlurFade>

              <BlurFade delay={0.28}>
                <div className="mt-9 flex flex-wrap items-center gap-3.5">
                  <ShimmerButton
                    onClick={() => document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' })}
                    background="linear-gradient(135deg, #10B981 0%, #059669 100%)"
                    shimmerColor="#d1fae5"
                    borderRadius="16px"
                    className="px-7 py-4 text-sm sm:text-base font-extrabold text-slate-950 shadow-xl shadow-emerald-500/25 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 text-slate-950">
                      مشاهده تعرفه‌ها و خرید VPS
                      <ArrowLeft className="h-4 w-4" />
                    </span>
                  </ShimmerButton>
                  <Link
                    to="/register"
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/20 bg-white/5 hover:bg-white/10 backdrop-blur-sm px-6 py-4 text-sm sm:text-base font-bold text-white transition-all"
                  >
                    ثبت‌نام سریع با گوگل
                  </Link>
                </div>
              </BlurFade>

              <BlurFade delay={0.36}>
                <div className="mt-12 grid grid-cols-2 sm:grid-cols-4 gap-6 pt-8 border-t border-white/10">
                  <div>
                    <div className="text-2xl sm:text-3xl font-black text-emerald-400 tabular-nums">۵۰٪</div>
                    <div className="text-xs text-slate-400 mt-1">کاهش قیمت تعرفه‌ها</div>
                  </div>
                  <div>
                    <div className="text-2xl sm:text-3xl font-black text-white tabular-nums">۶ TB</div>
                    <div className="text-xs text-slate-400 mt-1">ترافیک واقعی ماهانه</div>
                  </div>
                  <div>
                    <div className="text-2xl sm:text-3xl font-black text-white">۱۰+</div>
                    <div className="text-xs text-slate-400 mt-1">نسخه لینوکس و ویندوز</div>
                  </div>
                  <div>
                    <div className="text-2xl sm:text-3xl font-black text-cyan-300 ltr text-right">IPv4/v6</div>
                    <div className="text-xs text-slate-400 mt-1">آی‌پی ثابت Dual-stack</div>
                  </div>
                </div>
              </BlurFade>
              </div>

              {/* Interactive Scroll-Rising 3D Centerpiece */}
              <div className="lg:col-span-5">
                <Hero3DStage />
              </div>
            </div>
          </div>

          {/* Subtle clean OS marquee ticker */}
          <div className="relative border-t border-white/10 bg-[#05080E]/85 py-3.5" dir="ltr">
            <Marquee pauseOnHover className="[--duration:34s] [--gap:2.5rem]">
              {OS_STRIP.map((item) => (
                <span key={item} className="inline-flex items-center gap-2 text-xs font-medium tracking-wide text-slate-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/80" />
                  {item}
                </span>
              ))}
            </Marquee>
          </div>
        </section>

        {/* 3D SCROLL-RISE SHOWCASE BAND */}
        <section className="relative bg-[#070B12] text-white py-20 sm:py-28 overflow-hidden border-t border-white/5">
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-arch-grid opacity-30" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 space-y-24 sm:space-y-32">
            <ScrollRise3D distance={60} tilt={10} className="text-center max-w-2xl mx-auto">
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-bold text-emerald-300">
                معماری نسل جدید {brand}
              </span>
              <h2 className="mt-4 text-3xl sm:text-4xl font-black tracking-tight leading-snug">
                زیرساختی که همگام با رشد شما
                <span className="bg-gradient-to-l from-emerald-300 to-cyan-300 bg-clip-text text-transparent"> اوج می‌گیرد</span>
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-400 leading-relaxed">
                هر لایه از سرورهای مجازی اَبرین با تمرکز روی سرعت واقعی، پایداری شبکه آمریکا و امنیت آی‌پی طراحی شده است.
              </p>
            </ScrollRise3D>

            {/* Chapter 1: 3D Server Cube */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <div className="lg:col-span-6 order-2 lg:order-1">
                <ScrollRise3D distance={75} tilt={12}>
                  <div className="text-xs font-extrabold text-emerald-400 tracking-wider ltr text-right">۰۱ / COMPUTE &amp; NVME SSD</div>
                  <h3 className="mt-3 text-2xl sm:text-3xl font-black leading-snug">
                    قدرت پردازش واقعی و دیسک SSD فوق‌سریع
                  </h3>
                  <p className="mt-4 text-sm sm:text-[15px] text-slate-300 leading-[1.95]">
                    حتی روی اقتصادی‌ترین پلن ۵۱۲ مگابایتی، <strong className="text-white">۲ هسته پردازنده vCPU</strong> دریافت می‌کنید.
                    از اجرای وب‌سایت و بات‌های تلگرام گرفته تا ترید، ریموت دسکتاپ ویندوز و داکر — بدون افت سرعت و افت منابع.
                  </p>
                  <div className="mt-6 grid grid-cols-3 gap-3">
                    {[['تا ۱۶ GB', 'حافظه رم'], ['۲ تا ۴', 'هسته vCPU'], ['تا ۳۲۰ GB', 'فضای SSD']].map(([v, l]) => (
                      <div key={l} className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 text-center backdrop-blur-sm">
                        <div className="text-base sm:text-lg font-black text-emerald-300 tabular-nums">{v}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{l}</div>
                      </div>
                    ))}
                  </div>
                </ScrollRise3D>
              </div>
              <div className="lg:col-span-6 order-1 lg:order-2">
                <ScrollFloatImage3D
                  src="/3d-server-cube.webp"
                  alt="مکعب سخت‌افزاری سرور ابری سه‌بعدی"
                  glowColor="rgba(16, 185, 129, 0.42)"
                  direction="left"
                />
              </div>
            </div>

            {/* Chapter 2: 3D Globe Network */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <div className="lg:col-span-6">
                <ScrollFloatImage3D
                  src="/3d-globe-network.webp"
                  alt="شبکه جهانی دیتاسنتر آمریکای شرقی سه‌بعدی"
                  glowColor="rgba(6, 182, 212, 0.42)"
                  direction="right"
                />
              </div>
              <div className="lg:col-span-6">
                <ScrollRise3D distance={75} tilt={12}>
                  <div className="text-xs font-extrabold text-cyan-300 tracking-wider ltr text-right">۰۲ / US-EAST GLOBAL NETWORK</div>
                  <h3 className="mt-3 text-2xl sm:text-3xl font-black leading-snug">
                    لوکیشن آمریکا با تا ۶ ترابایت ترافیک ماهانه
                  </h3>
                  <p className="mt-4 text-sm sm:text-[15px] text-slate-300 leading-[1.95]">
                    تمامی سرورها در دیتاسنتر معتبر <strong className="text-white">اوهایو آمریکا (US-East)</strong> با یک آدرس IPv4 اختصاصی و IPv6 هم‌زمان (Dual-stack) تحویل می‌شوند. اتصال پایدار به سرویس‌های هوش مصنوعی، صرافی‌های مجاز، APIها و شبکه‌های جهانی.
                  </p>
                  <ul className="mt-5 space-y-2.5 text-sm text-slate-300">
                    {['۱ تا ۶ ترابایت ترافیک واقعی ماهانه', 'آی‌پی اختصاصی ثابت و ثبت‌شده در آمریکا', 'پینگ پایدار و آپتایم تضمین‌شده ۹۹.۹۵٪'].map((item) => (
                      <li key={item} className="flex items-center gap-2.5">
                        <CheckCircle2 className="h-4 w-4 text-cyan-400 shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </ScrollRise3D>
              </div>
            </div>

            {/* Chapter 3: 3D Shield Core */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <div className="lg:col-span-6 order-2 lg:order-1">
                <ScrollRise3D distance={75} tilt={12}>
                  <div className="text-xs font-extrabold text-emerald-400 tracking-wider ltr text-right">۰۳ / CLEAN IP &amp; VERIFIED SECURITY</div>
                  <h3 className="mt-3 text-2xl sm:text-3xl font-black leading-snug">
                    امنیت واقعی و آی‌پی تمیز دور از لیست سیاه
                  </h3>
                  <p className="mt-4 text-sm sm:text-[15px] text-slate-300 leading-[1.95]">
                    با احراز هویت سریع و یک‌باره در پنل کاربری، رنج آی‌پی‌های {brand} از اسپمرها و فعالیت‌های مخرب محافظت می‌شود. دسترسی کامل Root/Administrator، رمزنگاری نشست‌ها و مدارک هویتی محرمانه در فضای ایزوله نگهداری می‌شوند.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link
                      to="/register"
                      className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-5 py-3 text-sm font-extrabold transition-colors"
                    >
                      شروع احراز هویت و خرید
                      <ArrowLeft className="h-4 w-4" />
                    </Link>
                    <a
                      href="#pricing"
                      className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/5 hover:bg-white/10 text-white px-5 py-3 text-sm font-bold transition-colors"
                    >
                      مقایسه پلن‌ها
                    </a>
                  </div>
                </ScrollRise3D>
              </div>
              <div className="lg:col-span-6 order-1 lg:order-2">
                <ScrollFloatImage3D
                  src="/3d-shield-core.webp"
                  alt="سپر امنیتی و احراز هویت سه‌بعدی"
                  glowColor="rgba(52, 211, 153, 0.38)"
                  direction="left"
                />
              </div>
            </div>
          </div>
          {/* Smooth gradient transition into porcelain light pricing */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#F7F9FC] to-transparent" />
        </section>

        {/* PRICING SECTION */}
        <PricingSection />

        {/* PRICE TRANSPARENCY COMPARISON (NO COMPETITOR NAMES) */}
        <section id="compare" className="py-20 bg-white border-y border-slate-200/80">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-5">
                <span className="text-xs font-bold text-emerald-700 tracking-wide">تعرفه‌های جدید ابرین (۵۰٪ کاهش قیمت)</span>
                <h2 className="mt-2 text-2xl sm:text-3xl font-black text-slate-950 leading-snug">
                  همان کیفیت و منابع، با نصف قیمت قبلی
                </h2>
                <p className="mt-3 text-sm sm:text-[15px] text-slate-600 leading-relaxed">
                  میزان رم مورد نظرتان را انتخاب کنید تا تعرفه جدید <strong>{brand}</strong> را در مقایسه با قیمت قبلی و میانگین بازار سرور مجازی آمریکا ببینید.
                </p>

                <div className="mt-6 flex flex-wrap gap-2">
                  {compareRows.map((item, i) => (
                    <button
                      key={item.ram}
                      onClick={() => setCompIdx(i)}
                      className={`px-4 py-2 rounded-xl text-sm font-bold border transition-all cursor-pointer ltr ${
                        compIdx === i
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      {item.ram} RAM
                    </button>
                  ))}
                </div>

                <div className="mt-6 rounded-2xl bg-emerald-50 border border-emerald-200/80 p-4">
                  <div className="text-xs font-semibold text-emerald-800">صرفه‌جویی سالانه شما نسبت به تعرفه قبلی ({activeComp.label}):</div>
                  <div className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">
                    {formatToman(yearlySave)} تومان
                  </div>
                  <div className="text-xs text-emerald-800/80 mt-1">{activeComp.traffic}</div>
                </div>
              </div>

              <div className="lg:col-span-7">
                <div className="rounded-3xl border border-slate-200 bg-[#F8FAFC] p-6 sm:p-8 space-y-6">
                  {[
                    { name: `${brand} — تعرفه جدید (پیشنهاد ما)`, price: activeComp.abrin, highlight: true },
                    { name: `${brand} — تعرفه قبلی`, price: activeComp.prev, highlight: false },
                    { name: 'میانگین رایج بازار (VPS آمریکا)', price: activeComp.market, highlight: false },
                  ].map((row) => {
                    const pct = Math.max(12, Math.round((row.price / maxBar) * 100));
                    return (
                      <div key={row.name}>
                        <div className="flex items-center justify-between text-sm mb-2">
                          <span className={`font-bold ${row.highlight ? 'text-emerald-700' : 'text-slate-700'}`}>
                            {row.name}
                          </span>
                          <span className={`font-extrabold tabular-nums ${row.highlight ? 'text-emerald-700 text-base' : 'text-slate-600'}`}>
                            {formatToman(row.price)} تومان
                          </span>
                        </div>
                        <div className="h-4 rounded-full bg-slate-200/80 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              row.highlight ? 'bg-gradient-to-l from-emerald-400 to-emerald-600' : 'bg-slate-400/70'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-200">
                    * مبالغ بدون هزینه پنهان و بدون هزینه راه‌اندازی، همراه با ترافیک ماهانه بالا و آی‌پی اختصاصی است.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* WHY ABRIN — BENTO FEATURES */}
        <section className="py-20 sm:py-24 bg-[#F7F9FC]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl">
              <span className="text-xs font-bold text-emerald-700">چرا حرفه‌ای‌ها {brand} را انتخاب می‌کنند؟</span>
              <h2 className="mt-2 text-3xl sm:text-4xl font-black text-slate-950 tracking-tight">
                مهندسی‌شده برای سرعت، شفافیت و آرامش خاطر
              </h2>
            </div>

            <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[
                {
                  icon: Zap,
                  title: 'قیمت منصفانه، بدون هزینه پنهان',
                  desc: 'هزینه راه‌اندازی صفر است و همان عددی که در کارت تعرفه می‌بینید دقیقاً از کیف پولتان کسر می‌شود. همچنین تا ۶ ترابایت ترافیک ماهانه رایگان روی پلن‌ها دارید.',
                },
                {
                  icon: Monitor,
                  title: 'لینوکس و ویندوز سرور کنار هم',
                  desc: 'فرقی ندارد توسعه‌دهنده لینوکس باشید یا کاربر ویندوز و RDP؛ Ubuntu، Debian، AlmaLinux، Rocky و Windows Server 2019/2022/2025 آماده انتخاب هستند.',
                },
                {
                  icon: Globe,
                  title: 'آی‌پی ثابت آمریکا (Dual-stack)',
                  desc: 'تمامی سرورها در لوکیشن اوهایو آمریکا (US-East) با یک آدرس IPv4 اختصاصی و IPv6 ارائه می‌شوند؛ ایده‌آل برای دسترسی پایدار به سرویس‌های بین‌المللی.',
                },
                {
                  icon: ShieldCheck,
                  title: 'آی‌پی تمیز با احراز هویت واقعی',
                  desc: 'به لطف بررسی هویت پیش از اولین خرید، جلوی سوءاستفاده و اسپمرها گرفته می‌شود تا آی‌پی سرور شما سالم، معتبر و دور از لیست سیاه بماند.',
                },
                {
                  icon: HardDrive,
                  title: 'هارد SSD پرسرعت و ۲ تا ۴ هسته vCPU',
                  desc: 'از ۲۰ تا ۳۲۰ گیگابایت حافظه SSD سریع و ۲ هسته پردازنده حتی در کوچک‌ترین پلن ۵۱۲ مگابایتی برای اجرای بدون لگ سرویس‌ها و دیتابیس.',
                },
                {
                  icon: Headphones,
                  title: 'پرداخت ریالی و پشتیبانی تیکتی',
                  desc: 'بدون دردسر دلار و پی‌پال، کیف پولتان را کارت‌به‌کارت شارژ کنید، وضعیت رسید و سفارش را زنده ببینید و هر زمان نیاز بود با پشتیبانی در ارتباط باشید.',
                },
              ].map((feat, i) => {
                const Icon = feat.icon;
                return (
                  <ScrollRise3D key={feat.title} delay={i % 3} distance={65} tilt={12} className="h-full">
                    <Tilt3DCard maxTilt={6} className="h-full rounded-3xl">
                      <MagicCard
                        className="h-full rounded-3xl border border-slate-200/90 bg-white p-7"
                        gradientColor="#10B981"
                        gradientOpacity={0.08}
                        gradientFrom="#10B981"
                        gradientTo="#06B6D4"
                      >
                        <div className="h-11 w-11 rounded-2xl bg-emerald-50 border border-emerald-200/70 text-emerald-700 flex items-center justify-center mb-5">
                          <Icon className="h-5 w-5" />
                        </div>
                        <h3 className="text-lg font-extrabold text-slate-950">{feat.title}</h3>
                        <p className="mt-2.5 text-sm text-slate-600 leading-[1.85]">{feat.desc}</p>
                      </MagicCard>
                    </Tilt3DCard>
                  </ScrollRise3D>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4-STEP FUNNEL (DARK) */}
        <section className="relative py-20 sm:py-24 bg-[#070B12] text-white overflow-hidden">
          <DotPattern className="opacity-20 text-emerald-400" width={28} height={28} cr={1} />
          <div className="relative max-w-7xl mx-auto px-4 sm:px-6">
            <div className="text-center max-w-2xl mx-auto">
              <span className="text-xs font-bold text-emerald-400">مسیر شفاف از ثبت‌نام تا روشن شدن سرور</span>
              <h2 className="mt-2 text-3xl sm:text-4xl font-black tracking-tight">در ۴ قدم ساده سرور خود را بگیرید</h2>
            </div>

            <div className="mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                { step: '۰۱', icon: Terminal, title: 'ورود سریع با گوگل', desc: 'حساب گوگل خود را انتخاب کنید، یک نام دلخواه و رمز عبور بگذارید و وارد پنل شوید.' },
                { step: '۰۲', icon: Lock, title: 'احراز هویت یک‌باره', desc: 'مشخصات فردی و تصویر کارت ملی یا شناسنامه را ارسال کنید تا توسط مدیریت تأیید شود.' },
                { step: '۰۳', icon: Wallet, title: 'شارژ کیف پول', desc: 'مبلغ را وارد کنید، به شماره کارت فعال واریز نمایید و تصویر رسید را آپلود کنید.' },
                { step: '۰۴', icon: Cpu, title: 'خرید و دریافت VPS', desc: 'پلن و سیستم‌عامل (لینوکس/ویندوز) را انتخاب کنید و اطلاعات اتصال را تحویل بگیرید.' },
              ].map((s) => {
                const Icon = s.icon;
                return (
                  <div key={s.step} className="rounded-3xl border border-white/10 bg-white/[0.03] backdrop-blur-sm p-6 relative">
                    <div className="flex items-center justify-between mb-6">
                      <span className="h-11 w-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="text-3xl font-black text-white/15 tabular-nums">{s.step}</span>
                    </div>
                    <h3 className="text-base font-extrabold text-white">{s.title}</h3>
                    <p className="mt-2 text-sm text-slate-400 leading-relaxed">{s.desc}</p>
                  </div>
                );
              })}
            </div>

            <div className="mt-12 text-center">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-7 py-3.5 text-sm font-extrabold transition-all shadow-lg shadow-emerald-500/20"
              >
                همین الان حساب بسازید
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>

        {/* USE CASES SWITCHER */}
        <section className="py-20 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="text-center max-w-xl mx-auto">
              <h2 className="text-3xl font-black text-slate-950">کدام سرور برای کار شما مناسب‌تر است؟</h2>
              <p className="mt-2.5 text-sm text-slate-600">کاربردتان را انتخاب کنید تا بهترین ترکیب پلن و سیستم‌عامل را ببینید.</p>
            </div>

            <div className="mt-8 flex flex-wrap justify-center gap-2">
              {USE_CASES.map((u) => (
                <button
                  key={u.id}
                  onClick={() => setUseCaseId(u.id)}
                  className={`px-4 py-2.5 rounded-xl text-sm font-bold border transition-all cursor-pointer ${
                    useCaseId === u.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-emerald-400'
                  }`}
                >
                  {u.label}
                </button>
              ))}
            </div>

            <div className="mt-8 rounded-3xl border border-slate-200 bg-[#F8FAFC] p-7 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-8">
                <h3 className="text-2xl font-black text-slate-950">{activeUseCase.title}</h3>
                <p className="mt-3 text-slate-600 leading-[1.9]">{activeUseCase.desc}</p>
                <ul className="mt-5 space-y-2.5">
                  {activeUseCase.bullets.map((b) => (
                    <li key={b} className="flex items-center gap-2.5 text-sm font-medium text-slate-800">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      {b}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="lg:col-span-4 rounded-2xl bg-slate-900 text-white p-6 text-center">
                <div className="text-xs text-emerald-400 font-semibold">پیشنهاد کارشناسان {brand}</div>
                <div className="text-xl font-black mt-2">{activeUseCase.recPlan}</div>
                <div className="text-xs text-slate-400 mt-1">
                  سیستم‌عامل: {activeUseCase.os === 'windows' ? 'ویندوز سرور (RDP)' : activeUseCase.os === 'linux' ? 'لینوکس (Ubuntu / Debian)' : 'لینوکس یا ویندوز'}
                </div>
                <button
                  onClick={() => navigate(activeUseCase.os === 'windows' ? '/vps-windows' : activeUseCase.os === 'linux' ? '/vps-linux' : '/pricing')}
                  className="mt-5 w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-3 text-sm font-extrabold transition-colors cursor-pointer"
                >
                  مشاهده و سفارش
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* LONG-FORM SEO CONTENT + STICKY TOC */}
        <section className="py-20 bg-[#F7F9FC] border-t border-slate-200/80">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10">
            <aside className="lg:col-span-4">
              <div className="lg:sticky lg:top-24 rounded-3xl border border-slate-200 bg-white p-6">
                <div className="flex items-center gap-2 text-sm font-extrabold text-slate-950 mb-4">
                  <BookOpen className="h-4 w-4 text-emerald-600" />
                  فهرست راهنمای خرید VPS
                </div>
                <ul className="space-y-2.5 text-sm text-slate-600">
                  <li><a href="#seo-what" className="hover:text-emerald-700 transition-colors">سرور مجازی (VPS) چیست؟</a></li>
                  <li><a href="#seo-usa" className="hover:text-emerald-700 transition-colors">مزایای خرید VPS آمریکا</a></li>
                  <li><a href="#seo-os" className="hover:text-emerald-700 transition-colors">انتخاب بین لینوکس و ویندوز</a></li>
                  <li><a href="#seo-specs" className="hover:text-emerald-700 transition-colors">چگونه پلن مناسب را انتخاب کنیم؟</a></li>
                  <li><a href="#seo-kyc" className="hover:text-emerald-700 transition-colors">احراز هویت و امنیت آی‌پی</a></li>
                </ul>
                <div className="mt-6 pt-5 border-t border-slate-100">
                  <Link
                    to="/register"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-emerald-600 text-white py-3 text-xs font-bold transition-colors"
                  >
                    ساخت حساب و خرید VPS
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </aside>

            <article className="lg:col-span-8 seo-prose bg-white rounded-3xl border border-slate-200 p-7 sm:p-10">
              <h2 id="seo-what" className="!mt-0">سرور مجازی (VPS) چیست و چه زمانی به آن نیاز دارید؟</h2>
              <p>
                <strong>خرید VPS</strong> (Virtual Private Server) به این معناست که بخشی مجزا و اختصاصی از یک سرور فیزیکی قدرتمند را در یک دیتاسنتر معتبر در اختیار می‌گیرید. برخلاف هاست اشتراکی که صدها سایت روی یک محیط مشترک منابع را شریک می‌شوند، در سرور مجازی رم، فضای SSD، آی‌پی اختصاصی و سیستم‌عامل به‌طور مستقل برای شماست و دسترسی کامل مدیریتی (Root در لینوکس و Administrator در ویندوز) دارید.
              </p>

              <h2 id="seo-usa">مزایای خرید VPS آمریکا از {brand}</h2>
              <p>
                دیتاسنترهای شرق آمریکا (اوهایو — US-East) در قلب زیرساخت اینترنت جهان قرار دارند. با <strong>خرید سرور مجازی آمریکا</strong> در {brand} از شبکه پایدار Dual-stack (هر دو پروتکل IPv4 و IPv6)، دسترسی مستقیم به سرویس‌های بین‌المللی، APIهای برنامه‌نویسی و ترافیک ماهانه سخاوتمندانه از ۱ تا ۶ ترابایت بهره‌مند می‌شوید — در حالی که بسیاری از فروشندگان روی همین رده فقط ۱ ترابایت ترافیک می‌دهند.
              </p>

              <h2 id="seo-os">خرید VPS لینوکس یا VPS ویندوز؟</h2>
              <p>
                اگر هدفتان میزبانی سایت، اجرای داکر، Node.js، پایتون، دیتابیس یا ربات است، <Link to="/vps-linux" className="text-emerald-700 font-bold underline">خرید VPS لینوکس</Link> با توزیع‌هایی مثل Ubuntu 24.04 و Debian 12 کمترین مصرف رم و بیشترین سرعت را دارد. اما اگر می‌خواهید مثل کامپیوتر شخصی با محیط گرافیکی از طریق ریموت دسکتاپ کار کنید، <Link to="/vps-windows" className="text-emerald-700 font-bold underline">خرید VPS ویندوز</Link> (Windows Server 2019، 2022 و 2025) انتخاب ایده‌آل شماست.
              </p>

              <h2 id="seo-specs">چگونه بهترین پلن را بر اساس نیازتان انتخاب کنید؟</h2>
              <ul>
                <li><strong>۵۱۲ مگابایت تا ۱ گیگابایت رم (ابرین نانو و استارت):</strong> شروع اقتصادی برای سرویس‌های سبک لینوکسی، ربات‌ها و تست پروژه.</li>
                <li><strong>۲ گیگابایت رم (ابرین کر — پرفروش‌ترین):</strong> مناسب وب‌سایت‌ها، فروشگاه‌های متوسط، داکر و ویندوز سبک.</li>
                <li><strong>۴ تا ۸ گیگابایت رم (ابرین پرو و اسکیل):</strong> مناسب ویندوز سرور روان، متاتریدر، n8n و سرویس‌های هم‌زمان پرترافیک.</li>
                <li><strong>۱۶ گیگابایت رم (ابرین اولترا):</strong> حداکثر قدرت با ۴ هسته پردازنده و ۳۲۰ گیگابایت SSD برای سیستم‌های سازمانی.</li>
              </ul>

              <h2 id="seo-kyc">چرا احراز هویت در {brand} مهم است؟</h2>
              <p>
                پیش از اولین خرید، یک بار احراز هویت سریع انجام می‌دهید و مدارک شما به‌صورت خصوصی و امن نگهداری می‌شود. این سیاست باعث می‌شود رنج آی‌پی اختصاصی سرورهای آمریکا از هرگونه اسپم و سوءاستفاده در امان بماند و کیفیت سرویس همه کاربران حفظ شود.
              </p>
            </article>
          </div>
        </section>

        {/* BLOG PREVIEW */}
        {posts.length > 0 && (
          <section className="py-20 bg-white border-t border-slate-200/80">
            <div className="max-w-7xl mx-auto px-4 sm:px-6">
              <div className="flex items-end justify-between gap-4 mb-10">
                <div>
                  <span className="text-xs font-bold text-emerald-700">مجله تخصصی {brand}</span>
                  <h2 className="mt-1.5 text-2xl sm:text-3xl font-black text-slate-950">آخرین مقالات و آموزش‌های VPS</h2>
                </div>
                <Link to="/blog" className="text-sm font-bold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 whitespace-nowrap">
                  همه مقالات <ArrowLeft className="h-4 w-4" />
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {posts.slice(0, 3).map((post) => (
                  <Link
                    key={post.id}
                    to={`/blog/${post.slug}`}
                    className="group rounded-3xl border border-slate-200 bg-[#F8FAFC] hover:bg-white hover:border-emerald-400/70 hover:shadow-lg transition-all p-6 flex flex-col justify-between"
                  >
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 mb-3">
                        <Clock className="h-3.5 w-3.5 text-emerald-600" />
                        {toFa(post.reading_minutes)} دقیقه مطالعه
                      </div>
                      <h3 className="text-base font-extrabold text-slate-950 group-hover:text-emerald-700 transition-colors leading-snug">
                        {post.title}
                      </h3>
                      <p className="mt-2.5 text-sm text-slate-600 leading-relaxed line-clamp-3">{post.excerpt}</p>
                    </div>
                    <span className="mt-5 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                      مطالعه مقاله <ArrowLeft className="h-3.5 w-3.5 group-hover:-translate-x-1 transition-transform" />
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* FAQ */}
        <section id="faq" className="py-20 bg-[#F7F9FC] border-t border-slate-200/80">
          <div className="max-w-3xl mx-auto px-4 sm:px-6">
            <div className="text-center mb-10">
              <span className="text-xs font-bold text-emerald-700">پاسخ به پرسش‌های شما</span>
              <h2 className="mt-1.5 text-3xl font-black text-slate-950">سوالات متداول خرید VPS</h2>
            </div>
            <div className="space-y-3">
              {faqs.map((faq, i) => {
                const isOpen = openFaq === i;
                return (
                  <div key={faq.id} className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                    <button
                      onClick={() => setOpenFaq(isOpen ? null : i)}
                      className="w-full flex items-center justify-between gap-4 px-6 py-4.5 text-right text-sm sm:text-[15px] font-bold text-slate-950 hover:text-emerald-700 cursor-pointer"
                    >
                      <span>{faq.question}</span>
                      <ChevronDown className={`h-5 w-5 text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180 text-emerald-600' : ''}`} />
                    </button>
                    {isOpen && (
                      <div className="px-6 pb-5 text-sm text-slate-600 leading-[1.9] border-t border-slate-100 pt-3.5">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="py-24 bg-[#070B12] text-white relative overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[70%] overflow-hidden opacity-60">
            <div className="hero-grid-3d w-full h-full" />
          </div>
          <div className="absolute inset-0 bg-gradient-to-l from-emerald-500/15 via-transparent to-cyan-500/10 pointer-events-none" />
          <ScrollRise3D distance={60} tilt={10} className="relative max-w-4xl mx-auto px-4 sm:px-6 text-center">
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight">آماده خرید VPS آمریکا با ۵۰٪ تخفیف هستید؟</h2>
            <p className="mt-4 text-slate-300 max-w-xl mx-auto leading-relaxed">
              همین الان در کمتر از ۳۰ ثانیه با حساب گوگل ثبت‌نام کنید، احراز هویت را انجام دهید و سرور ابری خود را با ویندوز یا لینوکس سفارش دهید.
            </p>
            <div className="mt-8 flex justify-center">
              <ShimmerButton
                onClick={() => navigate('/register')}
                background="linear-gradient(135deg, #10B981 0%, #06B6D4 100%)"
                borderRadius="16px"
                className="px-8 py-4 text-base font-extrabold cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 text-slate-950">
                  شروع رایگان و ثبت‌نام
                  <ArrowLeft className="h-4 w-4" />
                </span>
              </ShimmerButton>
            </div>
          </ScrollRise3D>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
