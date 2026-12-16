const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toFa(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return '';
  return String(input).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

export function toAsciiDigits(input = ''): string {
  return String(input)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function formatToman(amount: number | string | null | undefined): string {
  const n = Math.round(Number(amount) || 0);
  return new Intl.NumberFormat('fa-IR').format(n);
}

export function formatRam(mb: number): string {
  if (mb >= 1024) return `${toFa(mb / 1024)} گیگابایت`;
  return `${toFa(mb)} مگابایت`;
}

export function formatRamShort(mb: number): string {
  return mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`;
}

export function formatJalali(dateStr?: string | null, withTime = true): string {
  if (!dateStr) return '—';
  const normalized = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return toFa(dateStr);
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(d);
  } catch {
    return toFa(dateStr);
  }
}

export function formatCardNumber(raw = ''): string {
  const digits = toAsciiDigits(raw).replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1-');
}

export function isValidIranNationalCode(raw: string): boolean {
  const code = toAsciiDigits(raw).replace(/\D/g, '');
  if (!/^\d{10}$/.test(code) || /^(\d)\1{9}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(code[i]) * (10 - i);
  const rem = sum % 11;
  const check = Number(code[9]);
  return rem < 2 ? check === rem : check === 11 - rem;
}

export function isValidIranMobile(raw: string): boolean {
  return /^09\d{9}$/.test(toAsciiDigits(raw).replace(/\D/g, ''));
}

export const KYC_LABELS: Record<string, { label: string; tone: string }> = {
  not_submitted: { label: 'انجام نشده', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  pending: { label: 'در انتظار تأیید', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  approved: { label: 'تأیید شده', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  rejected: { label: 'رد شده (نیاز به اصلاح)', tone: 'bg-rose-50 text-rose-800 border-rose-200' },
};

export const ORDER_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'در صف راه‌اندازی', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  active: { label: 'فعال و آماده', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  suspended: { label: 'معلق شده', tone: 'bg-rose-50 text-rose-800 border-rose-200' },
  cancelled: { label: 'لغو شده', tone: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const DEPOSIT_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'در انتظار بررسی رسید', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  approved: { label: 'تأیید و شارژ شد', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  rejected: { label: 'رد شده', tone: 'bg-rose-50 text-rose-800 border-rose-200' },
};

export const TICKET_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  open: { label: 'باز', tone: 'bg-sky-50 text-sky-800 border-sky-200' },
  customer_reply: { label: 'پاسخ شما ارسال شد', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  answered: { label: 'پاسخ داده شد', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  closed: { label: 'بسته شده', tone: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const DEPT_LABELS: Record<string, string> = {
  support: 'پشتیبانی فنی',
  sales: 'فروش و مشاوره',
  billing: 'مالی و کیف پول',
  kyc: 'احراز هویت',
};
