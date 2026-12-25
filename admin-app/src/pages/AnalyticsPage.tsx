import { useCallback, useEffect, useState } from 'react';
import {
  Activity, Eye, Users2, MousePointerClick, Globe2, Link2, Monitor, Timer,
  Wallet, Server, UserCheck, RefreshCw, TrendingUp, Radar, Smartphone, Tablet,
} from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { adminFetch } from '../lib/api';
import { toFa } from '../lib/format';

type NameCount = { name: string; count: number };

interface AnalyticsData {
  summary: {
    viewsToday: number;
    uniquesToday: number;
    viewsYday: number;
    uniquesYday: number;
    onlineNow: number;
    views7: number;
    views30: number;
    totalViews: number;
    totalUniques: number;
    avgDwellSec: number;
  };
  daily: Array<{ date: string; views: number; uniques: number }>;
  sources: NameCount[];
  referrers: NameCount[];
  utm: NameCount[];
  pages: NameCount[];
  devices: NameCount[];
  browsers: NameCount[];
  oses: NameCount[];
  languages: NameCount[];
  funnel: { visitors: number; registered: number; deposited: number; purchased: number };
  latest: Array<{
    id: number;
    path: string;
    source: string;
    referrer: string;
    utm_campaign: string;
    utm_source: string;
    device: string;
    browser: string;
    os: string;
    language: string;
    country: string;
    is_new_visitor: boolean;
    user_id: number | null;
    dwell_sec: number;
    created_at: string;
  }>;
}

