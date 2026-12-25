import { useEffect, useState } from 'react';
import { Wallet, Server, ShieldCheck, LifeBuoy, ShoppingCart, ArrowLeft, CheckCircle2, Clock } from 'lucide-react';
import { DashboardShell } from '../components/layout/DashboardShell';
import { Link } from '../lib/router';
import { useApp } from '../lib/auth';
import { apiFetch } from '../lib/api';
import { formatJalali, formatToman, KYC_LABELS, ORDER_STATUS_LABELS, toFa } from '../lib/format';

interface SummaryData {
  stats: { activeOrders: number; pendingOrders: number; openTickets: number; pendingDeposits: number };
  recentOrders: Array<{ id: number; order_code: string; plan_name_snapshot: string; os_name_snapshot: string; status: string; amount_toman: number; ip_address: string; created_at: string }>;
  recentTx: Array<{ id: number; type: string; amount_toman: number; description: string; created_at: string }>;
}

export function DashboardOverview() {
  const { user, refreshAuth } = useApp();
  const [data, setData] = useState<SummaryData | null>(null);

  useEffect(() => {
    refreshAuth();
    apiFetch<SummaryData>('/api/dashboard/summary').then(setData).catch(() => {});
  }, [refreshAuth]);

  const kyc = KYC_LABELS[user?.kyc_status || 'not_submitted'];

  return (
    <DashboardShell title="میز کار">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-7">
        <div>
          <h1 className="text-2xl font-black text-slate-950">سلام {user?.display_name}</h1>
          <p className="text-sm text-slate-600 mt-1">خلاصه وضعیت حساب، کیف پول و سرورهای مجازی شما</p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link to="/dashboard/wallet" className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800">
            <Wallet className="h-4 w-4 text-emerald-600" /> شارژ کیف پول
          </Link>
          <Link to="/dashboard/buy" className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2.5 text-sm font-extrabold">
            <ShoppingCart className="h-4 w-4" /> خرید VPS
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
            <span>موجودی کیف پول</span>
            <Wallet className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-950 tabular-nums">{formatToman(user?.wallet_balance || 0)}</div>
          <div className="text-xs text-slate-500 mt-1">
            تومان {data?.stats.pendingDeposits ? `• ${toFa(data.stats.pendingDeposits)} رسید در انتظار` : ''}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
            <span>وضعیت احراز هویت</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <span className={`inline-flex rounded-xl border px-3 py-1 text-sm font-extrabold ${kyc.tone}`}>{kyc.label}</span>
          <div className="text-xs text-slate-500 mt-2">
            <Link to="/dashboard/kyc" className="text-emerald-700 font-semibold hover:underline">مدیریت مدارک ←</Link>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
            <span>سرورهای فعال</span>
            <Server className="h-4 w-4 text-sky-600" />
          </div>
          <div className="text-2xl font-black text-slate-950 tabular-nums">{toFa(data?.stats.activeOrders || 0)}</div>
          <div className="text-xs text-slate-500 mt-1">{toFa(data?.stats.pendingOrders || 0)} سفارش در صف راه‌اندازی</div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
            <span>تیکت‌های باز</span>
            <LifeBuoy className="h-4 w-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-slate-950 tabular-nums">{toFa(data?.stats.openTickets || 0)}</div>
          <div className="text-xs text-slate-500 mt-1">
            <Link to="/dashboard/tickets" className="text-emerald-700 font-semibold hover:underline">مشاهده تیکت‌ها ←</Link>
          </div>
        </div>
      </div>

      {/* Onboarding Checklist */}
      <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 mb-8">
        <h2 className="text-base font-extrabold text-slate-950 mb-4">مراحل سریع شروع و خرید VPS</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            { done: user?.kyc_status === 'approved', pending: user?.kyc_status === 'pending', title: '۱. احراز هویت', desc: 'ارسال کارت ملی یا شناسنامه', to: '/dashboard/kyc' },
            { done: (user?.wallet_balance || 0) > 0 || (data?.recentOrders.length || 0) > 0, pending: (data?.stats.pendingDeposits || 0) > 0, title: '۲. شارژ کیف پول', desc: 'واریز کارت‌به‌کارت و آپلود رسید', to: '/dashboard/wallet' },
            { done: (data?.recentOrders.length || 0) > 0, pending: false, title: '۳. سفارش VPS آمریکا', desc: 'انتخاب پلن و سیستم‌عامل', to: '/dashboard/buy' },
          ].map((s) => (
            <Link key={s.title} to={s.to} className="flex items-center gap-3 rounded-xl border border-slate-200 hover:border-emerald-400 p-4 transition-colors">
              {s.done ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-500 shrink-0" />
              ) : s.pending ? (
                <Clock className="h-6 w-6 text-amber-500 shrink-0" />
              ) : (
                <span className="h-6 w-6 rounded-full border-2 border-slate-300 shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-slate-900">{s.title}</div>
                <div className="text-xs text-slate-500 truncate">{s.desc}</div>
              </div>
              <ArrowLeft className="h-4 w-4 text-slate-400 shrink-0" />
            </Link>
          ))}
        </div>
      </div>

      {/* Recent Orders & Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-extrabold text-slate-950">آخرین سفارش‌های VPS</h2>
            <Link to="/dashboard/services" className="text-xs font-bold text-emerald-700">همه سرویس‌ها ←</Link>
          </div>
          {!data?.recentOrders.length ? (
            <p className="text-sm text-slate-500 py-6 text-center">هنوز سفارشی ثبت نکرده‌اید.</p>
          ) : (
            <div className="space-y-3">
              {data.recentOrders.map((o) => {
                const st = ORDER_STATUS_LABELS[o.status] || ORDER_STATUS_LABELS.pending;
                return (
                  <div key={o.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">{o.plan_name_snapshot} <span className="text-xs text-slate-400 ltr">({o.order_code})</span></div>
                      <div className="text-xs text-slate-500 mt-0.5">{o.os_name_snapshot} {o.ip_address ? `• ${o.ip_address}` : ''}</div>
                    </div>
                    <span className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 ${st.tone}`}>{st.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-extrabold text-slate-950">آخرین تراکنش‌های کیف پول</h2>
            <Link to="/dashboard/wallet" className="text-xs font-bold text-emerald-700">جزئیات مالی ←</Link>
          </div>
          {!data?.recentTx.length ? (
            <p className="text-sm text-slate-500 py-6 text-center">هنوز تراکنشی ثبت نشده است.</p>
          ) : (
            <div className="space-y-3">
              {data.recentTx.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 truncate">{tx.description}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{formatJalali(tx.created_at)}</div>
                  </div>
                  <span className={`text-sm font-extrabold tabular-nums shrink-0 ltr ${tx.amount_toman >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {tx.amount_toman >= 0 ? '+' : ''}{formatToman(tx.amount_toman)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
