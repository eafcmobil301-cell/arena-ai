import { useEffect, useState } from 'react';
import { Tag, Plus, Trash2, Copy, X, Sparkles } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtDate, fmtToman, toFa } from '../lib/format';

interface Coupon {
  id?: number;
  code: string;
  type: 'percent' | 'fixed';
  value: number;
  min_order_toman: number;
  max_discount_toman: number;
  max_uses: number;
  used_count?: number;
  expires_at: string;
  note: string;
  is_active: boolean | number;
  created_at?: string;
}

const EMPTY: Coupon = {
  code: '', type: 'percent', value: 15, min_order_toman: 0, max_discount_toman: 0,
  max_uses: 0, expires_at: '', note: '', is_active: true,
};

export function CouponsPage({ notify }: { notify: (t: string, ok?: boolean) => void }) {
  const [rows, setRows] = useState<Coupon[]>([]);
  const [form, setForm] = useState<Coupon | null>(null);

  const load = () => {
    adminFetch<{ coupons: Coupon[] }>('/api/admin/coupons').then((r) => setRows(r.coupons)).catch(() => {});
  };
  useEffect(load, []);

  const genCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = 'ABRIN-';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    if (form) setForm({ ...form, code: out });
  };

  const save = async () => {
    if (!form) return;
    try {
      await adminFetch('/api/admin/coupons', { method: 'POST', json: form });
      notify('کد تخفیف ایجاد شد و بلافاصله در صفحه خرید VPS قابل استفاده است.');
      setForm(null);
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const toggle = async (c: Coupon) => {
    await adminFetch(`/api/admin/coupons/${c.id}`, { method: 'PUT', json: { ...c, is_active: !c.is_active } });
    notify(c.is_active ? 'کد غیرفعال شد.' : 'کد فعال شد.');
    load();
  };

  const del = async (id: number) => {
    if (!confirm('این کد تخفیف حذف شود؟')) return;
    await adminFetch(`/api/admin/coupons/${id}`, { method: 'DELETE' });
    notify('کد تخفیف حذف شد.');
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950 flex items-center gap-2"><Tag className="h-6 w-6 text-emerald-600" /> کدهای تخفیف و کمپین</h1>
          <p className="text-xs text-slate-500 mt-1">ساخت کد تخفیف درصدی یا مبلغ ثابت با سقف استفاده، حداقل سفارش و تاریخ انقضا.</p>
        </div>
        <button onClick={() => setForm({ ...EMPTY })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-extrabold cursor-pointer">
          <Plus className="h-4 w-4" /> کد تخفیف جدید
        </button>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-bold">کد</th>
              <th className="px-4 py-3 font-bold">مقدار تخفیف</th>
              <th className="px-4 py-3 font-bold">حداقل سفارش / سقف</th>
              <th className="px-4 py-3 font-bold">تعداد استفاده</th>
              <th className="px-4 py-3 font-bold">انقضا</th>
              <th className="px-4 py-3 font-bold">توضیح</th>
              <th className="px-4 py-3 font-bold">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!rows.length && <tr><td colSpan={7} className="py-10 text-center text-slate-400">هنوز کد تخفیفی ساخته نشده است.</td></tr>}
            {rows.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3">
                  <button
                    onClick={() => { navigator.clipboard?.writeText(c.code); notify(`کد ${c.code} کپی شد.`); }}
                    className="inline-flex items-center gap-1.5 font-mono font-black text-sm bg-slate-100 hover:bg-emerald-100 px-2.5 py-1 rounded-lg ltr cursor-pointer"
                  >
                    {c.code} <Copy className="h-3 w-3 text-slate-500" />
                  </button>
                </td>
                <td className="px-4 py-3 font-black text-emerald-700">
                  {c.type === 'percent' ? `${toFa(c.value)}٪` : `${fmtToman(c.value)} تومان`}
                </td>
                <td className="px-4 py-3 text-slate-600 tabular-nums">
                  {c.min_order_toman > 0 ? `حداقل ${fmtToman(c.min_order_toman)}` : 'بدون حداقل'}
                  {c.max_discount_toman > 0 ? ` • سقف ${fmtToman(c.max_discount_toman)}` : ''}
                </td>
                <td className="px-4 py-3 font-bold tabular-nums">
                  {toFa(c.used_count || 0)} / {c.max_uses > 0 ? toFa(c.max_uses) : 'نامحدود'}
                </td>
                <td className="px-4 py-3 text-slate-500">{c.expires_at ? fmtDate(c.expires_at, false) : 'بدون انقضا'}</td>
                <td className="px-4 py-3 text-slate-500">{c.note || '—'}</td>
                <td className="px-4 py-3 flex items-center gap-2">
                  <button onClick={() => toggle(c)} className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${c.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                    {c.is_active ? 'فعال' : 'غیرفعال'}
                  </button>
                  <button onClick={() => c.id && del(c.id)} className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {form && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setForm(null)}>
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-black">ایجاد کد تخفیف جدید</h2>
              <button onClick={() => setForm(null)} className="cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="font-bold block mb-1">کد تخفیف (انگلیسی) *</label>
                <div className="flex gap-2">
                  <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="WELCOME20" className="flex-1 rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono font-bold" />
                  <button type="button" onClick={genCode} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-bold cursor-pointer"><Sparkles className="h-3.5 w-3.5" /> تصادفی</button>
                </div>
              </div>
              <div>
                <label className="font-bold block mb-1">نوع تخفیف</label>
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as 'percent' | 'fixed' })} className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white">
                  <option value="percent">درصدی (٪)</option>
                  <option value="fixed">مبلغ ثابت (تومان)</option>
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">{form.type === 'percent' ? 'درصد (۱ تا ۱۰۰)' : 'مبلغ تخفیف (تومان)'}</label>
                <input type="number" value={form.value} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" />
              </div>
              <div>
                <label className="font-bold block mb-1">حداقل سفارش (۰ = نامحدود)</label>
                <input type="number" value={form.min_order_toman} onChange={(e) => setForm({ ...form, min_order_toman: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" />
              </div>
              <div>
                <label className="font-bold block mb-1">سقف تخفیف (۰ = نامحدود)</label>
                <input type="number" value={form.max_discount_toman} onChange={(e) => setForm({ ...form, max_discount_toman: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" />
              </div>
              <div>
                <label className="font-bold block mb-1">حداکثر دفعات استفاده (۰ = نامحدود)</label>
                <input type="number" value={form.max_uses} onChange={(e) => setForm({ ...form, max_uses: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" />
              </div>
              <div>
                <label className="font-bold block mb-1">تاریخ انقضا (میلادی اختیاری)</label>
                <input type="date" value={form.expires_at} onChange={(e) => setForm({ ...form, expires_at: e.target.value ? e.target.value + ' 23:59:59' : '' })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" />
              </div>
              <div className="col-span-2">
                <label className="font-bold block mb-1">یادداشت داخلی (اختیاری)</label>
                <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="مثلاً کمپین افتتاحیه" className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <button onClick={save} className="w-full rounded-xl bg-emerald-600 text-white py-3 text-sm font-extrabold cursor-pointer">ذخیره کد تخفیف</button>
          </div>
        </div>
      )}
    </div>
  );
}
