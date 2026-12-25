import { useEffect, useState } from 'react';
import { Menu, X, Wallet, ArrowLeft, Sparkles, UserCheck } from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { Link, useRouter } from '../../lib/router';
import { useApp } from '../../lib/auth';
import { formatToman } from '../../lib/format';

const NAV_LINKS = [
  { to: '/pricing', label: 'تعرفه‌ها' },
  { to: '/vps-usa', label: 'VPS آمریکا' },
  { to: '/vps-windows', label: 'VPS ویندوز' },
  { to: '/vps-linux', label: 'VPS لینوکس' },
  { to: '/blog', label: 'راهنما و مقالات' },
  { to: '/faq', label: 'سوالات متداول' },
];

export function PublicHeader({ darkHero = false }: { darkHero?: boolean }) {
  const { user, settings } = useApp();
  const { path } = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [hideAnnounce, setHideAnnounce] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => setOpen(false), [path]);

  const isDark = darkHero && !scrolled;
  const brand = settings?.brand_name || 'ابرین';

  return (
    <>
      {settings?.announcement_enabled === '1' && settings?.announcement_text && !hideAnnounce && (
        <div className="bg-gradient-to-l from-emerald-950 via-[#0A1922] to-slate-950 border-b border-emerald-500/20 text-emerald-100 text-xs sm:text-[13px] relative z-50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-center gap-2 text-center">
            <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span className="leading-snug">{settings.announcement_text}</span>
            <button
              onClick={() => setHideAnnounce(true)}
              aria-label="بستن اعلان"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <header
        className={`sticky top-0 z-40 transition-all duration-300 ${
          isDark
            ? 'bg-[#070B12]/80 border-b border-white/10 backdrop-blur-md text-white'
            : 'bg-white/90 border-b border-slate-200/80 backdrop-blur-md text-slate-900 shadow-[0_1px_12px_rgba(15,23,42,0.04)]'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[72px] flex items-center justify-between gap-4">
          <Link to="/" className="shrink-0">
            <BrandLogo dark={isDark} brandName={brand} />
          </Link>

          <nav aria-label="منوی اصلی" className="hidden lg:flex items-center gap-1">
            {NAV_LINKS.map((item) => {
              const active = path === item.to || (item.to !== '/' && path.startsWith(item.to + '/'));
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`px-3.5 py-2 rounded-lg text-[14px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? isDark
                        ? 'bg-white/10 text-emerald-300'
                        : 'bg-emerald-50 text-emerald-700'
                      : isDark
                      ? 'text-slate-300 hover:text-white hover:bg-white/5'
                      : 'text-slate-600 hover:text-slate-950 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden sm:flex items-center gap-2.5 shrink-0">
            {user ? (
              <>
                <Link
                  to="/dashboard/wallet"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                    isDark
                      ? 'border-white/15 bg-white/5 text-emerald-300 hover:bg-white/10'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                  {formatToman(user.wallet_balance)} تومان
                </Link>
                <Link
                  to="/dashboard"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2.5 text-sm font-bold shadow-sm transition-colors whitespace-nowrap"
                >
                  <UserCheck className="h-4 w-4" />
                  پنل کاربری
                </Link>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                    isDark ? 'text-slate-200 hover:bg-white/10' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  ورود
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2.5 text-sm font-bold shadow-sm shadow-emerald-500/20 transition-all whitespace-nowrap"
                >
                  ثبت‌نام رایگان
                  <ArrowLeft className="h-4 w-4" />
                </Link>
              </>
            )}
          </div>

          <button
            onClick={() => setOpen((v) => !v)}
            aria-label="باز کردن منو"
            className={`lg:hidden p-2 rounded-xl border cursor-pointer ${
              isDark ? 'border-white/15 text-white hover:bg-white/10' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {open && (
          <div className={`lg:hidden border-t px-4 py-4 space-y-2 ${isDark ? 'bg-[#0A101B] border-white/10' : 'bg-white border-slate-200'}`}>
            {NAV_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={`block px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                  isDark ? 'text-slate-200 hover:bg-white/10' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </Link>
            ))}
            <div className="pt-3 border-t border-slate-500/15 flex flex-col gap-2">
              {user ? (
                <Link to="/dashboard" className="w-full text-center rounded-xl bg-emerald-500 text-slate-950 py-2.5 text-sm font-bold">
                  ورود به پنل کاربری ({formatToman(user.wallet_balance)} تومان)
                </Link>
              ) : (
                <>
                  <Link to="/register" className="w-full text-center rounded-xl bg-emerald-500 text-slate-950 py-2.5 text-sm font-bold">
                    ثبت‌نام و شروع با گوگل
                  </Link>
                  <Link
                    to="/login"
                    className={`w-full text-center rounded-xl border py-2.5 text-sm font-semibold ${
                      isDark ? 'border-white/15 text-white' : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    ورود به حساب
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>
    </>
  );
}
