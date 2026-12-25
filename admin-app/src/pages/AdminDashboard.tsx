import { useEffect, useState } from 'react';
import { Users, ShieldAlert, Receipt, Server, LifeBuoy, Wallet, TrendingUp, ArrowLeft, Eye, Activity } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { adminFetch } from '../lib/api';
import { fmtDate, fmtToman, STATUS_BADGE, toFa } from '../lib/format';

export interface OverviewData {
  kpis: {
    totalUsers: number;
    approvedKyc: number;
    pendingKyc: number;
    pendingDeposits: number;
    pendingDepositsSum: number;
    approvedDepositsSum: number;
    totalRevenue: number;
    pendingOrders: number;
    activeOrders: number;
    openTickets: number;
    totalWalletFloat: number;
    visitsToday?: number;
    onlineNow?: number;
  };
  chart: Array<{ date: string; deposits: number; orders: number }>;
  recentDeposits: Array<{ id: number; display_name: string; email: string; amount_toman: number; status: string; created_at: string }>;
  recentKyc: Array<{ id: number; first_name: string; last_name: string; national_code: string; status: string; created_at: string }>;
  recentLogs: Array<{ id: number; admin_username: string; action: string; target_type: string; details: string; created_at: string }>;
}

export function AdminDashboard({ onNav }: { onNav: (tab: string) => void }) {
  const [data, setData] = useState<OverviewData | null>(null);

  useEffect(() => {
    adminFetch<OverviewData>('/api/admin/overview').then(setData).catch(() => {});
  }, []);

  if (!data) return <div className="p-8 text-center text-slate-500 text-sm">در حال بارگذاری آمار...</div>;
  const k = data.kpis;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">داشبورد مدیریت</h1>
          <p className="text-xs text-slate-500 mt-1">نمای لحظه‌ای فروش، رسیدهای پرداخت، احراز هویت‌ها و وضعیت سرورها</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {[
            ['orders', '+ سفارش دستی'],
            ['coupons', '+ کد تخفیف'],
            ['notifications', 'ارسال اعلان'],
            ['users', 'کاربران'],
            ['backup', 'دانلود و دادن بکاپ'],
            ['admins', 'مدیران و دسترسی‌ها'],
          ].map(([id, label]) => (
            <button key={id} onClick={() => onNav(id)} className="rounded-xl bg-white border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/60 text-slate-800 px-3 py-2 transition-colors cursor-pointer">
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'رسیدهای در انتظار تأیید', val: toFa(k.pendingDeposits), sub: `${fmtToman(k.pendingDepositsSum)} تومان`, icon: Receipt, accent: k.pendingDeposits > 0 ? 'text-amber-600 bg-amber-50' : 'text-emerald-600 bg-emerald-50', nav: 'deposits' },
          { label: 'احراز هویت در انتظار', val: toFa(k.pendingKyc), sub: `${toFa(k.approvedKyc)} کاربر تأییدشده`, icon: ShieldAlert, accent: k.pendingKyc > 0 ? 'text-rose-600 bg-rose-50' : 'text-emerald-600 bg-emerald-50', nav: 'kyc' },
          { label: 'سفارش‌های VPS', val: `${toFa(k.activeOrders)} فعال`, sub: `${toFa(k.pendingOrders)} در صف تحویل`, icon: Server, accent: 'text-sky-600 bg-sky-50', nav: 'orders' },
          { label: 'کل فروش ثبت‌شده', val: `${fmtToman(k.totalRevenue)}`, sub: 'تومان (غیر از لغوشده)', icon: TrendingUp, accent: 'text-emerald-600 bg-emerald-50', nav: 'transactions' },
          { label: 'کل کاربران', val: toFa(k.totalUsers), sub: 'عضویت در سیستم', icon: Users, accent: 'text-indigo-600 bg-indigo-50', nav: 'users' },
          { label: 'مجموع واریزی تأییدشده', val: fmtToman(k.approvedDepositsSum), sub: 'تومان شارژ کیف پول', icon: Wallet, accent: 'text-emerald-600 bg-emerald-50', nav: 'deposits' },
          { label: 'موجودی کل کیف پول‌ها', val: fmtToman(k.totalWalletFloat), sub: 'تومان (بدهی/اعتبار کاربران)', icon: Wallet, accent: 'text-slate-600 bg-slate-100', nav: 'users' },
          { label: 'تیکت‌های نیازمند پاسخ', val: toFa(k.openTickets), sub: 'باز / پاسخ مشتری', icon: LifeBuoy, accent: k.openTickets > 0 ? 'text-amber-600 bg-amber-50' : 'text-slate-600 bg-slate-100', nav: 'tickets' },
          { label: 'بازدید سایت امروز', val: toFa(k.visitsToday ?? 0), sub: `${toFa(k.onlineNow ?? 0)} نفر آنلاین در همین لحظه`, icon: Eye, accent: 'text-sky-600 bg-sky-50', nav: 'analytics' },
          { label: 'بازدیدکنندگان و قیف تبدیل', val: 'تحلیل ورودی‌ها', sub: 'از کجا آمدند و تا کجا رفتند؟', icon: Activity, accent: 'text-emerald-600 bg-emerald-50', nav: 'analytics' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              onClick={() => onNav(card.nav)}
              className="text-right rounded-2xl bg-white border border-slate-200 hover:border-emerald-400 p-5 transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-500">{card.label}</span>
                <span className={`h-9 w-9 rounded-xl flex items-center justify-center ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="text-xl font-black text-slate-950 tabular-nums">{card.val}</div>
              <div className="text-[11px] text-slate-500 mt-1">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Chart + Queues */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-extrabold text-slate-900">نمودار ۷ روز اخیر (میلیون تومان)</h2>
            <div className="flex items-center gap-4 text-[11px]">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" /> واریزی تأییدشده</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-slate-800" /> سفارش VPS</span>
            </div>
          </div>
          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.chart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="deposits" name="واریزی (M)" fill="#10B981" radius={[6, 6, 0, 0]} />
                <Bar dataKey="orders" name="سفارش (M)" fill="#0F172A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-extrabold text-slate-900">آخرین عملیات مدیریت (Audit Log)</h2>
            <button onClick={() => onNav('logs')} className="text-xs font-bold text-emerald-700 cursor-pointer">همه ←</button>
          </div>
          <div className="space-y-2.5 max-h-64 overflow-y-auto">
            {data.recentLogs.map((l) => (
              <div key={l.id} className="text-xs border-b border-slate-100 pb-2 last:border-0">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-slate-800 ltr">{l.action}</span>
                  <span className="text-[10px] text-slate-400">{fmtDate(l.created_at)}</span>
                </div>
                <div className="text-slate-600 mt-0.5 truncate">{l.details || '—'}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Quick Action Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-extrabold text-slate-900">آخرین رسیدهای شارژ</h2>
            <button onClick={() => onNav('deposits')} className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 cursor-pointer">مدیریت <ArrowLeft className="h-3 w-3" /></button>
          </div>
          <div className="space-y-2.5">
            {data.recentDeposits.map((d) => {
              const st = STATUS_BADGE[d.status] || STATUS_BADGE.pending;
              return (
                <div key={d.id} className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-100 px-3.5 py-2.5 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{d.display_name || d.email}</div>
                    <div className="text-slate-500 text-[11px]">{fmtDate(d.created_at)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-black tabular-nums">{fmtToman(d.amount_toman)} ت</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-extrabold text-slate-900">آخرین درخواست‌های احراز هویت</h2>
            <button onClick={() => onNav('kyc')} className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 cursor-pointer">بررسی <ArrowLeft className="h-3 w-3" /></button>
          </div>
          <div className="space-y-2.5">
            {data.recentKyc.map((item) => {
              const st = STATUS_BADGE[item.status] || STATUS_BADGE.pending;
              return (
                <div key={item.id} className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-100 px-3.5 py-2.5 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{item.first_name} {item.last_name}</div>
                    <div className="text-slate-500 text-[11px] ltr text-right">{item.national_code}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
