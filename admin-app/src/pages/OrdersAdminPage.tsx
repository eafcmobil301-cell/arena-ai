import { useEffect, useState } from 'react';
import { Server, X, Plus, Download, Trash2, KeyRound, Search } from 'lucide-react';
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
  coupon_code?: string;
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

function genStrongPass(len = 16) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*';
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

export function OrdersAdminPage({ notify, onChanged }: { notify: (t: string, ok?: boolean) => void; onChanged: () => void }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<(Order & { refund?: boolean }) | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [users, setUsers] = useState<Array<{ id: number; email: string; display_name: string; wallet_balance: number }>>([]);
  const [plans, setPlans] = useState<Array<{ id: number; name: string; price_toman: number }>>([]);
  const [osList, setOsList] = useState<Array<{ id: number; name: string }>>([]);
  const [mForm, setMForm] = useState({
    user_id: '', plan_id: '', os_id: '', billing_months: 1, hostname: 'vps.unlimited313.site',
    amount_toman: '', deduct_wallet: false, status: 'active', ip_address: '', username: 'ubuntu', server_password: '',
  });

  const load = () => {
    const qs = filter !== 'all' ? `?status=${filter}` : '';
    adminFetch<{ orders: Order[] }>(`/api/admin/orders${qs}`).then((r) => setOrders(r.orders)).catch(() => {});
  };
  useEffect(load, [filter]);

  const openCreate = () => {
    setCreateOpen(true);
    adminFetch<{ users: typeof users }>('/api/admin/users').then((r) => setUsers(r.users)).catch(() => {});
    adminFetch<{ plans: typeof plans; os_images: typeof osList }>('/api/admin/plans').then((r) => {
      setPlans(r.plans); setOsList(r.os_images);
      setMForm((p) => ({
        ...p,
        plan_id: p.plan_id || String(r.plans[0]?.id || ''),
        os_id: p.os_id || String(r.os_images[0]?.id || ''),
      }));
    }).catch(() => {});
  };

  const createManual = async () => {
    try {
      await adminFetch('/api/admin/orders', { method: 'POST', json: mForm });
      notify('سفارش دستی ثبت شد.');
      setCreateOpen(false);
      load(); onChanged();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const extendDays = (days: number) => {
    if (!editing) return;
    const base = editing.expires_at ? new Date(editing.expires_at.replace(' ', 'T') + 'Z') : new Date();
    const start = Number.isNaN(base.getTime()) || base.getTime() < Date.now() ? new Date() : base;
    start.setUTCDate(start.getUTCDate() + days);
    const iso = start.toISOString().replace('T', ' ').slice(0, 19);
    setEditing({ ...editing, expires_at: iso });
  };

  const save = async () => {
    if (!editing) return;
    try {
      await adminFetch(`/api/admin/orders/${editing.id}`, { method: 'PUT', json: editing });
      notify('سفارش با موفقیت بروزرسانی شد.');
      setEditing(null);
      load(); onChanged();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const del = async (id: number) => {
    if (!confirm('این رکورد سفارش حذف شود؟')) return;
    await adminFetch(`/api/admin/orders/${id}`, { method: 'DELETE' });
    notify('سفارش حذف شد.');
    setEditing(null);
    load(); onChanged();
  };

  const visible = q.trim()
    ? orders.filter((o) => `${o.order_code} ${o.email} ${o.display_name} ${o.ip_address} ${o.plan_name_snapshot}`.toLowerCase().includes(q.toLowerCase()))
    : orders;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">مدیریت سفارش‌ها و تحویل VPS</h1>
          <p className="text-xs text-slate-500 mt-1">اطلاعات IP، رمز، کنسول وب، تمدید سریع، ثبت سفارش دستی و بازگشت وجه.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/api/admin/export/orders" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"><Download className="h-3.5 w-3.5" /> خروجی اکسل</a>
          <button onClick={openCreate} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-extrabold cursor-pointer"><Plus className="h-4 w-4" /> ثبت سفارش دستی</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold">
          {[['all', 'همه'], ['pending', 'در صف'], ['active', 'فعال'], ['suspended', 'معلق'], ['cancelled', 'لغو']].map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)} className={`px-3 py-1.5 rounded-lg cursor-pointer ${filter === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{label}</button>
          ))}
        </div>
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو کد، IP یا کاربر..." className="rounded-xl border border-slate-300 bg-white pr-9 pl-3 py-2 text-xs outline-none" />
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
              <th className="px-4 py-3 font-bold">IP / انقضا</th>
              <th className="px-4 py-3 font-bold">وضعیت</th>
              <th className="px-4 py-3 font-bold">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((o) => {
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
                  <td className="px-4 py-3 font-extrabold tabular-nums">
                    {fmtToman(o.amount_toman)} ت
                    {o.coupon_code ? <div className="text-[10px] text-emerald-700 font-mono">کد: {o.coupon_code}</div> : null}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-mono ltr text-right">{o.ip_address || '—'}</div>
                    {o.expires_at && <div className="text-[10px] text-slate-400">انقضا: {fmtDate(o.expires_at, false)}</div>}
                  </td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-md border font-bold ${st.cls}`}>{st.label}</span></td>
                  <td className="px-4 py-3">
                    <button onClick={() => setEditing({ ...o, refund: false })} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-emerald-600 text-white px-3 py-1.5 font-bold cursor-pointer">
                      <Server className="h-3.5 w-3.5" /> مدیریت
                    </button>
                  </td>
                </tr>
              );
            })}
            {!visible.length && <tr><td colSpan={7} className="py-10 text-center text-slate-400">سفارشی یافت نشد.</td></tr>}
          </tbody>
        </table>
      </div>

      {/* Edit Order Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setEditing(null)}>
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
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
                <div className="flex gap-2">
                  <input value={editing.server_password} onChange={(e) => setEditing({ ...editing, server_password: e.target.value })} className="flex-1 rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" />
                  <button type="button" onClick={() => setEditing({ ...editing, server_password: genStrongPass() })} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-bold cursor-pointer"><KeyRound className="h-3.5 w-3.5" /> تولید رمز</button>
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Hostname</label>
                <input value={editing.hostname} onChange={(e) => setEditing({ ...editing, hostname: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" />
              </div>
              <div>
                <label className="block font-bold mb-1">لینک کنسول وب / VNC (اختیاری)</label>
                <input value={editing.console_url || ''} onChange={(e) => setEditing({ ...editing, console_url: e.target.value })} placeholder="https://..." className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" />
              </div>
              <div className="col-span-2">
                <label className="block font-bold mb-1">تاریخ انقضا (UTC)</label>
                <div className="flex flex-wrap gap-2">
                  <input value={editing.expires_at || ''} onChange={(e) => setEditing({ ...editing, expires_at: e.target.value })} placeholder="2027-01-16 00:00:00" className="flex-1 min-w-[180px] rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" />
                  <button type="button" onClick={() => extendDays(30)} className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-2 font-bold cursor-pointer">+۳۰ روز</button>
                  <button type="button" onClick={() => extendDays(90)} className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-2 font-bold cursor-pointer">+۹۰ روز</button>
                  <button type="button" onClick={() => extendDays(365)} className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-2 font-bold cursor-pointer">+۱ سال</button>
                </div>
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
            <div className="flex gap-2">
              <button onClick={save} className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-3 text-sm font-extrabold cursor-pointer">ذخیره تغییرات</button>
              <button onClick={() => del(editing.id)} className="rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 px-4 py-3 cursor-pointer" title="حذف سفارش"><Trash2 className="h-4 w-4" /></button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Order Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setCreateOpen(false)}>
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-3 text-xs max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3"><h2 className="font-black text-base">ثبت سفارش VPS دستی</h2><button onClick={() => setCreateOpen(false)} className="cursor-pointer"><X className="h-5 w-5" /></button></div>
            <div><label className="font-bold block mb-1">کاربر *</label><select value={mForm.user_id} onChange={(e) => setMForm({ ...mForm, user_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white"><option value="">انتخاب کاربر...</option>{users.map((u) => <option key={u.id} value={u.id}>{u.display_name || '—'} ({u.email}) — {fmtToman(u.wallet_balance)} ت</option>)}</select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="font-bold block mb-1">پلن</label><select value={mForm.plan_id} onChange={(e) => setMForm({ ...mForm, plan_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white">{plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({fmtToman(p.price_toman)})</option>)}</select></div>
              <div><label className="font-bold block mb-1">سیستم‌عامل</label><select value={mForm.os_id} onChange={(e) => setMForm({ ...mForm, os_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white">{osList.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
              <div><label className="font-bold block mb-1">مدت (ماه)</label><input type="number" min={1} max={36} value={mForm.billing_months} onChange={(e) => setMForm({ ...mForm, billing_months: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">مبلغ سفارشی (خالی = خودکار)</label><input type="number" value={mForm.amount_toman} onChange={(e) => setMForm({ ...mForm, amount_toman: e.target.value })} placeholder="۰ برای هدیه/تست" className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">IP (اختیاری)</label><input value={mForm.ip_address} onChange={(e) => setMForm({ ...mForm, ip_address: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr font-mono" /></div>
              <div><label className="font-bold block mb-1">وضعیت اولیه</label><select value={mForm.status} onChange={(e) => setMForm({ ...mForm, status: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white"><option value="active">فعال</option><option value="pending">در صف</option></select></div>
            </div>
            <label className="flex items-center gap-2 font-bold bg-slate-50 border border-slate-200 rounded-xl p-3 cursor-pointer">
              <input type="checkbox" checked={mForm.deduct_wallet} onChange={(e) => setMForm({ ...mForm, deduct_wallet: e.target.checked })} />
              مبلغ از کیف پول کاربر کسر شود
            </label>
            <button onClick={createManual} className="w-full rounded-xl bg-emerald-600 text-white py-3 text-sm font-extrabold cursor-pointer">ثبت سفارش</button>
          </div>
        </div>
      )}
    </div>
  );
}
