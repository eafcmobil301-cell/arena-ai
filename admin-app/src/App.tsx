import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard, Receipt, ShieldCheck, Server, Layers, Users, LifeBuoy,
  ScrollText, Globe, Settings, History, LogOut, ExternalLink, Menu, X,
  Tag, Bell, UserCog, DatabaseBackup, Activity,
} from 'lucide-react';
import { adminFetch, setAdminCsrf } from './lib/api';
import { AdminLoginPage, type AdminUser } from './pages/AdminLoginPage';
import { AdminDashboard, type OverviewData } from './pages/AdminDashboard';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { DepositsPage } from './pages/DepositsPage';
import { KycAdminPage } from './pages/KycAdminPage';
import { OrdersAdminPage } from './pages/OrdersAdminPage';
import { PlansAdminPage } from './pages/PlansAdminPage';
import { UsersAdminPage } from './pages/UsersAdminPage';
import { TicketsAdminPage } from './pages/TicketsAdminPage';
import { ContentSeoPage } from './pages/ContentSeoPage';
import { SettingsPage } from './pages/SettingsPage';
import { CouponsPage } from './pages/CouponsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { AdminsPage } from './pages/AdminsPage';
import { BackupRestorePage } from './pages/BackupRestorePage';
import { AuditLogsPage, TransactionsPage } from './pages/LedgerAndLogsPage';
import { toFa } from './lib/format';

