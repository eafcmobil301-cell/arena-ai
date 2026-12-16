import { useEffect, useState } from 'react';
import { Server, X } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, fmtRam, fmtToman, STATUS_BADGE, toFa } from '../lib/format';

interface Order {
  id: number;
  order_code: string;
  display_name: string;
  email: string;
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

export function OrdersAdminPage({ notify, onChanged }: { notify: (t: string, ok?: boolean) => void; onChanged: () => void }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<(Order & { refund?: boolean }) | null>(null);

  const load = () => {
    const qs = filter !== 'all' ? `?status=${filter}` : '';
    adminFetch<{ orders: Order[] }>(`/api/admin/orders${qs}`).then((r) => setOrders(r.orders)).catch(() => {});
  };
  useEffect(load, [filter]);

  const save = async () => {
    if (!editing) return;
    try {
      await adminFetch(`/api/admin/orders/${editing.id}`, { method: 'PUT', json: editing });
      notify('سفارش با موفقیت بروزرسانی شد.');
      setEditing(null);
      load();
      onChanged();
    } catch (e) {
      notify(e instanceof AdminApiError ? e.message : 'خطا', false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">مدیریت سفارش‌ها و تحویل VPS</h1>
          <p className="text-xs text-slate-500 mt-1">اطلاعات IP، نام کاربری، رمز عبور و وضعیت هر سرور را ثبت کنید تا در پنل کاربر نمایش داده شود.</p>
        </div>
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold">
          {[['all', 'همه'], ['pending', 'در صف'], ['active', 'فعال'], ['suspended', 'معلق'], ['cancelled', 'لغو']].map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)} className={`px-3 py-1.5 rounded-lg cursor-pointer ${filter === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-bold">کد</th>
              <th className="px-4 py-3 font-bold">کاربر</th>
              <th className="px-4 py-3 font-bold">پلن / سیستم‌عامل</th>
              <th className="px-4 py-3 font-bold">مبلغ</th>
              <th className="px-4 py-3 font-bold">IP</th>
              <th className="px-4 py-3 font-bold">وضعیت</th>
              <th className="px-4 py-3 font-bold">تاریخ</th>
              <th className="px-4 py-3 font-bold">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {orders.map((o) => {
              const st = STATUS_BADGE[o.status] || STATUS_BADGE.pending;
              return (
                <tr key={o.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-bold ltr text-right">{o.order_code}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{o.display_name || '—'}</div>
                    <div className="text-slate-400 ltr text-right">{o.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-bold">{o.plan_name_snapshot} ({fmtRam(o.ram_mb)}) • {toFa(o.billing_months)} ماهه</div>
                    <div className="text-slate-500 ltr text-right">{o.os_name_snapshot}</div>
                  </td>
                  <td className="px-4 py-3 font-extrabold tabular-nums">{fmtToman(o.amount_toman)} ت</td>
                  <td className="px-4 py-3 font-mono ltr text-right">{o.ip_address || '—'}</td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-md border font-bold ${st.cls}`}>{st.label}</span></td>
                  <td className="px-4 py-3 text-slate-500">{fmtDate(o.created_at, false)}</td>
                  <td className="px-4 py-3">
                    <button onClick={() => setEditing({ ...o, refund: false })} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-emerald-600 text-white px-3 py-1.5 font-bold cursor-pointer">
                      <Server className="h-3.5 w-3.5" /> مدیریت
                    </button>
                  </td>
                </tr>
              );
            })}
            {!orders.length && <tr><td colSpan={8} className="py-10 text-center text-slate-400">سفارشی یافت نشد.</td></tr>}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setEditing(null)}>
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-black">تحویل و مدیریت سفارش {editing.order_code}</h2>
              <button onClick={() => setEditing(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="text-xs bg-slate-50 rounded-xl p-3 border border-slate-200">
              {editing.plan_name_snapshot} — {fmtRam(editing.ram_mb)} / {editing.vcpu}vCPU / {editing.ssd_gb}GB / {editing.transfer_tb}TB — <strong>{editing.os_name_snapshot}</strong>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold mb-1">وضعیت</label>
                <select value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white">
                  <option value="pending">در صف راه‌اندازی</option>
                  <option value="active">فعال و آماده</option>
                  <option value="suspended">معلق شده</option>
                  <option value="cancelled">لغو شده</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">نام کاربری</label>
                <input value={editing.username} onChange={(e) => setEditing({ ...editing, username: e.target.value })} placeholder={editing.os_family === 'windows' ? 'Administrator' : 'ubuntu'} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" />
              </div>
              <div>
                <label className="block font-bold mb-1">آدرس IPv4</label>
                <input value={editing.ip_address} onChange={(e) => setEditing({ ...editing, ip_address: e.target.value })} placeholder="3.142.x.x" className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" />
              </div>
              <div>
                <label className="block font-bold mb-1">آدرس IPv6</label>
                <input value={editing.ipv6_address} onChange={(e) => setEditing({ ...editing, ipv6_address: e.target.value })} placeholder="2600:1f16::..." className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" />
              </div>
              <div className="col-span-2">
                <label className="block font-bold mb-1">رمز عبور سرور</label>
                <input value={editing.server_password} onChange={(e) => setEditing({ ...editing, server_password: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" />
              </div>
              <div className="col-span-2">
                <label className="block font-bold mb-1">یادداشت برای کاربر (نمایش در پنل)</label>
                <textarea rows={2} value={editing.admin_notes} onChange={(e) => setEditing({ ...editing, admin_notes: e.target.value })} className="w-full rounded-xl border border-slate-300 p-3" />
              </div>
            </div>
            {editing.status === 'cancelled' && (
              <label className="flex items-center gap-2 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3 cursor-pointer">
                <input type="checkbox" checked={Boolean(editing.refund)} onChange={(e) => setEditing({ ...editing, refund: e.target.checked })} />
                بازگشت مبلغ ({fmtToman(editing.amount_toman)} تومان) به کیف پول کاربر
              </label>
            )}
            <button onClick={save} className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-3 text-sm font-extrabold cursor-pointer">
              ذخیره تغییرات
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
