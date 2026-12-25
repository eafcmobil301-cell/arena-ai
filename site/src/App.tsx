import { RouterProvider, useRouter, Link } from './lib/router';
import { useEffect } from 'react';
import { AppProvider, useApp } from './lib/auth';
import { ToastProvider } from './components/ui/Toast';
import { trackVisit } from './lib/analytics';
import { HomePage } from './pages/HomePage';
import { SeoLandingPage } from './pages/SeoLandingPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardOverview } from './pages/DashboardOverview';
import { BuyVpsPage } from './pages/BuyVpsPage';
import { ServicesPage } from './pages/ServicesPage';
import { WalletPage } from './pages/WalletPage';
import { KycPage } from './pages/KycPage';
import { TicketsPage } from './pages/TicketsPage';
import { ProfilePage } from './pages/ProfilePage';

function Routes() {
  const { path } = useRouter();
  const { settings } = useApp();

  useEffect(() => {
    trackVisit(path);
  }, [path]);

  if (settings?.maintenance_mode === '1') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#070B12] text-white p-6 text-center">
        <div className="h-16 w-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-3xl mb-5">🛠️</div>
        <h1 className="text-2xl sm:text-3xl font-black">{settings.brand_name || 'ابرین'} در حال بروزرسانی است</h1>
        <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-md leading-relaxed">
          {settings.maintenance_message || 'سایت در حال بروزرسانی کوتاه است. لطفاً چند دقیقه دیگر دوباره سر بزنید.'}
        </p>
        {settings.support_telegram && (
          <a href={settings.support_telegram} target="_blank" rel="noreferrer" className="mt-6 rounded-xl bg-emerald-500 text-slate-950 px-5 py-2.5 text-xs font-extrabold">
            ارتباط با پشتیبانی
          </a>
        )}
      </div>
    );
  }

  if (path === '/') return <HomePage />;
  if (path === '/pricing') return <SeoLandingPage mode="pricing" />;
  if (path === '/vps-usa') return <SeoLandingPage mode="vps-usa" />;
  if (path === '/vps-windows') return <SeoLandingPage mode="vps-windows" />;
  if (path === '/vps-linux') return <SeoLandingPage mode="vps-linux" />;
  if (path === '/faq') return <SeoLandingPage mode="faq" />;
  if (path === '/blog') return <SeoLandingPage mode="blog" />;
  if (path.startsWith('/blog/')) return <SeoLandingPage mode="post" slug={decodeURIComponent(path.slice(6))} />;

  if (path === '/login') return <AuthPage mode="login" />;
  if (path === '/register' || path === '/onboarding') return <AuthPage mode="register" />;

  if (path === '/dashboard') return <DashboardOverview />;
  if (path === '/dashboard/buy') return <BuyVpsPage />;
  if (path === '/dashboard/services') return <ServicesPage />;
  if (path === '/dashboard/wallet') return <WalletPage />;
  if (path === '/dashboard/kyc') return <KycPage />;
  if (path === '/dashboard/tickets') return <TicketsPage />;
  if (path === '/dashboard/profile') return <ProfilePage />;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F9FC] p-6 text-center">
      <div className="text-6xl font-black text-emerald-600">۴۰۴</div>
      <h1 className="text-2xl font-black text-slate-950 mt-3">صفحه مورد نظر یافت نشد</h1>
      <Link to="/" className="mt-6 rounded-xl bg-slate-900 text-white px-6 py-3 text-sm font-bold">بازگشت به صفحه اصلی</Link>
    </div>
  );
}

export function App() {
  return (
    <RouterProvider>
      <ToastProvider>
        <AppProvider>
          <Routes />
        </AppProvider>
      </ToastProvider>
    </RouterProvider>
  );
}
