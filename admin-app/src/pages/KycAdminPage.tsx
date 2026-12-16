import { useEffect, useState } from 'react';
import { Check, X, Eye } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, STATUS_BADGE } from '../lib/format';
import { ImageLightbox } from '../components/ImageLightbox';

interface KycRow {
  id: number;
  user_id: number;
  email: string;
  first_name: string;
  last_name: string;
  mobile: string;
  national_code: string;
  birth_date: string;
  doc_type: string;
  document_file_id: string;
  mime_type: string;
  status: string;
  admin_note: string;
  created_at: string;
}

export function KycAdminPage({ notify, onChanged }: { notify: (t: string, ok?: boolean) => void; onChanged: () => void }) {
  const [rows, setRows] = useState<KycRow[]>([]);
  const [filter, setFilter] = useState('all');
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [lb, setLb] = useState<{ url: string; title: string; mime?: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = () => {
    const qs = filter !== 'all' ? `?status=${filter}` : '';
    adminFetch<{ submissions: KycRow[] }>(`/api/admin/kyc${qs}`).then((r) => setRows(r.submissions)).catch(() => {});
  };
  useEffect(load, [filter]);

  const review = async (id: number, decision: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      await adminFetch(`/api/admin/kyc/${id}/review`, {
        method: 'POST',
        json: { decision, admin_note: notes[id] || '' },
      });
      notify(decision === 'approve' ? 'احراز هویت کاربر تأیید شد و خرید VPS برای او آزاد گردید.' : 'احراز هویت رد شد.');
      load();
      onChanged();
    } catch (e) {
      notify(e instanceof AdminApiError ? e.message : 'خطا', false);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">مدیریت احراز هویت (KYC)</h1>
          <p className="text-xs text-slate-500 mt-1">بررسی مدارک هویتی کاربران — تا پیش از تأیید شما، کاربر مجاز به خرید VPS نیست.</p>
        </div>
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold">
          {[['all', 'همه'], ['pending', 'در انتظار'], ['approved', 'تأییدشده'], ['rejected', 'ردشده']].map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)} className={`px-3 py-1.5 rounded-lg cursor-pointer ${filter === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {!rows.length && <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">درخواستی یافت نشد.</div>}
        {rows.map((k) => {
          const st = STATUS_BADGE[k.status] || STATUS_BADGE.pending;
          return (
            <div key={k.id} className="rounded-2xl bg-white border border-slate-200 p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              <div className="lg:col-span-2">
                <button
                  onClick={() => setLb({ url: `/api/admin/files/${k.document_file_id}`, title: `مدرک ${k.first_name} ${k.last_name}`, mime: k.mime_type })}
                  className="group relative w-full h-28 rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex items-center justify-center cursor-pointer"
                >
                  {k.mime_type === 'application/pdf' ? (
                    <span className="text-xs font-bold text-slate-600">PDF مدرک</span>
                  ) : (
                    <img src={`/api/admin/files/${k.document_file_id}`} alt="مدرک هویتی" className="w-full h-full object-cover" />
                  )}
                  <span className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1">
                    <Eye className="h-4 w-4" /> مشاهده مدرک
                  </span>
                </button>
              </div>

              <div className="lg:col-span-6 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-base font-black text-slate-950">{k.first_name} {k.last_name}</span>
                  <span className={`px-2.5 py-0.5 rounded-lg border font-bold ${st.cls}`}>{st.label}</span>
                  <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md">{k.doc_type === 'shenasnameh' ? 'شناسنامه' : 'کارت ملی'}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-slate-600">
                  <div>کد ملی: <strong className="ltr font-mono text-slate-900">{k.national_code}</strong></div>
                  <div>موبایل: <strong className="ltr font-mono text-slate-900">{k.mobile}</strong></div>
                  <div>تولد: <strong className="ltr text-slate-900">{k.birth_date}</strong></div>
                </div>
                <div className="text-slate-500">ایمیل: <span className="ltr">{k.email}</span> • ارسال: {fmtDate(k.created_at)}</div>
                {k.admin_note && <div className="bg-slate-50 border border-slate-100 rounded-lg px-3 py-1.5 text-slate-700">یادداشت: {k.admin_note}</div>}
              </div>

              <div className="lg:col-span-4 space-y-2">
                <input
                  value={notes[k.id] ?? k.admin_note ?? ''}
                  onChange={(e) => setNotes((p) => ({ ...p, [k.id]: e.target.value }))}
                  placeholder="یادداشت یا علت رد (مثلاً تصویر تار است)..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-emerald-500"
                />
                <div className="flex gap-2">
                  <button
                    disabled={busyId === k.id}
                    onClick={() => review(k.id, 'approve')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" /> تأیید هویت
                  </button>
                  <button
                    disabled={busyId === k.id}
                    onClick={() => review(k.id, 'reject')}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3.5 py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <X className="h-4 w-4" /> رد
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <ImageLightbox url={lb?.url || null} title={lb?.title} mime={lb?.mime} onClose={() => setLb(null)} />
    </div>
  );
}
