import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Percent, X, Copy } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';
import { fmtRam, fmtToman } from '../lib/format';

interface Plan {
  id?: number;
  slug: string;
  name: string;
  badge: string;
  description: string;
  location: string;
  ram_mb: number;
  vcpu: number;
  ssd_gb: number;
  transfer_tb: number;
  price_toman: number;
  competitor_price_toman: number;
  competitor_note: string;
  windows_supported: number | boolean;
  windows_extra_toman: number;
  is_popular: number | boolean;
  is_active: number | boolean;
  sort_order: number;
}

interface OsItem {
  id?: number;
  slug: string;
  name: string;
  family: 'linux' | 'windows';
  version: string;
  min_ram_mb: number;
  is_active: number | boolean;
  sort_order: number;
}

const EMPTY_PLAN: Plan = {
  slug: '', name: '', badge: '', description: '', location: 'آمریکا — اوهایو (US-East)',
  ram_mb: 2048, vcpu: 2, ssd_gb: 60, transfer_tb: 3,
  price_toman: 3800000, competitor_price_toman: 7600000, competitor_note: '',
  windows_supported: true, windows_extra_toman: 0, is_popular: false, is_active: true, sort_order: 10,
};

export function PlansAdminPage({ notify }: { notify: (t: string, ok?: boolean) => void }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [osList, setOsList] = useState<OsItem[]>([]);
  const [editPlan, setEditPlan] = useState<Plan | null>(null);
  const [pct, setPct] = useState('');
  const [newOs, setNewOs] = useState({ name: '', family: 'linux' as 'linux' | 'windows', version: '', min_ram_mb: 512 });

  const load = () => {
    adminFetch<{ plans: Plan[]; os_images: OsItem[] }>('/api/admin/plans').then((r) => {
      setPlans(r.plans);
      setOsList(r.os_images);
    }).catch(() => {});
  };
  useEffect(load, []);

  const savePlan = async () => {
    if (!editPlan) return;
    try {
      if (editPlan.id) await adminFetch(`/api/admin/plans/${editPlan.id}`, { method: 'PUT', json: editPlan });
      else await adminFetch('/api/admin/plans', { method: 'POST', json: editPlan });
      notify('پلن ذخیره شد و بلافاصله روی سایت اصلی اعمال گردید.');
      setEditPlan(null);
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const delPlan = async (id: number) => {
    if (!confirm('این پلن حذف شود؟')) return;
    await adminFetch(`/api/admin/plans/${id}`, { method: 'DELETE' });
    notify('پلن حذف شد.');
    load();
  };

  const bulkAdjust = async () => {
    const num = Number(pct);
    if (!num) return;
    if (!confirm(`قیمت همه پلن‌ها ${num > 0 ? '+' : ''}${num}٪ تغییر کند؟`)) return;
    try {
      await adminFetch('/api/admin/plans/bulk-adjust', { method: 'POST', json: { percent: num } });
      notify('قیمت همه پلن‌ها به‌صورت گروهی بروزرسانی شد.');
      setPct('');
      load();
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const addOs = async () => {
    if (!newOs.name.trim()) return;
    await adminFetch('/api/admin/os', { method: 'POST', json: newOs });
    setNewOs({ name: '', family: 'linux', version: '', min_ram_mb: 512 });
    notify('سیستم‌عامل اضافه شد.');
    load();
  };

  const toggleOs = async (o: OsItem) => {
    await adminFetch(`/api/admin/os/${o.id}`, { method: 'PUT', json: { ...o, is_active: !o.is_active } });
    load();
  };

  const delOs = async (o: OsItem) => {
    if (!o.id || !confirm(`سیستم‌عامل «${o.name}» حذف شود؟`)) return;
    await adminFetch(`/api/admin/os/${o.id}`, { method: 'DELETE' });
    notify('سیستم‌عامل حذف شد.');
    load();
  };

  const duplicatePlan = (p: Plan) => {
    setEditPlan({
      ...p,
      id: undefined,
      slug: `${p.slug}-copy`,
      name: `${p.name} (کپی)`,
      is_popular: false,
      windows_supported: Boolean(p.windows_supported),
      is_active: true,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">مدیریت تعرفه‌ها و سیستم‌عامل‌ها</h1>
          <p className="text-xs text-slate-500 mt-1">هر تغییری بلافاصله روی سایت اصلی و اسکیمای سئو اعمال می‌شود. در صورت نیاز می‌توانید مازاد قیمت ویندوز را برای هر پلن تنظیم کنید.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1">
            <input type="number" value={pct} onChange={(e) => setPct(e.target.value)} placeholder="مثلاً 10 یا -5" className="w-28 px-2.5 py-1.5 text-xs outline-none ltr text-left" />
            <button onClick={bulkAdjust} className="inline-flex items-center gap-1 rounded-lg bg-slate-800 text-white px-3 py-1.5 text-xs font-bold cursor-pointer">
              <Percent className="h-3.5 w-3.5" /> تغییر گروهی
            </button>
          </div>
          <button onClick={() => setEditPlan({ ...EMPTY_PLAN })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2.5 text-xs font-extrabold cursor-pointer">
            <Plus className="h-4 w-4" /> پلن جدید
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-bold">پلن</th>
              <th className="px-4 py-3 font-bold">مشخصات</th>
              <th className="px-4 py-3 font-bold">قیمت ما (تومان)</th>
              <th className="px-4 py-3 font-bold">قیمت قبل از تخفیف</th>
              <th className="px-4 py-3 font-bold">ویندوز</th>
              <th className="px-4 py-3 font-bold">وضعیت</th>
              <th className="px-4 py-3 font-bold">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {plans.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3">
                  <div className="font-extrabold text-slate-950">{p.name} {p.is_popular ? <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">پرفروش</span> : null}</div>
                  <div className="text-slate-400 ltr text-right">{p.slug}</div>
                </td>
                <td className="px-4 py-3 ltr text-right font-mono">{fmtRam(p.ram_mb)} / {p.vcpu}vCPU / {p.ssd_gb}GB / {p.transfer_tb}TB</td>
                <td className="px-4 py-3 font-black text-emerald-700 tabular-nums">{fmtToman(p.price_toman)}</td>
                <td className="px-4 py-3 text-slate-500 tabular-nums">{fmtToman(p.competitor_price_toman)}</td>
                <td className="px-4 py-3">{p.windows_supported ? `بله${Number(p.windows_extra_toman) ? ' (+' + fmtToman(p.windows_extra_toman) + ')' : ''}` : 'فقط لینوکس'}</td>
                <td className="px-4 py-3">{p.is_active ? <span className="text-emerald-700 font-bold">فعال</span> : <span className="text-slate-400">غیرفعال</span>}</td>
                <td className="px-4 py-3 flex items-center gap-1.5">
                  <button onClick={() => setEditPlan({ ...p, windows_supported: Boolean(p.windows_supported), is_popular: Boolean(p.is_popular), is_active: Boolean(p.is_active) })} title="ویرایش" className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"><Pencil className="h-3.5 w-3.5" /></button>
                  <button onClick={() => duplicatePlan(p)} title="کپی / تکثیر پلن" className="p-1.5 rounded-lg border border-slate-200 hover:bg-sky-50 text-sky-700 cursor-pointer"><Copy className="h-3.5 w-3.5" /></button>
                  <button onClick={() => p.id && delPlan(p.id)} title="حذف" className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* OS Images */}
      <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
        <h2 className="text-sm font-extrabold text-slate-900">سیستم‌عامل‌های قابل نصب (لینوکس و ویندوز)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {osList.map((o) => (
            <div key={o.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs">
              <div>
                <div className="font-bold ltr text-right">{o.name}</div>
                <div className="text-slate-400">{o.family === 'windows' ? 'ویندوز' : 'لینوکس'} • حداقل رم: {fmtRam(o.min_ram_mb)}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button onClick={() => toggleOs(o)} className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${o.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                  {o.is_active ? 'فعال' : 'غیرفعال'}
                </button>
                <button onClick={() => delOs(o)} title="حذف OS" className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3 w-3" /></button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100">
          <input value={newOs.name} onChange={(e) => setNewOs({ ...newOs, name: e.target.value })} placeholder="نام سیستم‌عامل (مثلاً Ubuntu 25.04)" className="flex-1 min-w-[180px] rounded-xl border border-slate-300 px-3 py-2 text-xs ltr text-left" />
          <select value={newOs.family} onChange={(e) => setNewOs({ ...newOs, family: e.target.value as 'linux' | 'windows' })} className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white">
            <option value="linux">لینوکس</option>
            <option value="windows">ویندوز</option>
          </select>
          <input type="number" value={newOs.min_ram_mb} onChange={(e) => setNewOs({ ...newOs, min_ram_mb: Number(e.target.value) })} placeholder="حداقل رم MB" className="w-28 rounded-xl border border-slate-300 px-3 py-2 text-xs ltr" />
          <button onClick={addOs} className="rounded-xl bg-slate-900 text-white px-4 py-2 text-xs font-bold cursor-pointer">افزودن OS</button>
        </div>
      </div>

      {editPlan && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" onClick={() => setEditPlan(null)}>
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-black">{editPlan.id ? `ویرایش ${editPlan.name}` : 'ایجاد پلن جدید'}</h2>
              <button onClick={() => setEditPlan(null)} className="cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><label className="font-bold block mb-1">نام پلن</label><input value={editPlan.name} onChange={(e) => setEditPlan({ ...editPlan, name: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
              <div><label className="font-bold block mb-1">برچسب (Badge)</label><input value={editPlan.badge} onChange={(e) => setEditPlan({ ...editPlan, badge: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
              <div><label className="font-bold block mb-1">رم (MB)</label><input type="number" value={editPlan.ram_mb} onChange={(e) => setEditPlan({ ...editPlan, ram_mb: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">تعداد vCPU</label><input type="number" value={editPlan.vcpu} onChange={(e) => setEditPlan({ ...editPlan, vcpu: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">فضای SSD (GB)</label><input type="number" value={editPlan.ssd_gb} onChange={(e) => setEditPlan({ ...editPlan, ssd_gb: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">ترافیک (TB)</label><input type="number" value={editPlan.transfer_tb} onChange={(e) => setEditPlan({ ...editPlan, transfer_tb: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">قیمت ماهانه ما (تومان)</label><input type="number" value={editPlan.price_toman} onChange={(e) => setEditPlan({ ...editPlan, price_toman: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">قیمت قبل از تخفیف (تومان)</label><input type="number" value={editPlan.competitor_price_toman} onChange={(e) => setEditPlan({ ...editPlan, competitor_price_toman: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">مازاد ویندوز (تومان/ماه)</label><input type="number" value={editPlan.windows_extra_toman} onChange={(e) => setEditPlan({ ...editPlan, windows_extra_toman: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div><label className="font-bold block mb-1">ترتیب نمایش</label><input type="number" value={editPlan.sort_order} onChange={(e) => setEditPlan({ ...editPlan, sort_order: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr" /></div>
              <div className="col-span-2"><label className="font-bold block mb-1">لوکیشن</label><input value={editPlan.location} onChange={(e) => setEditPlan({ ...editPlan, location: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
              <div className="col-span-2"><label className="font-bold block mb-1">توضیح کوتاه</label><input value={editPlan.description} onChange={(e) => setEditPlan({ ...editPlan, description: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
            </div>
            <div className="flex flex-wrap gap-4 text-xs font-bold">
              <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={Boolean(editPlan.windows_supported)} onChange={(e) => setEditPlan({ ...editPlan, windows_supported: e.target.checked })} /> پشتیبانی از ویندوز</label>
              <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={Boolean(editPlan.is_popular)} onChange={(e) => setEditPlan({ ...editPlan, is_popular: e.target.checked })} /> پلن پرفروش (هایلایت)</label>
              <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={Boolean(editPlan.is_active)} onChange={(e) => setEditPlan({ ...editPlan, is_active: e.target.checked })} /> فعال روی سایت</label>
            </div>
            <button onClick={savePlan} className="w-full rounded-xl bg-emerald-600 text-white py-3 text-sm font-extrabold cursor-pointer">ذخیره پلن</button>
          </div>
        </div>
      )}
    </div>
  );
}
