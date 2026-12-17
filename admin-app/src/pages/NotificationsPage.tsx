import { useEffect, useState } from 'react';
import { Bell, Send, Trash2, Users } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, toFa } from '../lib/format';

interface Notif {
  id: number;
  user_id: number | null;
  title: string;
  body: string;
  level: string;
  target_label: string;
  read_count: number;
  created_by: string;
  created_at: string;
}

interface SimpleUser { id: number; display_name: string; email: string; }

export function NotificationsPage({ notify }: { notify: (t: string, ok?: boolean) => void }) {
  const [rows, setRows] = useState<Notif[]>([]);
  const [users, setUsers] = useState<SimpleUser[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [level, setLevel] = useState('info');
  const [target, setTarget] = useState('');

  const load = () => {
    adminFetch<{ notifications: Notif[] }>('/api/admin/notifications').then((r) => setRows(r.notifications)).catch(() => {});
  };
  useEffect(() => {
    load();
    adminFetch<{ users: SimpleUser[] }>('/api/admin/users').then((r) => setUsers(r.users)).catch(() => {});
  }, []);

  const send = async () => {
    if (!title.trim() || !body.trim()) return notify('عنوان و متن اعلان را وارد کنید.', false);
    try {
      await adminFetch('/api/admin/notifications', {
        method: 'POST',
        json: { title, body, level, user_id: target ? Number(target) : null },
      });
      setTitle(''); setBody(''); setTarget('');
      notify('اعلان با موفقیت ارسال شد و در زنگوله پنل کاربری نمایش داده می‌شود.');
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const del = async (id: number) => {
    await adminFetch(`/api/admin/notifications/${id}`, { method: 'DELETE' });
    notify('اعلان حذف شد.');
    load();
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-black text-slate-950 flex items-center gap-2"><Bell className="h-6 w-6 text-emerald-600" /> اعلان‌ها و پیام همگانی</h1>
        <p className="text-xs text-slate-500 mt-1">ارسال اطلاعیه فوری به زنگوله داخل پنل کاربری همه کاربران یا یک کاربر مشخص.</p>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="font-bold block mb-1">گیرنده</label>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
              <option value="">همه کاربران (ارسال همگانی)</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.display_name || '—'} ({u.email})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-bold block mb-1">نوع اعلان</label>
            <select value={level} onChange={(e) => setLevel(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
              <option value="info">اطلاع‌رسانی</option>
              <option value="success">موفقیت / تبریک</option>
              <option value="promo">تخفیف / پیشنهاد ویژه</option>
              <option value="warning">هشدار مهم</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="font-bold block mb-1">عنوان اعلان *</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثلاً کد تخفیف ۲۰٪ ویژه تمدید سرورها" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5" />
          </div>
          <div className="sm:col-span-2">
            <label className="font-bold block mb-1">متن کامل پیام *</label>
            <textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="متن اطلاعیه..." className="w-full rounded-xl border border-slate-300 p-3.5" />
          </div>
        </div>
        <button onClick={send} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 text-sm font-extrabold cursor-pointer">
          <Send className="h-4 w-4" /> ارسال اعلان
        </button>
      </div>

      <div className="space-y-3">
        {!rows.length && <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-400">هنوز اعلانی ارسال نشده است.</div>}
        {rows.map((n) => (
          <div key={n.id} className="rounded-2xl bg-white border border-slate-200 p-4 flex items-start justify-between gap-4 text-xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-slate-950 text-sm">{n.title}</span>
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 text-slate-700 px-2 py-0.5 font-bold"><Users className="h-3 w-3" /> {n.target_label}</span>
                <span className="text-[11px] text-emerald-700 font-bold">خوانده‌شده: {toFa(n.read_count)} نفر</span>
              </div>
              <p className="text-slate-600 whitespace-pre-wrap leading-relaxed">{n.body}</p>
              <div className="text-[11px] text-slate-400">ارسال توسط {n.created_by} • {fmtDate(n.created_at)}</div>
            </div>
            <button onClick={() => del(n.id)} className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
