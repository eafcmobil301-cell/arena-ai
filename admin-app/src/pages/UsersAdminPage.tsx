import { useEffect, useState } from 'react';
import {
  Search, Wallet, Ban, CheckCircle2, X, Plus, Eye, UserCheck,
  LogOut, Trash2, Download, Pencil,
} from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, fmtToman, STATUS_BADGE, toFa } from '../lib/format';

interface UserRow {
  id: number;
  email: string;
  display_name: string;
  wallet_balance: number;
  kyc_status: string;
  is_banned: number;
  ban_reason: string;
  orders_count: number;
  created_at: string;
}

interface UserDossier {
  user: UserRow & { last_login_at?: string | null };
  orders: Array<{ id: number; order_code: string; plan_name_snapshot: string; amount_toman: number; status: string; ip_address: string; created_at: string }>;
  deposits: Array<{ id: number; amount_toman: number; status: string; created_at: string }>;
  kyc_submissions: Array<{ id: number; first_name: string; last_name: string; national_code: string; mobile: string; status: string; created_at: string }>;
  tickets: Array<{ id: number; ticket_code: string; subject: string; status: string }>;
  transactions: Array<{ id: number; amount_toman: number; balance_after: number; description: string; created_at: string }>;
  active_sessions: number;
}

export function UsersAdminPage({ notify }: { notify: (t: string, ok?: boolean) => void }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [q, setQ] = useState('');
  const [kycFilter, setKycFilter] = useState('all');
  const [walletUser, setWalletUser] = useState<UserRow | null>(null);
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<'credit' | 'debit'>('credit');
  const [reason, setReason] = useState('');

  const [dossier, setDossier] = useState<UserDossier | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newU, setNewU] = useState({ email: '', display_name: '', password: '', wallet_balance: 0, kyc_status: 'not_submitted' });
  const [editU, setEditU] = useState<{ id: number; email: string; display_name: string; password: string; kyc_status: string; is_banned: boolean; ban_reason: string } | null>(null);

  const load = () => {
    const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    adminFetch<{ users: UserRow[] }>(`/api/admin/users${qs}`).then((r) => setUsers(r.users)).catch(() => {});
  };
  useEffect(load, []);

  const visible = kycFilter === 'all' ? users : users.filter((u) => u.kyc_status === kycFilter);

  const openDossier = async (id: number) => {
    try {
      const r = await adminFetch<UserDossier>(`/api/admin/users/${id}`);
      setDossier(r);
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const adjustWallet = async () => {
    if (!walletUser || !amount) return;
    try {
      await adminFetch(`/api/admin/users/${walletUser.id}/wallet`, {
        method: 'POST',
        json: { amount_toman: Number(amount), kind, reason },
      });
      notify('موجودی کیف پول کاربر تعدیل شد و در دفتر کل ثبت گردید.');
      const id = walletUser.id;
      setWalletUser(null); setAmount(''); setReason('');
      load();
      if (dossier?.user.id === id) openDossier(id);
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const createUser = async () => {
    try {
      await adminFetch('/api/admin/users', { method: 'POST', json: newU });
      notify('کاربر جدید با موفقیت ایجاد شد.');
      setCreateOpen(false);
      setNewU({ email: '', display_name: '', password: '', wallet_balance: 0, kyc_status: 'not_submitted' });
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const saveEdit = async () => {
    if (!editU) return;
    try {
      await adminFetch(`/api/admin/users/${editU.id}`, { method: 'PUT', json: editU });
      notify('اطلاعات کاربر بروزرسانی شد.');
      const id = editU.id;
      setEditU(null);
      load();
      if (dossier?.user.id === id) openDossier(id);
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const setKycDirect = async (id: number, kyc_status: string) => {
    await adminFetch(`/api/admin/users/${id}`, { method: 'PUT', json: { kyc_status } });
    notify('وضعیت احراز هویت کاربر تغییر کرد.');
    load();
    if (dossier?.user.id === id) openDossier(id);
  };

  const toggleBan = async (u: UserRow) => {
    await adminFetch(`/api/admin/users/${u.id}/status`, { method: 'POST', json: { is_banned: !u.is_banned, ban_reason: 'مسدودشده توسط مدیر' } });
    notify(u.is_banned ? 'رفع مسدودیت انجام شد.' : 'کاربر مسدود شد.');
    load();
    if (dossier?.user.id === u.id) openDossier(u.id);
  };

  const impersonate = async (u: { id: number; email: string }) => {
    if (!confirm(`وارد حساب کاربری «${u.email}» شوید؟ (نشست مدیریت شما حفظ می‌شود)`)) return;
    try {
      await adminFetch(`/api/admin/users/${u.id}/impersonate`, { method: 'POST' });
      window.open('/dashboard', '_blank', 'noopener,noreferrer');
      notify('نشست کاربری ایجاد شد و در تب جدید باز گردید.');
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const logoutAll = async (id: number) => {
    await adminFetch(`/api/admin/users/${id}/logout-all`, { method: 'POST' });
    notify('کاربر از تمام دستگاه‌ها خارج شد.');
    if (dossier?.user.id === id) openDossier(id);
  };

  const deleteUser = async (u: { id: number; email: string }) => {
    if (!confirm(`حساب کاربر «${u.email}» برای همیشه حذف شود؟ این عمل غیرقابل بازگشت است.`)) return;
    await adminFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
    notify('کاربر حذف شد.');
    setDossier(null);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">مدیریت کاربران (CRM)</h1>
          <p className="text-xs text-slate-500 mt-1">پرونده کامل هر کاربر، تغییر مستقیم KYC، ویرایش، ریست رمز، ورود به‌جای کاربر و تعدیل کیف پول.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/api/admin/export/users" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700">
            <Download className="h-3.5 w-3.5" /> خروجی اکسل
          </a>
          <button onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-extrabold cursor-pointer">
            <Plus className="h-4 w-4" /> کاربر جدید
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold">
          {[['all', 'همه'], ['approved', 'تأییدشده'], ['pending', 'در انتظار'], ['rejected', 'ردشده'], ['not_submitted', 'ثبت‌نشده']].map(([id, label]) => (
            <button key={id} onClick={() => setKycFilter(id)} className={`px-3 py-1.5 rounded-lg cursor-pointer ${kycFilter === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{label}</button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); load(); }} className="flex gap-2">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو نام یا ایمیل..." className="rounded-xl border border-slate-300 bg-white pr-9 pl-3 py-2 text-xs outline-none" />
          </div>
          <button className="rounded-xl bg-slate-900 text-white px-4 py-2 text-xs font-bold cursor-pointer">جستجو</button>
        </form>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-bold">#</th>
              <th className="px-4 py-3 font-bold">نام / ایمیل</th>
              <th className="px-4 py-3 font-bold">موجودی کیف پول</th>
              <th className="px-4 py-3 font-bold">احراز هویت</th>
              <th className="px-4 py-3 font-bold">سفارش‌ها</th>
              <th className="px-4 py-3 font-bold">عضویت</th>
              <th className="px-4 py-3 font-bold">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!visible.length && <tr><td colSpan={7} className="py-10 text-center text-slate-400">کاربری یافت نشد.</td></tr>}
            {visible.map((u) => {
              const kyc = STATUS_BADGE[u.kyc_status] || STATUS_BADGE.not_submitted;
              return (
                <tr key={u.id} className={u.is_banned ? 'bg-rose-50/40' : 'hover:bg-slate-50/60'}>
                  <td className="px-4 py-3 font-mono">{u.id}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{u.display_name || '—'} {u.is_banned ? <span className="text-[10px] text-rose-600 font-bold">(مسدود)</span> : null}</div>
                    <div className="text-slate-500 ltr text-right">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 font-black text-emerald-700 tabular-nums">{fmtToman(u.wallet_balance)} ت</td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-md border font-bold ${kyc.cls}`}>{kyc.label}</span></td>
                  <td className="px-4 py-3 font-bold">{toFa(u.orders_count)}</td>
                  <td className="px-4 py-3 text-slate-500">{fmtDate(u.created_at, false)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button onClick={() => openDossier(u.id)} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-emerald-600 text-white px-2.5 py-1.5 font-bold cursor-pointer"><Eye className="h-3.5 w-3.5" /> پرونده</button>
                      <button onClick={() => setWalletUser(u)} title="کیف پول" className="p-1.5 rounded-lg border border-slate-200 hover:bg-emerald-50 text-emerald-700 cursor-pointer"><Wallet className="h-3.5 w-3.5" /></button>
                      <button onClick={() => impersonate(u)} title="ورود به‌جای کاربر" className="p-1.5 rounded-lg border border-slate-200 hover:bg-sky-50 text-sky-700 cursor-pointer"><UserCheck className="h-3.5 w-3.5" /></button>
                      <button onClick={() => toggleBan(u)} title={u.is_banned ? 'رفع مسدودیت' : 'مسدود'} className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 cursor-pointer">
                        {u.is_banned ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Ban className="h-3.5 w-3.5 text-rose-600" />}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 360° User Drawer */}
      {dossier && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60" onClick={() => setDossier(null)}>
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto p-6 space-y-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-black text-slate-950">{dossier.user.display_name || '—'} <span className="text-xs font-mono text-slate-400">#{dossier.user.id}</span></h2>
                <div className="text-xs text-slate-500 ltr text-right">{dossier.user.email}</div>
                <div className="text-[11px] text-slate-400 mt-1">عضویت: {fmtDate(dossier.user.created_at)} • نشست فعال: {toFa(dossier.active_sessions)}</div>
              </div>
              <button onClick={() => setDossier(null)} className="cursor-pointer p-1"><X className="h-5 w-5" /></button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <div className="text-emerald-700">موجودی کیف پول</div>
                <div className="text-base font-black text-emerald-900 mt-0.5 tabular-nums">{fmtToman(dossier.user.wallet_balance)} ت</div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-slate-500 mb-1">تغییر مستقیم KYC</div>
                <select value={dossier.user.kyc_status} onChange={(e) => setKycDirect(dossier.user.id, e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold">
                  <option value="not_submitted">ثبت نشده</option>
                  <option value="pending">در انتظار</option>
                  <option value="approved">تأیید شده</option>
                  <option value="rejected">رد شده</option>
                </select>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-slate-500">سفارش / رسید</div>
                <div className="text-base font-black text-slate-900 mt-0.5">{toFa(dossier.orders.length)} / {toFa(dossier.deposits.length)}</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <button onClick={() => setWalletUser(dossier.user)} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-2 font-bold cursor-pointer"><Wallet className="h-3.5 w-3.5" /> تعدیل کیف پول</button>
              <button onClick={() => setEditU({ id: dossier.user.id, email: dossier.user.email, display_name: dossier.user.display_name, password: '', kyc_status: dossier.user.kyc_status, is_banned: Boolean(dossier.user.is_banned), ban_reason: dossier.user.ban_reason || '' })} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 font-bold cursor-pointer"><Pencil className="h-3.5 w-3.5" /> ویرایش / رمز</button>
              <button onClick={() => impersonate(dossier.user)} className="inline-flex items-center gap-1 rounded-xl bg-sky-600 text-white px-3 py-2 font-bold cursor-pointer"><UserCheck className="h-3.5 w-3.5" /> ورود به‌جای کاربر</button>
              <button onClick={() => logoutAll(dossier.user.id)} className="inline-flex items-center gap-1 rounded-xl border border-amber-300 text-amber-800 bg-amber-50 px-3 py-2 font-bold cursor-pointer"><LogOut className="h-3.5 w-3.5" /> خروج از همه دستگاه‌ها</button>
              <button onClick={() => deleteUser(dossier.user)} className="inline-flex items-center gap-1 rounded-xl border border-rose-300 text-rose-700 bg-rose-50 px-3 py-2 font-bold cursor-pointer"><Trash2 className="h-3.5 w-3.5" /> حذف کاربر</button>
            </div>

            {dossier.orders.length > 0 && (
              <div className="space-y-2 text-xs">
                <h3 className="font-extrabold text-slate-900">سفارش‌های VPS ({toFa(dossier.orders.length)})</h3>
                {dossier.orders.map((o) => (
                  <div key={o.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between">
                    <div><strong className="font-mono ltr">{o.order_code}</strong> — {o.plan_name_snapshot} {o.ip_address && <span className="font-mono text-slate-500">({o.ip_address})</span>}</div>
                    <div className="font-bold">{fmtToman(o.amount_toman)} ت • {(STATUS_BADGE[o.status]?.label || o.status)}</div>
                  </div>
                ))}
              </div>
            )}

            {dossier.kyc_submissions.length > 0 && (
              <div className="space-y-2 text-xs">
                <h3 className="font-extrabold text-slate-900">سوابق احراز هویت</h3>
                {dossier.kyc_submissions.map((k) => (
                  <div key={k.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between">
                    <div>{k.first_name} {k.last_name} • کد ملی: <strong className="font-mono ltr">{k.national_code}</strong> • <span className="ltr">{k.mobile}</span></div>
                    <span className="font-bold">{STATUS_BADGE[k.status]?.label || k.status}</span>
                  </div>
                ))}
              </div>
            )}

            {dossier.transactions.length > 0 && (
              <div className="space-y-2 text-xs">
                <h3 className="font-extrabold text-slate-900">تراکنش‌های اخیر</h3>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {dossier.transactions.slice(0, 12).map((t) => (
                    <div key={t.id} className="px-3 py-2 flex items-center justify-between">
                      <div><div>{t.description}</div><div className="text-[10px] text-slate-400">{fmtDate(t.created_at)}</div></div>
                      <span className={`font-black ltr tabular-nums ${t.amount_toman >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{t.amount_toman >= 0 ? '+' : ''}{fmtToman(t.amount_toman)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create User Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setCreateOpen(false)}>
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h2 className="font-black text-base">ایجاد کاربر جدید</h2><button onClick={() => setCreateOpen(false)} className="cursor-pointer"><X className="h-5 w-5" /></button></div>
            <input value={newU.display_name} onChange={(e) => setNewU({ ...newU, display_name: e.target.value })} placeholder="نام نمایشی" className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
            <input value={newU.email} onChange={(e) => setNewU({ ...newU, email: e.target.value })} placeholder="ایمیل *" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr text-left" />
            <input type="password" value={newU.password} onChange={(e) => setNewU({ ...newU, password: e.target.value })} placeholder="رمز عبور (حداقل ۶ کاراکتر) *" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr text-left" />
            <input type="number" value={newU.wallet_balance} onChange={(e) => setNewU({ ...newU, wallet_balance: Number(e.target.value) })} placeholder="موجودی اولیه (تومان)" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr" />
            <select value={newU.kyc_status} onChange={(e) => setNewU({ ...newU, kyc_status: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
              <option value="not_submitted">KYC: ثبت نشده</option>
              <option value="approved">KYC: تأیید شده</option>
              <option value="pending">KYC: در انتظار</option>
            </select>
            <button onClick={createUser} className="w-full rounded-xl bg-emerald-600 text-white py-3 text-sm font-extrabold cursor-pointer">ایجاد کاربر</button>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editU && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setEditU(null)}>
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h2 className="font-black text-base">ویرایش کاربر #{editU.id}</h2><button onClick={() => setEditU(null)} className="cursor-pointer"><X className="h-5 w-5" /></button></div>
            <input value={editU.display_name} onChange={(e) => setEditU({ ...editU, display_name: e.target.value })} placeholder="نام نمایشی" className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
            <input value={editU.email} onChange={(e) => setEditU({ ...editU, email: e.target.value })} placeholder="ایمیل" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr text-left" />
            <input type="password" value={editU.password} onChange={(e) => setEditU({ ...editU, password: e.target.value })} placeholder="رمز عبور جدید (خالی = بدون تغییر)" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 ltr text-left" />
            <select value={editU.kyc_status} onChange={(e) => setEditU({ ...editU, kyc_status: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
              <option value="not_submitted">KYC: ثبت نشده</option>
              <option value="pending">KYC: در انتظار</option>
              <option value="approved">KYC: تأیید شده</option>
              <option value="rejected">KYC: رد شده</option>
            </select>
            <label className="flex items-center gap-2 font-bold cursor-pointer"><input type="checkbox" checked={editU.is_banned} onChange={(e) => setEditU({ ...editU, is_banned: e.target.checked })} /> حساب کاربر مسدود باشد</label>
            {editU.is_banned && <input value={editU.ban_reason} onChange={(e) => setEditU({ ...editU, ban_reason: e.target.value })} placeholder="دلیل مسدودیت" className="w-full rounded-xl border border-slate-300 px-3 py-2.5" />}
            <button onClick={saveEdit} className="w-full rounded-xl bg-emerald-600 text-white py-3 text-sm font-extrabold cursor-pointer">ذخیره تغییرات</button>
          </div>
        </div>
      )}

      {/* Wallet Adjust Modal */}
      {walletUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setWalletUser(null)}>
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h2 className="font-black text-base">تعدیل کیف پول — {walletUser.display_name}</h2><button onClick={() => setWalletUser(null)} className="cursor-pointer"><X className="h-5 w-5" /></button></div>
            <div className="text-xs text-slate-500">موجودی فعلی: <strong className="text-emerald-700">{fmtToman(walletUser.wallet_balance)} تومان</strong></div>
            <div className="flex gap-2">
              <button onClick={() => setKind('credit')} className={`flex-1 py-2 rounded-xl text-xs font-bold border cursor-pointer ${kind === 'credit' ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-200'}`}>افزایش (+)</button>
              <button onClick={() => setKind('debit')} className={`flex-1 py-2 rounded-xl text-xs font-bold border cursor-pointer ${kind === 'debit' ? 'bg-rose-600 text-white border-rose-600' : 'border-slate-200'}`}>کسر (-)</button>
            </div>
            <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="مبلغ (تومان)" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm ltr text-left" />
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="بابت / دلیل تعدیل" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs" />
            <button onClick={adjustWallet} className="w-full rounded-xl bg-slate-900 text-white py-3 text-sm font-extrabold cursor-pointer">اعمال تغییر</button>
          </div>
        </div>
      )}
    </div>
  );
}
