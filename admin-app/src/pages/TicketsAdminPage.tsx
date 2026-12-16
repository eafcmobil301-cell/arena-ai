import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { adminFetch } from '../lib/api';
import { fmtDate, STATUS_BADGE } from '../lib/format';

interface Ticket { id: number; ticket_code: string; subject: string; display_name: string; email: string; department: string; priority: string; status: string; updated_at: string; }
interface Msg { id: number; sender_type: 'user' | 'admin'; sender_name: string; body: string; created_at: string; }

export function TicketsAdminPage({ notify, onChanged }: { notify: (t: string, ok?: boolean) => void; onChanged: () => void }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [active, setActive] = useState<Ticket | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [reply, setReply] = useState('');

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

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black text-slate-950">میز تیکت‌های پشتیبانی</h1>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-2.5">
          {tickets.map((t) => {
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
          {!tickets.length && <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-400">تیکتی وجود ندارد.</div>}
        </div>

        <div className="lg:col-span-7">
          {!active ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center text-xs text-slate-400">یک تیکت را از لیست انتخاب کنید.</div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col h-[540px]">
              <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-black truncate">{active.subject}</div>
                  <div className="text-[11px] text-slate-500">{active.display_name} ({active.email})</div>
                </div>
                <select value={active.status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold">
                  <option value="open">باز</option>
                  <option value="answered">پاسخ داده شد</option>
                  <option value="closed">بسته</option>
                </select>
              </div>
              <div className="flex-1 p-5 space-y-3 overflow-y-auto">
                {msgs.map((m) => (
                  <div key={m.id} className={`flex flex-col ${m.sender_type === 'admin' ? 'items-start' : 'items-end'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${m.sender_type === 'admin' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-900'}`}>
                      <div className="text-[10px] opacity-70 mb-1 font-bold">{m.sender_name} • {fmtDate(m.created_at)}</div>
                      <p className="whitespace-pre-wrap">{m.body}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-3.5 border-t border-slate-100 bg-slate-50 flex gap-2">
                <input value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="پاسخ کارشناس پشتیبانی..." className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs outline-none" />
                <button onClick={send} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2.5 text-xs font-bold cursor-pointer"><Send className="h-3.5 w-3.5" /> ارسال</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
