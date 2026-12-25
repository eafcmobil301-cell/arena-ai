let adminCsrf: string | null = null;
export function setAdminCsrf(token: string | null) {
  adminCsrf = token;
}

export class AdminApiError extends Error {
  status: number;
  constructor(msg: string, status: number) {
    super(msg);
    this.status = status;
  }
}

export async function adminFetch<T = unknown>(
  url: string,
  opts: RequestInit & { json?: unknown } = {}
): Promise<T> {
  const { json, headers, body, ...rest } = opts;
  const h = new Headers(headers || {});
  let finalBody = body;
  if (json !== undefined) {
    h.set('Content-Type', 'application/json');
    finalBody = JSON.stringify(json);
  }
  const method = (rest.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && adminCsrf) {
    h.set('X-CSRF-Token', adminCsrf);
  }
  const res = await fetch(url, { ...rest, method, headers: h, body: finalBody, credentials: 'include' });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!res.ok) throw new AdminApiError(String(data.message || 'خطا در سرور'), res.status);
  return data as T;
}
