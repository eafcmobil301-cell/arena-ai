import { useEffect, useState } from 'react';
import { Search, Wallet, Ban, CheckCircle2, X } from 'lucide-react';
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

export function UsersAdminPage({ notify }: { notify: (t: string, ok?: boolean) => void }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [q, setQ] = useState('');
  const [walletUser, setWalletUser] = useState<UserRow | null>(null);
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<'credit' | 'debit'>('credit');
  const [reason, setReason] = useState('');

  const load = () => {
    const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    adminFetch<{ users: UserRow[] }>(`/api/admin/users${qs}`).then((r) => setUsers(r.users)).catch(() => {});
  };
  useEffect(load, []);

  const adjustWallet = async () => {
    if (!walletUser || !amount) return;
    try {
      await adminFetch(`/api/admin/users/${walletUser.id}/wallet`, {
        method: 'POST',
        json: { amount_toman: Number(amount), kind, reason },
      });
      notify('موجودی کیف پول کاربر تعدیل شد و در دفتر کل ثبت گردید.');
      setWalletUser(null); setAmount(''); setReason('');
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const toggleBan = async (u: UserRow) => {
    await adminFetch(`/api/admin/users/${u.id}/status`, { method: 'POST', json: { is_banned: !u.is_banned, ban_reason: 'مسدودشده توسط مدیر' } });
    notify(u.is_banned ? 'رفع مسدودیت انجام شد.' : 'کاربر مسدود شد.');
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-950">مدیریت کاربران</h1>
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
            {users.map((u) => {
              const kyc = STATUS_BADGE[u.kyc_status] || STATUS_BADGE.not_submitted;
              return (
                <tr key={u.id} className={u.is_banned ? 'bg-rose-50/40' : ''}>
                  <td className="px-4 py-3 font-mono">{u.id}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{u.display_name || '—'} {u.is_banned ? <span className="text-[10px] text-rose-600 font-bold">(مسدود)</span> : null}</div>
                    <div className="text-slate-500 ltr text-right">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 font-black text-emerald-700 tabular-nums">{fmtToman(u.wallet_balance)} ت</td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-md border font-bold ${kyc.cls}`}>{kyc.label}</span></td>
                  <td className="px-4 py-3 font-bold">{toFa(u.orders_count)}</td>
                  <td className="px-4 py-3 text-slate-500">{fmtDate(u.created_at, false)}</td>
                  <td className="px-4 py-3 flex items-center gap-2">
                    <button onClick={() => setWalletUser(u)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-bold hover:bg-slate-100 cursor-pointer"><Wallet className="h-3.5 w-3.5 text-emerald-600" /> کیف پول</button>
                    <button onClick={() => toggleBan(u)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-bold hover:bg-rose-50 cursor-pointer">
                      {u.is_banned ? <><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> رفع مسدودیت</> : <><Ban className="h-3.5 w-3.5 text-rose-600" /> مسدود</>}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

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
