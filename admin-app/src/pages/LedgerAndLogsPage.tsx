import { useEffect, useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { adminFetch } from '../lib/api';
import { fmtDate, fmtToman } from '../lib/format';

export function TransactionsPage() {
  const [rows, setRows] = useState<Array<{ id: number; display_name: string; email: string; type: string; amount_toman: number; balance_after: number; description: string; created_at: string }>>([]);
  useEffect(() => { adminFetch<{ transactions: typeof rows }>('/api/admin/transactions').then((r) => setRows(r.transactions)).catch(() => {}); }, []);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-950">دفتر کل تراکنش‌های کیف پول</h1>
        <a href="/api/admin/export/transactions" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"><Download className="h-3.5 w-3.5" /> خروجی اکسل</a>
      </div>
      <div className="rounded-2xl bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 font-bold">#</th>
              <th className="px-4 py-3 font-bold">کاربر</th>
              <th className="px-4 py-3 font-bold">شرح</th>
              <th className="px-4 py-3 font-bold">مبلغ</th>
              <th className="px-4 py-3 font-bold">مانده بعد</th>
              <th className="px-4 py-3 font-bold">تاریخ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-mono">{r.id}</td>
                <td className="px-4 py-3 font-bold">{r.display_name || r.email}</td>
                <td className="px-4 py-3">{r.description}</td>
                <td className={`px-4 py-3 font-black ltr text-right tabular-nums ${r.amount_toman >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{r.amount_toman >= 0 ? '+' : ''}{fmtToman(r.amount_toman)}</td>
                <td className="px-4 py-3 tabular-nums">{fmtToman(r.balance_after)}</td>
                <td className="px-4 py-3 text-slate-500">{fmtDate(r.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<Array<{ id: number; admin_username: string; action: string; target_type: string; target_id: string; details: string; ip_address: string; created_at: string }>>([]);
  const load = () => { adminFetch<{ logs: typeof logs }>('/api/admin/audit-logs').then((r) => setLogs(r.logs)).catch(() => {}); };
  useEffect(load, []);
  const clear = async () => {
    if (!confirm('تمام گزارش‌های عملیات پاکسازی شوند؟')) return;
    await adminFetch('/api/admin/audit-logs/clear', { method: 'POST' });
    load();
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-950">لاگ عملیات مدیریت (Audit Log)</h1>
        <button onClick={clear} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 px-3 py-2 text-xs font-bold cursor-pointer"><Trash2 className="h-3.5 w-3.5" /> پاکسازی لاگ‌ها</button>
      </div>
      <div className="rounded-2xl bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 font-bold">مدیر</th>
              <th className="px-4 py-3 font-bold">عملیات</th>
              <th className="px-4 py-3 font-bold">جزئیات</th>
              <th className="px-4 py-3 font-bold">IP</th>
              <th className="px-4 py-3 font-bold">زمان</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-3 font-bold ltr text-right">{l.admin_username}</td>
                <td className="px-4 py-3 font-mono ltr text-right">{l.action}</td>
                <td className="px-4 py-3">{l.details || `${l.target_type} #${l.target_id}`}</td>
                <td className="px-4 py-3 font-mono ltr text-right text-slate-400">{l.ip_address}</td>
                <td className="px-4 py-3 text-slate-500">{fmtDate(l.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
