import { useEffect, useState } from 'react';
import { Check, X, Eye, Clock, Download, Trash2, Search } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, fmtToman, STATUS_BADGE } from '../lib/format';
import { ImageLightbox } from '../components/ImageLightbox';

interface Deposit {
  id: number;
  user_id: number;
  display_name: string;
  email: string;
  amount_toman: number;
  card_number_snapshot: string;
  tracking_code: string;
  receipt_file_id: string;
  original_name: string;
  mime_type: string;
  status: string;
  admin_note: string;
  paid_at: string;
  created_at: string;
}

const REJECT_TEMPLATES = ['تصویر رسید ناخوانا است', 'واریزی به حساب ننشسته است', 'مبلغ با فیش مغایرت دارد', 'رسید تکراری است'];

export function DepositsPage({ notify, onChanged }: { notify: (t: string, ok?: boolean) => void; onChanged: () => void }) {
  const [rows, setRows] = useState<Deposit[]>([]);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [lb, setLb] = useState<{ url: string; title: string; mime?: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = () => {
    const qs = filter !== 'all' ? `?status=${filter}` : '';
    adminFetch<{ deposits: Deposit[] }>(`/api/admin/deposits${qs}`).then((r) => setRows(r.deposits)).catch(() => {});
  };
  useEffect(load, [filter]);

  const review = async (d: Deposit, decision: 'approve' | 'reject') => {
    setBusyId(d.id);
    try {
      const override = amounts[d.id] !== undefined && amounts[d.id] !== '' ? Number(amounts[d.id]) : undefined;
      await adminFetch(`/api/admin/deposits/${d.id}/review`, {
        method: 'POST',
        json: { decision, admin_note: notes[d.id] || '', ...(override ? { amount_toman: override } : {}) },
      });
      notify(decision === 'approve' ? 'رسید تأیید شد و موجودی کیف پول کاربر شارژ گردید.' : 'رسید رد شد.');
      load(); onChanged();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
    finally { setBusyId(null); }
  };

  const del = async (id: number) => {
    if (!confirm('این رکورد رسید حذف شود؟')) return;
    await adminFetch(`/api/admin/deposits/${id}`, { method: 'DELETE' });
    notify('رکورد حذف شد.');
    load(); onChanged();
  };

  const visible = q.trim()
    ? rows.filter((d) => `${d.id} ${d.display_name} ${d.email} ${d.tracking_code} ${d.amount_toman}`.toLowerCase().includes(q.toLowerCase()))
    : rows;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">مدیریت پرداخت‌ها و رسیدهای شارژ</h1>
          <p className="text-xs text-slate-500 mt-1">در صورت اشتباه کاربر در رقم، می‌توانید مبلغ واقعی فیش را قبل از تأیید اصلاح کنید.</p>
        </div>
        <a href="/api/admin/export/deposits" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"><Download className="h-3.5 w-3.5" /> خروجی اکسل</a>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold">
          {[['all', 'همه'], ['pending', 'در انتظار'], ['approved', 'تأییدشده'], ['rejected', 'ردشده']].map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)} className={`px-3 py-1.5 rounded-lg cursor-pointer ${filter === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{label}</button>
          ))}
        </div>
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو نام، کد پیگیری یا مبلغ..." className="rounded-xl border border-slate-300 bg-white pr-9 pl-3 py-2 text-xs outline-none" />
        </div>
      </div>

      <div className="space-y-4">
        {!visible.length && <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">موردی یافت نشد.</div>}
        {visible.map((d) => {
          const st = STATUS_BADGE[d.status] || STATUS_BADGE.pending;
          return (
            <div key={d.id} className="rounded-2xl bg-white border border-slate-200 p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              <div className="lg:col-span-2">
                <button
                  onClick={() => setLb({ url: `/api/admin/files/${d.receipt_file_id}`, title: `رسید #${d.id} — ${d.display_name}`, mime: d.mime_type })}
                  className="group relative w-full h-28 rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex items-center justify-center cursor-pointer"
                >
                  {d.mime_type === 'application/pdf' ? <span className="text-xs font-bold text-slate-600">فایل PDF رسید</span> : <img src={`/api/admin/files/${d.receipt_file_id}`} alt="رسید" className="w-full h-full object-cover" />}
                  <span className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1"><Eye className="h-4 w-4" /> بزرگ‌نمایی</span>
                </button>
              </div>

              <div className="lg:col-span-6 space-y-1.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-black text-emerald-700 tabular-nums">{fmtToman(d.amount_toman)} تومان</span>
                  <span className={`px-2.5 py-0.5 rounded-lg border text-xs font-bold ${st.cls}`}>{st.label}</span>
                  <span className="text-xs text-slate-400">#{d.id}</span>
                </div>
                <div className="text-xs text-slate-700">کاربر: <strong>{d.display_name || '—'}</strong> <span className="ltr text-slate-500">({d.email})</span></div>
                <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-slate-400" /> {fmtDate(d.paid_at || d.created_at)}</span>
                  <span>کارت: <strong className="ltr font-mono">{d.card_number_snapshot}</strong></span>
                  {d.tracking_code && <span>پیگیری: <strong className="ltr font-mono">{d.tracking_code}</strong></span>}
                </div>
                {d.admin_note && <div className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">یادداشت: {d.admin_note}</div>}
              </div>

              <div className="lg:col-span-4 space-y-2">
                {d.status === 'pending' ? (
                  <>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-500 shrink-0">مبلغ واقعی:</span>
                      <input
                        type="number"
                        value={amounts[d.id] ?? String(d.amount_toman)}
                        onChange={(e) => setAmounts((p) => ({ ...p, [d.id]: e.target.value }))}
                        className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 ltr text-left font-mono font-bold"
                      />
                    </div>
                    <input
                      value={notes[d.id] || ''}
                      onChange={(e) => setNotes((p) => ({ ...p, [d.id]: e.target.value }))}
                      placeholder="یادداشت یا علت رد (اختیاری)..."
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-emerald-500"
                    />
                    <div className="flex flex-wrap gap-1">
                      {REJECT_TEMPLATES.map((tpl) => (
                        <button key={tpl} type="button" onClick={() => setNotes((p) => ({ ...p, [d.id]: tpl }))} className="text-[10px] rounded-md bg-slate-100 hover:bg-slate-200 px-2 py-0.5 text-slate-600 cursor-pointer">{tpl}</button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button disabled={busyId === d.id} onClick={() => review(d, 'approve')} className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-extrabold cursor-pointer disabled:opacity-50"><Check className="h-4 w-4" /> تأیید و شارژ</button>
                      <button disabled={busyId === d.id} onClick={() => review(d, 'reject')} className="inline-flex items-center justify-center gap-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3.5 py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"><X className="h-4 w-4" /> رد</button>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>بررسی شده است</span>
                    <button onClick={() => del(d.id)} className="inline-flex items-center gap-1 text-rose-600 hover:bg-rose-50 px-2.5 py-1.5 rounded-lg cursor-pointer"><Trash2 className="h-3.5 w-3.5" /> حذف</button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ImageLightbox url={lb?.url || null} title={lb?.title} mime={lb?.mime} onClose={() => setLb(null)} />
    </div>
  );
}
