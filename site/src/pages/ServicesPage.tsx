import { useEffect, useState } from 'react';
import { Server, Copy, Check, Eye, EyeOff, ShoppingCart } from 'lucide-react';
import { DashboardShell } from '../components/layout/DashboardShell';
import { Link } from '../lib/router';
import { apiFetch } from '../lib/api';
import { formatJalali, formatRamShort, formatToman, ORDER_STATUS_LABELS, toFa } from '../lib/format';
import { useToast } from '../components/ui/Toast';

interface Order {
  id: number;
  order_code: string;
  plan_name_snapshot: string;
  ram_mb: number;
  vcpu: number;
  ssd_gb: number;
  transfer_tb: number;
  os_name_snapshot: string;
  os_family: string;
  billing_months: number;
  hostname: string;
  amount_toman: number;
  status: string;
  ip_address: string;
  ipv6_address: string;
  username: string;
  server_password: string;
  console_url: string;
  admin_notes: string;
  expires_at: string | null;
  created_at: string;
}

export function ServicesPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [shownPw, setShownPw] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState<string>('');
  const { push } = useToast();

  useEffect(() => {
    apiFetch<{ orders: Order[] }>('/api/orders')
      .then((r) => setOrders(r.orders))
      .finally(() => setLoading(false));
  }, []);

  const copy = (val: string, key: string) => {
    navigator.clipboard?.writeText(val);
    setCopied(key);
    push('info', 'در حافظه کپی شد.');
    setTimeout(() => setCopied(''), 1800);
  };

  return (
    <DashboardShell title="سرویس‌های من">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-black text-slate-950">سرورها و سفارش‌های من</h1>
          <p className="text-sm text-slate-600 mt-1">پس از راه‌اندازی هر سرور توسط تیم فنی، IP و اطلاعات اتصال اینجا نمایش داده می‌شود.</p>
        </div>
        <Link to="/dashboard/buy" className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2.5 text-sm font-extrabold">
          <ShoppingCart className="h-4 w-4" /> سفارش جدید
        </Link>
      </div>

      {loading ? (
        <div className="rounded-3xl bg-white border border-slate-200 p-10 text-center text-slate-500">در حال بارگذاری...</div>
      ) : !orders.length ? (
        <div className="rounded-3xl bg-white border border-slate-200 p-12 text-center">
          <Server className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <div className="text-base font-bold text-slate-800">هنوز سرور مجازی خریداری نکرده‌اید</div>
          <Link to="/dashboard/buy" className="mt-4 inline-flex rounded-xl bg-slate-900 text-white px-5 py-2.5 text-sm font-bold">
            مشاهده و خرید VPS
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => {
            const st = ORDER_STATUS_LABELS[o.status] || ORDER_STATUS_LABELS.pending;
            return (
              <div key={o.id} className="rounded-3xl bg-white border border-slate-200 p-6">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-lg font-black text-slate-950">{o.plan_name_snapshot}</h2>
                      <span className="text-xs font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md ltr">{o.order_code}</span>
                      <span className={`text-xs font-bold px-2.5 py-0.5 rounded-lg border ${st.tone}`}>{st.label}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                      <span className="ltr">{formatRamShort(o.ram_mb)} RAM • {o.vcpu} vCPU • {o.ssd_gb} GB SSD • {o.transfer_tb} TB</span>
                      <span>• {o.os_name_snapshot}</span>
                      <span>• {toFa(o.billing_months)} ماهه</span>
                    </div>
                  </div>
                  <div className="text-left">
                    <div className="text-base font-black text-slate-950 tabular-nums">{formatToman(o.amount_toman)} تومان</div>
                    <div className="text-[11px] text-slate-400">ثبت: {formatJalali(o.created_at, false)}</div>
                  </div>
                </div>

                {o.status === 'active' || o.ip_address ? (
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {[
                      { label: 'آدرس IPv4', val: o.ip_address || '—', key: `ip-${o.id}` },
                      { label: 'آدرس IPv6', val: o.ipv6_address || '—', key: `ip6-${o.id}` },
                      { label: 'نام کاربری', val: o.username || (o.os_family === 'windows' ? 'Administrator' : 'root'), key: `u-${o.id}` },
                    ].map((f) => (
                      <div key={f.key} className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
                        <div className="text-[11px] text-slate-500">{f.label}</div>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <span className="text-xs font-mono font-bold text-slate-900 ltr truncate">{f.val}</span>
                          {f.val !== '—' && (
                            <button onClick={() => copy(f.val, f.key)} className="text-slate-400 hover:text-emerald-600 cursor-pointer shrink-0">
                              {copied === f.key ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500">رمز عبور سرور</div>
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <span className="text-xs font-mono font-bold text-slate-900 ltr truncate">
                          {o.server_password ? (shownPw[o.id] ? o.server_password : '••••••••••') : '—'}
                        </span>
                        {o.server_password && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button onClick={() => setShownPw((p) => ({ ...p, [o.id]: !p[o.id] }))} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                              {shownPw[o.id] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                            <button onClick={() => copy(o.server_password, `pw-${o.id}`)} className="text-slate-400 hover:text-emerald-600 cursor-pointer">
                              {copied === `pw-${o.id}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
                    سفارش شما ثبت شده و در صف راه‌اندازی است. به محض آماده شدن سرور، اطلاعات IP و رمز عبور در همین کارت قرار می‌گیرد.
                  </div>
                )}

                {o.expires_at && (
                  <div className="mt-3 text-xs text-slate-500">تاریخ سررسید تمدید: <strong>{formatJalali(o.expires_at, false)}</strong></div>
                )}
                {o.admin_notes && (
                  <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs text-slate-700">
                    <strong>یادداشت پشتیبانی:</strong> {o.admin_notes}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </DashboardShell>
  );
}
