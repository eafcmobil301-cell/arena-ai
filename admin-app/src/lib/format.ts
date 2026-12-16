const FA = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
export const toFa = (v: string | number | null | undefined) => String(v ?? '').replace(/\d/g, (d) => FA[Number(d)]);
export const fmtToman = (n: number | string | null | undefined) => new Intl.NumberFormat('fa-IR').format(Math.round(Number(n) || 0));
export const fmtRam = (mb: number) => (mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`);

export function fmtDate(s?: string | null, withTime = true) {
  if (!s) return '—';
  const norm = s.includes('T') ? s : s.replace(' ', 'T') + 'Z';
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return toFa(s);
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(d);
  } catch {
    return toFa(s);
  }
}

export const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  pending: { label: 'در انتظار', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  approved: { label: 'تأیید شده', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  rejected: { label: 'رد شده', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  not_submitted: { label: 'ثبت نشده', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  active: { label: 'فعال', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  suspended: { label: 'معلق', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  cancelled: { label: 'لغو شده', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  open: { label: 'باز', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  customer_reply: { label: 'پاسخ مشتری', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  answered: { label: 'پاسخ داده شد', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  closed: { label: 'بسته', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};
