import React, { useEffect, useState } from 'react';
import {
  Menu, X, LayoutDashboard, ShoppingCart, Server, Wallet, ShieldCheck,
  LifeBuoy, UserCog, LogOut, ExternalLink, AlertTriangle, CheckCircle2, Clock, Bell,
} from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { Link, useRouter } from '../../lib/router';
import { useApp } from '../../lib/auth';
import { apiFetch } from '../../lib/api';
import { formatToman, KYC_LABELS, toFa } from '../../lib/format';
import { updateDocumentSeo } from '../../lib/seo';

const MENU_ITEMS = [
  { to: '/dashboard', label: 'میز کار (داشبورد)', icon: LayoutDashboard, exact: true },
  { to: '/dashboard/buy', label: 'خرید VPS', icon: ShoppingCart, highlight: true },
  { to: '/dashboard/services', label: 'سرویس‌های من', icon: Server },
  { to: '/dashboard/wallet', label: 'شارژ کیف پول', icon: Wallet },
  { to: '/dashboard/kyc', label: 'احراز هویت', icon: ShieldCheck, badgeKyc: true },
  { to: '/dashboard/tickets', label: 'تیکت پشتیبانی', icon: LifeBuoy },
  { to: '/dashboard/profile', label: 'پروفایل و رمز عبور', icon: UserCog },
];

