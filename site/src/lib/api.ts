export interface VpsPlan {
  id: number;
  slug: string;
  name: string;
  badge: string;
  description: string;
  location: string;
  location_code: string;
  network_stack: string;
  ram_mb: number;
  vcpu: number;
  ssd_gb: number;
  transfer_tb: number;
  price_toman: number;
  competitor_price_toman: number;
  competitor_note: string;
  windows_supported: number;
  windows_extra_toman: number;
  is_popular: number;
  is_active: number;
  sort_order: number;
}

export interface OsImage {
  id: number;
  slug: string;
  name: string;
  family: 'linux' | 'windows';
  version: string;
  min_ram_mb: number;
}

export interface FaqItem {
  id: number;
  question: string;
  answer: string;
  category: string;
}

export interface BlogPost {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  content_html?: string;
  meta_title?: string;
  meta_description?: string;
  keywords?: string;
  reading_minutes: number;
  published_at: string;
}

export interface PublicSettings {
  brand_name: string;
  brand_name_en: string;
  domain: string;
  tagline: string;
  seo_title: string;
  seo_description: string;
  seo_keywords: string;
  seo_ga_id?: string;
  announcement_enabled: string;
  announcement_text: string;
  maintenance_mode: string;
  maintenance_message?: string;
  registration_enabled?: string;
  kyc_required_for_purchase?: string;
  national_code_strict?: string;
  support_telegram: string;
  support_whatsapp: string;
  support_instagram?: string;
  support_phone: string;
  support_email: string;
  support_hours: string;
  discount_3m: string;
  discount_6m: string;
  discount_12m: string;
  min_deposit: string;
  max_deposit: string;
  google_demo_enabled: string;
  google_configured: boolean;
}

export interface User {
  id: number;
  email: string;
  display_name: string;
  avatar_url: string;
  profile_completed: boolean;
  wallet_balance: number;
  kyc_status: 'not_submitted' | 'pending' | 'approved' | 'rejected';
  is_banned: boolean;
  ban_reason: string;
  has_google: boolean;
  last_login_at?: string;
  created_at?: string;
}

let csrfToken: string | null = null;
export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

export class ApiError extends Error {
  status: number;
  code: string;
  data: Record<string, unknown>;
  constructor(message: string, status: number, code = 'ERROR', data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<T> {
  const { json, headers, body, ...rest } = options;
  const h = new Headers(headers || {});
  let finalBody = body;
  if (json !== undefined) {
    h.set('Content-Type', 'application/json');
    finalBody = JSON.stringify(json);
  }
  const method = (rest.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    h.set('X-CSRF-Token', csrfToken);
  }
  const res = await fetch(path, {
    ...rest,
    method,
    headers: h,
    body: finalBody,
    credentials: 'include',
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    throw new ApiError(
      String(data.message || 'خطا در ارتباط با سرور. لطفاً دوباره تلاش کنید.'),
      res.status,
      String(data.error || 'ERROR'),
      data
    );
  }
  return data as T;
}
