import { useEffect, useState } from 'react';
import { Send, Trash2, Paperclip } from 'lucide-react';
import { adminFetch } from '../lib/api';
import { fmtDate, STATUS_BADGE } from '../lib/format';
import { ImageLightbox } from '../components/ImageLightbox';

interface Ticket { id: number; ticket_code: string; subject: string; display_name: string; email: string; department: string; priority: string; status: string; updated_at: string; }
interface Msg { id: number; sender_type: 'user' | 'admin'; sender_name: string; body: string; attachment_file_id?: string | null; original_name?: string; mime_type?: string; created_at: string; }

const CANNED = [
  'سلام وقت بخیر، درخواست شما بررسی و انجام شد. در صورت نیاز در خدمتیم.',
  'لطفاً شماره سفارش یا تصویر خطا را ارسال بفرمایید تا سریع‌تر پیگیری کنیم.',
  'سرور شما آماده و فعال شد؛ اطلاعات اتصال در بخش «سرویس‌های من» قابل مشاهده است.',
  'رسید واریزی شما تأیید شد و موجودی کیف پولتان شارژ گردید.',
];

export function TicketsAdminPage({ notify, onChanged }: { notify: (t: string, ok?: boolean) => void; onChanged: () => void }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [filter, setFilter] = useState('all');
  const [active, setActive] = useState<Ticket | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [reply, setReply] = useState('');
  const [lb, setLb] = useState<{ url: string; title: string; mime?: string } | null>(null);

  const load = () => { adminFetch<{ tickets: Ticket[] }>('/api/admin/tickets').then((r) => setTickets(r.tickets)).catch(() => {}); };
  useEffect(load, []);

  const open = async (id: number) => {
    const r = await adminFetch<{ ticket: Ticket; messages: Msg[] }>(`/api/admin/tickets/${id}`);
    setActive(r.ticket); setMsgs(r.messages);
  };

  const send = async () => {
    if (!active || !reply.trim()) return;
    await adminFetch(`/api/admin/tickets/${active.id}/reply`, { method: 'POST', json: { body: reply } });
    setReply('');
    notify('پاسخ ارسال شد.');
    await open(active.id);
    load(); onChanged();
  };

  const setStatus = async (status: string) => {
    if (!active) return;
    await adminFetch(`/api/admin/tickets/${active.id}`, { method: 'PATCH', json: { status } });
    await open(active.id); load(); onChanged();
  };

  const del = async () => {
    if (!active || !confirm('این تیکت و تمام پیام‌هایش حذف شود؟')) return;
    await adminFetch(`/api/admin/tickets/${active.id}`, { method: 'DELETE' });
    setActive(null); setMsgs([]);
    notify('تیکت حذف شد.');
    load(); onChanged();
  };

  const visible = filter === 'all' ? tickets : filter === 'waiting'
    ? tickets.filter((t) => t.status === 'open' || t.status === 'customer_reply')
    : tickets.filter((t) => t.status === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-950">میز تیکت‌های پشتیبانی</h1>
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold">
          {[['all', 'همه'], ['waiting', 'نیازمند پاسخ'], ['answered', 'پاسخ‌داده‌شده'], ['closed', 'بسته']].map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)} className={`px-3 py-1.5 rounded-lg cursor-pointer ${filter === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{label}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-2.5 max-h-[600px] overflow-y-auto">
          {visible.map((t) => {
            const st = STATUS_BADGE[t.status] || STATUS_BADGE.open;
            return (
              <button key={t.id} onClick={() => open(t.id)} className={`w-full text-right rounded-2xl border p-4 cursor-pointer transition-colors ${active?.id === t.id ? 'bg-emerald-50 border-emerald-400' : 'bg-white border-slate-200 hover:border-slate-300'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 truncate">{t.subject}</span>
                  <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${st.cls}`}>{st.label}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">{t.display_name || t.email} • {fmtDate(t.updated_at)}</div>
              </button>
            );
          })}
          {!visible.length && <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-400">تیکتی وجود ندارد.</div>}
        </div>

        <div className="lg:col-span-7">
          {!active ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center text-xs text-slate-400">یک تیکت را از لیست انتخاب کنید.</div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col h-[600px]">
              <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-black truncate">{active.subject}</div>
                  <div className="text-[11px] text-slate-500">{active.display_name} ({active.email})</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select value={active.status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold">
                    <option value="open">باز</option>
                    <option value="answered">پاسخ داده شد</option>
                    <option value="closed">بسته</option>
                  </select>
                  <button onClick={del} title="حذف تیکت" className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="flex-1 p-5 space-y-3 overflow-y-auto">
                {msgs.map((m) => (
                  <div key={m.id} className={`flex flex-col ${m.sender_type === 'admin' ? 'items-start' : 'items-end'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${m.sender_type === 'admin' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-900'}`}>
                      <div className="text-[10px] opacity-70 mb-1 font-bold">{m.sender_name} • {fmtDate(m.created_at)}</div>
                      <p className="whitespace-pre-wrap">{m.body}</p>
                      {m.attachment_file_id && (
                        <button
                          type="button"
                          onClick={() => setLb({ url: `/api/admin/files/${m.attachment_file_id}`, title: m.original_name || 'پیوست تیکت', mime: m.mime_type })}
                          className="mt-2 inline-flex items-center gap-1 rounded-lg bg-white/15 border border-current/20 px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                        >
                          <Paperclip className="h-3 w-3" /> مشاهده پیوست ({m.original_name || 'فایل'})
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="px-3.5 pt-2.5 pb-1.5 border-t border-slate-100 bg-white flex flex-wrap gap-1">
                {CANNED.map((c, idx) => (
                  <button key={idx} type="button" onClick={() => setReply(c)} className="text-[10px] rounded-md bg-slate-100 hover:bg-emerald-50 hover:text-emerald-800 px-2 py-1 text-slate-600 cursor-pointer truncate max-w-[180px]">
                    پاسخ آماده {idx + 1}
                  </button>
                ))}
              </div>
              <div className="p-3.5 bg-slate-50 flex gap-2">
                <input value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="پاسخ کارشناس پشتیبانی..." className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs outline-none" />
                <button onClick={send} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2.5 text-xs font-bold cursor-pointer"><Send className="h-3.5 w-3.5" /> ارسال</button>
              </div>
            </div>
          )}
        </div>
      </div>
      <ImageLightbox url={lb?.url || null} title={lb?.title} mime={lb?.mime} onClose={() => setLb(null)} />
    </div>
  );
}