const DEVICE_ICON: Record<string, typeof Monitor> = {
  desktop: Monitor,
  mobile: Smartphone,
  tablet: Tablet,
};

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white border border-slate-200 p-5 ${className}`}>{children}</div>;
}

function ShareList({ title, icon: Icon, rows, emptyText, ltr = false }: { title: string; icon: typeof Eye; rows: NameCount[]; emptyText: string; ltr?: boolean }) {
  const max = rows.length ? Math.max(...rows.map((r) => r.count)) : 1;
  return (
    <Card className="h-full">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-extrabold text-slate-900 inline-flex items-center gap-2">
          <Icon className="h-4 w-4 text-emerald-600" />
          {title}
        </h3>
        <span className="text-[10px] text-slate-400">{toFa(rows.length)} مورد</span>
      </div>
      {rows.length === 0 ? (
        <div className="text-xs text-slate-400 py-6 text-center">{emptyText}</div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => (
            <div key={r.name}>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className={`font-bold text-slate-700 truncate max-w-[70%] ${ltr ? 'ltr text-right' : ''}`} dir={ltr ? 'ltr' : 'rtl'}>
                  {r.name}
                </span>
                <span className="font-black tabular-nums text-slate-900">{toFa(r.count)}</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-emerald-400 to-emerald-600"
                  style={{ width: `${Math.max(6, Math.round((r.count / max) * 100))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    adminFetch<AnalyticsData>('/api/admin/analytics')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  if (!data) {
    return <div className="p-10 text-center text-slate-500 text-sm">{loading ? 'در حال بارگذاری آمار بازدید...' : 'داده‌ای موجود نیست.'}</div>;
  }
  const s = data.summary;
  const f = data.funnel;
  const funnelRows = [
    { label: 'بازدیدکننده یکتا (همه)', val: f.visitors, icon: Eye, color: 'bg-sky-500' },
    { label: 'کاربر ثبت‌نام‌شده', val: f.registered, icon: UserCheck, color: 'bg-indigo-500' },
    { label: 'شارژ کیف پول', val: f.deposited, icon: Wallet, color: 'bg-amber-500' },
    { label: 'خرید VPS', val: f.purchased, icon: Server, color: 'bg-emerald-500' },
  ];
  const funnelMax = Math.max(1, f.visitors);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">بازدیدکنندگان سایت</h1>
          <p className="text-xs text-slate-500 mt-1">
            چه کسانی سایت را دیدند؟ از کجا آمدند؟ تا کجا جلو رفتند؟ — تحلیل اختصاصی ابرین بدون ابزار خارجی (آمار زنده هر ۳۰ ثانیه)
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-2 rounded-xl bg-white border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/60 text-slate-800 px-4 py-2.5 text-xs font-bold transition-colors cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          بروزرسانی
        </button>
      </div>

      {/* Live + KPI row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'آنلاین در همین لحظه', val: toFa(s.onlineNow), sub: 'بازدیدکننده فعال (۲ دقیقه اخیر)', icon: Radar, accent: s.onlineNow > 0 ? 'text-emerald-600 bg-emerald-50' : 'text-slate-600 bg-slate-100' },
          { label: 'بازدید امروز', val: toFa(s.viewsToday), sub: `دیروز: ${toFa(s.viewsYday)}`, icon: Eye, accent: 'text-sky-600 bg-sky-50' },
          { label: 'یکتای امروز', val: toFa(s.uniquesToday), sub: `دیروز: ${toFa(s.uniquesYday)}`, icon: Users2, accent: 'text-indigo-600 bg-indigo-50' },
          { label: 'میانگین زمان حضور', val: s.avgDwellSec >= 60 ? `${toFa(Math.floor(s.avgDwellSec / 60))}:${toFa(s.avgDwellSec % 60)}` : toFa(s.avgDwellSec) + ' ث', sub: 'زمان مطالعه هر صفحه', icon: Timer, accent: 'text-violet-600 bg-violet-50' },
          { label: 'بازدید ۷ روز اخیر', val: toFa(s.views7), sub: `۳۰ روز: ${toFa(s.views30)}`, icon: TrendingUp, accent: 'text-amber-600 bg-amber-50' },
          { label: 'بازدید کل / یکتای کل', val: `${toFa(s.totalViews)} / ${toFa(s.totalUniques)}`, sub: 'از ابتدای فعال‌سازی', icon: Globe2, accent: 'text-slate-600 bg-slate-100' },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[11px] font-semibold text-slate-500 leading-tight">{k.label}</span>
                <span className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${k.accent}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="text-lg font-black text-slate-950 tabular-nums">{k.val}</div>
              <div className="text-[10px] text-slate-500 mt-1">{k.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Trend chart + Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-extrabold text-slate-900">روند بازدید ۱۴ روز اخیر</h2>
            <div className="flex items-center gap-4 text-[11px]">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" /> بازدید صفحه</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-cyan-500" /> بازدیدکننده یکتا</span>
            </div>
          </div>
          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.daily}>
                <defs>
                  <linearGradient id="gViews" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#10B981" stopOpacity={0.03} />
                  </linearGradient>
                  <linearGradient id="gUniq" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#06B6D4" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#06B6D4" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(v) => toFa(Number(v))} />
                <Area type="monotone" dataKey="views" name="بازدید" stroke="#10B981" strokeWidth={2} fill="url(#gViews)" />
                <Area type="monotone" dataKey="uniques" name="یکتا" stroke="#06B6D4" strokeWidth={2} fill="url(#gUniq)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-5">
          <h2 className="text-sm font-extrabold text-slate-900 mb-4 inline-flex items-center gap-2">
            <MousePointerClick className="h-4 w-4 text-emerald-600" />
            قیف تبدیل (تا کجا جلو رفتند؟)
          </h2>
          <div className="space-y-4">
            {funnelRows.map((row, i) => {
              const Icon = row.icon;
              const prev = i > 0 ? funnelRows[i - 1].val : null;
              const pct = Math.round((row.val / funnelMax) * 100);
              const stepConv = prev !== null && prev > 0 ? Math.round((row.val / prev) * 100) : null;
              return (
                <div key={row.label}>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-bold text-slate-700 inline-flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5 text-slate-400" />
                      {row.label}
                    </span>
                    <span className="font-black tabular-nums text-slate-900">
                      {toFa(row.val)}
                      {stepConv !== null && <span className="text-[10px] font-bold text-slate-400 mr-1.5">({toFa(stepConv)}٪ از مرحله قبل)</span>}
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                    <div className={`h-full rounded-full ${row.color}`} style={{ width: `${Math.max(3, pct)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-slate-400 mt-4 leading-relaxed">
            قیف واقعی بر اساس دیتای سیستم ساخته می‌شود: از کل بازدیدکننده‌ها چند نفر ثبت‌نام کردند، چند نفر کیف پول شارژ کردند و چند نفر واقعاً VPS خریدند.
          </p>
        </Card>
      </div>

      {/* Sources / Referrers / UTM / Pages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ShareList title="از کجا آمدند؟ (منبع ورود)" icon={Globe2} rows={data.sources} emptyText="هنوز بازدیدی ثبت نشده است." />
        <ShareList title="سایت‌های ارجاع‌دهنده (Referral)" icon={Link2} rows={data.referrers} emptyText="هنوز بازدید ارجاعی ثبت نشده." ltr />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ShareList title="کمپین‌های UTM (utm_source)" icon={TrendingUp} rows={data.utm} emptyText="لینک UTM‌دار منتشر نشده (مثال: /?utm_source=instagram)" ltr />
        <ShareList title="صفحات پربازدید" icon={Eye} rows={data.pages} emptyText="هنوز بازدیدی ثبت نشده است." ltr />
      </div>

      {/* Device / browser / lang chips */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        {[
          { title: 'دستگاه', rows: data.devices },
          { title: 'مرورگر', rows: data.browsers },
          { title: 'سیستم‌عامل', rows: data.oses },
        ].map((blk) => (
          <Card key={blk.title}>
            <h3 className="text-sm font-extrabold text-slate-900 mb-3">{blk.title}</h3>
            <div className="flex flex-wrap gap-2">
              {blk.rows.length === 0 && <span className="text-xs text-slate-400">داده‌ای نیست.</span>}
              {blk.rows.map((r) => (
                <span key={r.name} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700">
                  {r.name}
                  <span className="rounded-md bg-emerald-100 text-emerald-700 px-1.5 py-0.5 text-[10px] font-black tabular-nums">{toFa(r.count)}</span>
                </span>
              ))}
            </div>
          </Card>
        ))}
      </div>

      {/* Live visitor feed */}
      <Card>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-extrabold text-slate-900 inline-flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-600" />
            آخرین بازدیدهای ثبت‌شده (۸۰ مورد اخیر)
          </h2>
          <span className="text-[10px] text-slate-400">زمان‌ها به وقت UTC</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-200">
                <th className="text-right font-bold py-2 px-2">زمان</th>
                <th className="text-right font-bold py-2 px-2">صفحه</th>
                <th className="text-right font-bold py-2 px-2">منبع ورود</th>
                <th className="text-right font-bold py-2 px-2">دستگاه / مرورگر</th>
                <th className="text-right font-bold py-2 px-2">زبان</th>
                <th className="text-right font-bold py-2 px-2">حضور</th>
                <th className="text-right font-bold py-2 px-2">وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {data.latest.length === 0 && (
                <tr><td colSpan={7} className="py-8 text-center text-slate-400">هنوز بازدیدی ثبت نشده — با باز کردن سایت، اولین بازدید اینجا ظاهر می‌شود.</td></tr>
              )}
              {data.latest.map((v) => (
                <tr key={v.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                  <td className="py-2 px-2 text-slate-500 tabular-nums whitespace-nowrap ltr text-right">{v.created_at.slice(5, 16)}</td>
                  <td className="py-2 px-2 font-bold text-slate-800 ltr text-right max-w-[220px] truncate" dir="ltr">{v.path}</td>
                  <td className="py-2 px-2 text-slate-600 max-w-[200px]">
                    <div className="truncate">{v.source}</div>
                    {v.utm_campaign && <div className="text-[10px] text-emerald-700 font-bold ltr text-right truncate" dir="ltr">utm: {v.utm_campaign}</div>}
                  </td>
                  <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      {(() => {
                        const Ic = DEVICE_ICON[v.device] || Monitor;
                        return <Ic className="h-3.5 w-3.5 text-slate-400" />;
                      })()}
                      {v.device === 'mobile' ? 'موبایل' : v.device === 'tablet' ? 'تبلت' : 'کامپیوتر'} · {v.browser}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-slate-500 ltr text-right" dir="ltr">{v.language || '—'}</td>
                  <td className="py-2 px-2 tabular-nums text-slate-600">{v.dwell_sec > 0 ? `${toFa(v.dwell_sec)} ث` : '—'}</td>
                  <td className="py-2 px-2">
                    <div className="flex flex-wrap gap-1">
                      {v.is_new_visitor && <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-700 text-[10px] font-black">بازدیدکننده جدید</span>}
                      {v.user_id && <span className="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700 text-[10px] font-black">کاربر #{toFa(v.user_id)}</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[10px] text-slate-400 mt-4 leading-relaxed">
          حریم خصوصی: آی‌پی ذخیره نمی‌شود؛ بازدیدکننده‌ها با شناسه تصادفی رمزنگاری‌شده (بدون اطلاعات شخصی) شمرده می‌شوند و ربات‌ها و خزنده‌ها به‌صورت خودکار فیلتر می‌شوند.
        </p>
      </Card>
    </div>
  );
}