export function DashboardShell({ title, children }: { title: string; children: React.ReactNode }) {
  const { user, authLoading, logout, settings } = useApp();
  const { path, navigate } = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<Array<{ id: number; title: string; body: string; level: string; is_read: boolean; created_at: string }>>([]);
  const brand = settings?.brand_name || 'ابرین';

  useEffect(() => {
    if (user?.id) {
      apiFetch<{ notifications: typeof notifs }>('/api/notifications').then((r) => setNotifs(r.notifications || [])).catch(() => {});
    }
  }, [user?.id, path]);

  const unreadCount = notifs.filter((n) => !n.is_read).length;
  const markRead = async (id: number) => {
    setNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    await apiFetch(`/api/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
  };

  useEffect(() => {
    updateDocumentSeo({ title: `${title} | پنل کاربری ${brand}`, noindex: true });
  }, [title, brand]);

  useEffect(() => {
    if (!authLoading) {
      if (!user) navigate(`/login?next=${encodeURIComponent(path)}`, { replace: true });
      else if (!user.profile_completed) navigate('/register?step=onboarding', { replace: true });
    }
  }, [authLoading, user, path, navigate]);

  useEffect(() => setDrawerOpen(false), [path]);

  if (authLoading || !user || !user.profile_completed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F9FC] text-slate-500 text-sm">
        در حال بارگذاری پنل کاربری...
      </div>
    );
  }

  const kycInfo = KYC_LABELS[user.kyc_status] || KYC_LABELS.not_submitted;

  return (
    <div className="min-h-screen bg-[#F3F6FA] flex flex-col">
      {/* Top Bar with prominent Hamburger Menu button */}
      <header className="sticky top-0 z-30 h-[68px] bg-white/95 backdrop-blur-md border-b border-slate-200/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setDrawerOpen(true)}
              aria-label="باز کردن منوی کاربری"
              data-testid="hamburger-menu-btn"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 text-slate-800 px-3 py-2 text-sm font-bold transition-colors cursor-pointer"
            >
              <Menu className="h-5 w-5" />
              <span className="hidden sm:inline">منو</span>
            </button>
            <Link to="/dashboard">
              <BrandLogo compact brandName={brand} />
            </Link>
            <div className="hidden md:block border-r border-slate-200 pr-3">
              <div className="text-sm font-extrabold text-slate-900 leading-tight">{title}</div>
              <div className="text-[11px] text-slate-500">پنل کاربری {brand}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* In-app Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="اعلان‌ها"
                className="relative h-9 w-9 rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -left-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center">
                    {toFa(unreadCount)}
                  </span>
                )}
              </button>
              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute left-0 mt-2 w-80 max-w-[90vw] rounded-2xl bg-white border border-slate-200 shadow-2xl z-40 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                      <span className="text-xs font-black text-slate-900">اعلان‌ها و پیام‌های مدیریت</span>
                      {unreadCount > 0 && <span className="text-[10px] font-bold text-emerald-700">{toFa(unreadCount)} خوانده‌نشده</span>}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {!notifs.length && <div className="p-6 text-center text-xs text-slate-400">اعلانی وجود ندارد.</div>}
                      {notifs.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markRead(n.id)}
                          className={`w-full text-right p-3.5 hover:bg-slate-50 transition-colors cursor-pointer ${n.is_read ? 'opacity-70' : 'bg-emerald-50/40'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-900">{n.title}</span>
                            {!n.is_read && <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />}
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1 leading-relaxed whitespace-pre-wrap">{n.body}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            <Link
              to="/dashboard/kyc"
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${kycInfo.tone}`}
            >
              {user.kyc_status === 'approved' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : user.kyc_status === 'pending' ? (
                <Clock className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              احراز هویت: {kycInfo.label}
            </Link>

            <Link
              to="/dashboard/wallet"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-emerald-600 text-white px-3.5 py-2 text-xs sm:text-sm font-bold tabular-nums transition-colors"
            >
              <Wallet className="h-4 w-4 text-emerald-400" />
              <span>{formatToman(user.wallet_balance)}</span>
              <span className="text-[11px] opacity-80">تومان</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Slide-over Hamburger Menu Drawer (RTL — slides from right) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs" onClick={() => setDrawerOpen(false)} />
          <aside
            data-testid="hamburger-drawer"
            className="relative z-10 w-[290px] max-w-[85vw] bg-[#070B12] text-white h-full flex flex-col justify-between shadow-2xl border-l border-white/10"
          >
            <div>
              <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
                <BrandLogo dark brandName={brand} />
                <button onClick={() => setDrawerOpen(false)} className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="px-5 py-4 border-b border-white/10 bg-white/[0.02]">
                <div className="text-sm font-extrabold text-white truncate">{user.display_name}</div>
                <div className="text-xs text-slate-400 ltr text-right truncate mt-0.5">{user.email}</div>
                <div className="mt-3 flex items-center justify-between text-xs rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                  <span className="text-slate-400">موجودی کیف پول</span>
                  <span className="font-bold text-emerald-400 tabular-nums">{formatToman(user.wallet_balance)} ت</span>
                </div>
              </div>

              <nav className="p-3 space-y-1">
                {MENU_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = item.exact ? path === item.to : path === item.to || path.startsWith(item.to + '/');
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={`flex items-center justify-between rounded-xl px-3.5 py-3 text-sm font-semibold transition-all ${
                        active
                          ? 'bg-emerald-500 text-slate-950 font-extrabold shadow-sm'
                          : item.highlight
                          ? 'text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4 shrink-0" />
                        {item.label}
                      </span>
                      {item.badgeKyc && user.kyc_status !== 'approved' && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${active ? 'bg-slate-950 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                          {user.kyc_status === 'pending' ? 'در انتظار' : 'الزامی'}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="p-3 border-t border-white/10 space-y-1">
              <Link
                to="/"
                className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-400 hover:bg-white/5 hover:text-white"
              >
                <ExternalLink className="h-4 w-4" /> مشاهده صفحه اصلی سایت
              </Link>
              <button
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
                className="w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 cursor-pointer"
              >
                <LogOut className="h-4 w-4" /> خروج از حساب کاربری
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-7 sm:py-9">
        {user.kyc_status !== 'approved' && path !== '/dashboard/kyc' && (
          <div className={`mb-6 rounded-2xl border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            user.kyc_status === 'pending'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}>
            <div className="flex items-start gap-3">
              {user.kyc_status === 'pending' ? <Clock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" /> : <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />}
              <div className="text-sm">
                <strong className="font-extrabold">
                  {user.kyc_status === 'pending'
                    ? 'احراز هویت شما در انتظار تأیید مدیریت است.'
                    : user.kyc_status === 'rejected'
                    ? 'احراز هویت شما رد شده است — لطفاً اصلاح و مجدداً ارسال کنید.'
                    : 'برای خرید VPS، تکمیل احراز هویت الزامی است.'}
                </strong>
                <p className="text-xs opacity-85 mt-0.5">تا زمان تأیید احراز هویت، امکان ثبت سفارش سرور مجازی فعال نخواهد بود.</p>
              </div>
            </div>
            <Link
              to="/dashboard/kyc"
              className="shrink-0 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 text-xs font-bold text-center"
            >
              {user.kyc_status === 'pending' ? 'مشاهده وضعیت' : 'انجام احراز هویت'}
            </Link>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
