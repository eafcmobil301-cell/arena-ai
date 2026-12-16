import React, { useEffect, useState } from 'react';
import { LifeBuoy, Plus, Send, ArrowRight, Paperclip, XCircle } from 'lucide-react';
import { DashboardShell } from '../components/layout/DashboardShell';
import { apiFetch, ApiError } from '../lib/api';
import { DEPT_LABELS, formatJalali, TICKET_STATUS_LABELS } from '../lib/format';
import { useToast } from '../components/ui/Toast';

interface Ticket {
  id: number;
  ticket_code: string;
  subject: string;
  department: string;
  priority: string;
  status: string;
  updated_at: string;
}

interface Message {
  id: number;
  sender_type: 'user' | 'admin';
  sender_name: string;
  body: string;
  attachment_file_id: string | null;
  original_name: string | null;
  created_at: string;
}

export function TicketsPage() {
  const { push } = useToast();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [view, setView] = useState<'list' | 'new' | 'detail'>('list');
  const [activeTicket, setActiveTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);

  const [subject, setSubject] = useState('');
  const [department, setDepartment] = useState('support');
  const [priority, setPriority] = useState('normal');
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const loadList = () => apiFetch<{ tickets: Ticket[] }>('/api/tickets').then((r) => setTickets(r.tickets)).catch(() => {});
  useEffect(() => { loadList(); }, []);

  const openTicket = async (id: number) => {
    const res = await apiFetch<{ ticket: Ticket; messages: Message[] }>(`/api/tickets/${id}`);
    setActiveTicket(res.ticket);
    setMessages(res.messages);
    setView('detail');
  };

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('subject', subject);
      fd.append('department', department);
      fd.append('priority', priority);
      fd.append('body', body);
      if (file) fd.append('attachment', file);
      const res = await apiFetch<{ ticket: Ticket }>('/api/tickets', { method: 'POST', body: fd });
      push('success', 'تیکت شما با موفقیت ثبت شد.');
      setSubject(''); setBody(''); setFile(null);
      await loadList();
      await openTicket(res.ticket.id);
    } catch (e2) {
      push('error', e2 instanceof ApiError ? e2.message : 'خطا در ثبت تیکت.');
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !body.trim()) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('body', body);
      if (file) fd.append('attachment', file);
      await apiFetch(`/api/tickets/${activeTicket.id}/messages`, { method: 'POST', body: fd });
      setBody(''); setFile(null);
      await openTicket(activeTicket.id);
      loadList();
    } catch (e2) {
      push('error', e2 instanceof ApiError ? e2.message : 'خطا در ارسال پاسخ.');
    } finally {
      setBusy(false);
    }
  };

  const closeTicket = async () => {
    if (!activeTicket) return;
    await apiFetch(`/api/tickets/${activeTicket.id}/close`, { method: 'POST' });
    push('info', 'تیکت بسته شد.');
    await openTicket(activeTicket.id);
    loadList();
  };

  return (
    <DashboardShell title="تیکت پشتیبانی">
      {view === 'list' && (
        <>
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="text-2xl font-black text-slate-950">تیکت‌های پشتیبانی</h1>
              <p className="text-sm text-slate-600 mt-1">سوالات فنی، مالی و پیگیری احراز هویت را از اینجا ارسال کنید.</p>
            </div>
            <button onClick={() => setView('new')} className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-2.5 text-sm font-extrabold cursor-pointer">
              <Plus className="h-4 w-4" /> تیکت جدید
            </button>
          </div>

          {!tickets.length ? (
            <div className="rounded-3xl bg-white border border-slate-200 p-12 text-center">
              <LifeBuoy className="h-10 w-10 text-slate-300 mx-auto mb-3" />
              <div className="text-sm font-bold text-slate-700">هنوز تیکتی ارسال نکرده‌اید.</div>
            </div>
          ) : (
            <div className="space-y-3">
              {tickets.map((t) => {
                const st = TICKET_STATUS_LABELS[t.status] || TICKET_STATUS_LABELS.open;
                return (
                  <button
                    key={t.id}
                    onClick={() => openTicket(t.id)}
                    className="w-full text-right rounded-2xl bg-white border border-slate-200 hover:border-emerald-400 p-5 flex items-center justify-between gap-4 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-slate-950 truncate">{t.subject}</span>
                        <span className="text-[11px] font-mono text-slate-400 ltr">{t.ticket_code}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        {DEPT_LABELS[t.department] || t.department} • آخرین بروزرسانی: {formatJalali(t.updated_at)}
                      </div>
                    </div>
                    <span className={`text-xs font-bold px-3 py-1 rounded-lg border shrink-0 ${st.tone}`}>{st.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {view === 'new' && (
        <div className="max-w-2xl mx-auto">
          <button onClick={() => setView('list')} className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 mb-4 cursor-pointer">
            <ArrowRight className="h-3.5 w-3.5" /> بازگشت به لیست تیکت‌ها
          </button>
          <form onSubmit={createTicket} className="rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 space-y-4">
            <h1 className="text-xl font-black text-slate-950">ارسال تیکت جدید</h1>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">موضوع تیکت *</label>
              <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="مثلاً: راهنمایی اتصال به VPS ویندوز" className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none px-4 py-3 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">دپارتمان</label>
                <select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white">
                  <option value="support">پشتیبانی فنی</option>
                  <option value="sales">فروش و مشاوره</option>
                  <option value="billing">مالی و کیف پول</option>
                  <option value="kyc">احراز هویت</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">اولویت</label>
                <select value={priority} onChange={(e) => setPriority(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white">
                  <option value="low">عادی / کم</option>
                  <option value="normal">متوسط</option>
                  <option value="high">فوری</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">شرح پیام *</label>
              <textarea required rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="توضیحات خود را بنویسید..." className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 outline-none p-4 text-sm" />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer">
              <Paperclip className="h-4 w-4" />
              <span>{file ? file.name : 'پیوست فایل یا اسکرین‌شات (اختیاری)'}</span>
              <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </label>
            <button type="submit" disabled={busy} className="w-full rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-3.5 text-sm font-extrabold cursor-pointer">
              {busy ? 'در حال ارسال...' : 'ثبت و ارسال تیکت'}
            </button>
          </form>
        </div>
      )}

      {view === 'detail' && activeTicket && (
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center justify-between gap-3 mb-4">
            <button onClick={() => setView('list')} className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 cursor-pointer">
              <ArrowRight className="h-3.5 w-3.5" /> بازگشت به لیست
            </button>
            {activeTicket.status !== 'closed' && (
              <button onClick={closeTicket} className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline cursor-pointer">
                <XCircle className="h-3.5 w-3.5" /> بستن تیکت
              </button>
            )}
          </div>
          <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-black text-slate-950">{activeTicket.subject}</h1>
                <div className="text-xs text-slate-500">{activeTicket.ticket_code} • {DEPT_LABELS[activeTicket.department]}</div>
              </div>
              <span className={`text-xs font-bold px-3 py-1 rounded-lg border ${(TICKET_STATUS_LABELS[activeTicket.status] || TICKET_STATUS_LABELS.open).tone}`}>
                {(TICKET_STATUS_LABELS[activeTicket.status] || TICKET_STATUS_LABELS.open).label}
              </span>
            </div>

            <div className="p-6 space-y-4 max-h-[500px] overflow-y-auto">
              {messages.map((m) => (
                <div key={m.id} className={`flex flex-col ${m.sender_type === 'user' ? 'items-start' : 'items-end'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.sender_type === 'user'
                      ? 'bg-slate-100 text-slate-900 rounded-tr-sm'
                      : 'bg-emerald-600 text-white rounded-tl-sm'
                  }`}>
                    <div className={`text-[11px] font-bold mb-1 ${m.sender_type === 'user' ? 'text-slate-500' : 'text-emerald-100'}`}>
                      {m.sender_name} • {formatJalali(m.created_at)}
                    </div>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                    {m.attachment_file_id && (
                      <a href={`/api/files/${m.attachment_file_id}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs underline">
                        <Paperclip className="h-3.5 w-3.5" /> {m.original_name || 'مشاهده پیوست'}
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {activeTicket.status !== 'closed' && (
              <form onSubmit={sendReply} className="p-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row gap-2.5">
                <input
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="پاسخ خود را بنویسید..."
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-emerald-500"
                />
                <button type="submit" disabled={busy || !body.trim()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-emerald-600 text-white px-5 py-3 text-sm font-bold cursor-pointer disabled:opacity-50">
                  <Send className="h-4 w-4" /> ارسال
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