export function App() {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [badges, setBadges] = useState({ deposits: 0, kyc: 0, orders: 0, tickets: 0 });
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);

  const notify = useCallback((text: string, ok = true) => {
    setToast({ text, ok });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const refreshBadges = useCallback(() => {
    adminFetch<OverviewData>('/api/admin/overview')
      .then((r) => setBadges({
        deposits: r.kpis.pendingDeposits,
        kyc: r.kpis.pendingKyc,
        orders: r.kpis.pendingOrders,
        tickets: r.kpis.openTickets,
      }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    adminFetch<{ admin: AdminUser | null; csrfToken: string | null; needsSetup?: boolean }>('/api/admin/auth/me')
      .then((r) => {
        setAdmin(r.admin);
        setNeedsSetup(Boolean(r.needsSetup));
        setAdminCsrf(r.csrfToken);
        if (r.admin) refreshBadges();
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [refreshBadges]);

  if (loading) return <div className="min-h-screen bg-[#070B12] flex items-center justify-center text-slate-400 text-sm">در حال بررسی نشست مدیریت...</div>;
  if (!admin) return <AdminLoginPage needsSetup={needsSetup} onLogin={(a) => { setAdmin(a); setNeedsSetup(false); refreshBadges(); }} />;

  const can = (perm: string) => admin.role === 'superadmin' || !admin.permissions || admin.permissions.includes(perm);

  const NAV_GROUPS = [
    {
      title: 'عملیات روزانه',
      items: [
        { id: 'dashboard', perm: 'overview', label: 'داشبورد', icon: LayoutDashboard },
        { id: 'deposits', perm: 'deposits', label: 'پرداخت‌ها و رسیدها', icon: Receipt, badge: badges.deposits },
        { id: 'kyc', perm: 'kyc', label: 'احراز هویت (KYC)', icon: ShieldCheck, badge: badges.kyc },
        { id: 'orders', perm: 'orders', label: 'سفارش‌ها و سرورها', icon: Server, badge: badges.orders },
        { id: 'tickets', perm: 'tickets', label: 'تیکت پشتیبانی', icon: LifeBuoy, badge: badges.tickets },
      ],
    },
    {
      title: 'محصول، فروش و کاربران',
      items: [
        { id: 'analytics', perm: 'visits', label: 'بازدیدکنندگان سایت', icon: Activity },
        { id: 'users', perm: 'users', label: 'کاربران (CRM)', icon: Users },
        { id: 'plans', perm: 'plans', label: 'تعرفه‌ها و OS', icon: Layers },
        { id: 'coupons', perm: 'coupons', label: 'کدهای تخفیف', icon: Tag },
        { id: 'notifications', perm: 'notifications', label: 'اعلان‌ها و پیام همگانی', icon: Bell },
        { id: 'transactions', perm: 'transactions', label: 'دفتر کل تراکنش‌ها', icon: ScrollText },
      ],
    },
    {
      title: 'محتوا، دسترسی و سیستم',
      items: [
        { id: 'seo', perm: 'seo', label: 'سئو، وبلاگ و FAQ', icon: Globe },
        { id: 'admins', perm: 'admins', label: 'مدیران و دسترسی‌ها', icon: UserCog },
        { id: 'backup', perm: 'backup', label: 'دانلود و دادن بکاپ', icon: DatabaseBackup },
        { id: 'settings', perm: 'settings', label: 'تنظیمات و سیستم', icon: Settings },
        { id: 'logs', perm: 'logs', label: 'لاگ عملیات', icon: History },
      ],
    },
  ];

  const Sidebar = (
    <div className="w-[268px] bg-[#0B1120] text-slate-200 h-full flex flex-col justify-between border-l border-white/10">
      <div className="min-h-0 flex flex-col flex-1">
        <div className="px-5 py-4 border-b border-white/10 flex items-center gap-2.5 shrink-0">
          <img src="/admin/logo-abrin.svg" alt="" className="h-9 w-9" />
          <div className="min-w-0">
            <div className="text-sm font-black text-white truncate">مدیریت ابرین</div>
            <div className="text-[10px] text-emerald-400 ltr text-right font-mono truncate">{admin.full_name} • {admin.role}</div>
          </div>
        </div>
        <nav className="p-3 space-y-4 overflow-y-auto flex-1">
          {NAV_GROUPS.map((group) => {
            const visible = group.items.filter((it) => can(it.perm));
            if (!visible.length) return null;
            return (
              <div key={group.title} className="space-y-1">
                <div className="px-3 text-[10px] font-bold text-slate-500 tracking-wide">{group.title}</div>
                {visible.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => { setTab(item.id); setMobileOpen(false); }}
                      className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                        active ? 'bg-emerald-500 text-slate-950 shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        {item.label}
                      </span>
                      {item.badge ? (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black tabular-nums ${active ? 'bg-slate-950 text-emerald-300' : 'bg-amber-500 text-slate-950'}`}>
                          {toFa(item.badge)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </div>
      <div className="p-3 border-t border-white/10 space-y-1 text-xs shrink-0">
        <a href="/" target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-slate-400 hover:text-white hover:bg-white/5">
          <ExternalLink className="h-4 w-4" /> مشاهده سایت اصلی
        </a>
        <button
          onClick={async () => {
            await adminFetch('/api/admin/auth/logout', { method: 'POST' }).catch(() => {});
            setAdmin(null); setAdminCsrf(null);
          }}
          className="w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
        >
          <LogOut className="h-4 w-4" /> خروج ({admin.username})
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-100">
      <aside className="hidden lg:block sticky top-0 h-screen shrink-0">{Sidebar}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 h-full">{Sidebar}</div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden sticky top-0 z-30 h-14 bg-[#0B1120] text-white px-4 flex items-center justify-between">
          <button onClick={() => setMobileOpen(true)} className="p-1.5 cursor-pointer">{mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          <span className="text-sm font-black">پنل مدیریت ابرین</span>
          <span className="w-6" />
        </header>
        <main className="flex-1 p-5 sm:p-8 max-w-7xl w-full mx-auto">
          {tab === 'dashboard' && <AdminDashboard onNav={setTab} />}
          {tab === 'analytics' && <AnalyticsPage />}
          {tab === 'deposits' && <DepositsPage notify={notify} onChanged={refreshBadges} />}
          {tab === 'kyc' && <KycAdminPage notify={notify} onChanged={refreshBadges} />}
          {tab === 'orders' && <OrdersAdminPage notify={notify} onChanged={refreshBadges} />}
          {tab === 'plans' && <PlansAdminPage notify={notify} />}
          {tab === 'coupons' && <CouponsPage notify={notify} />}
          {tab === 'notifications' && <NotificationsPage notify={notify} />}
          {tab === 'users' && <UsersAdminPage notify={notify} />}
          {tab === 'tickets' && <TicketsAdminPage notify={notify} onChanged={refreshBadges} />}
          {tab === 'transactions' && <TransactionsPage />}
          {tab === 'seo' && <ContentSeoPage notify={notify} />}
          {tab === 'admins' && <AdminsPage notify={notify} currentAdminId={admin.id} />}
          {tab === 'backup' && <BackupRestorePage notify={notify} onChanged={refreshBadges} />}
          {tab === 'settings' && <SettingsPage notify={notify} onOpenBackup={() => setTab('backup')} />}
          {tab === 'logs' && <AuditLogsPage />}
        </main>
      </div>

      {toast && (
        <div className={`fixed bottom-5 left-5 z-50 rounded-xl px-4 py-3 text-xs font-bold shadow-xl border ${toast.ok ? 'bg-emerald-950 text-emerald-50 border-emerald-500/40' : 'bg-rose-950 text-rose-50 border-rose-500/40'}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
