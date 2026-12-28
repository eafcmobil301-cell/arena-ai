/**
 * free-api-routes.mjs — درگاه APIهای رایگان (بدون کلید) برای محیط کاربری
 *
 * چرا این فایل هست؟
 *   محیط کاربری/پنل ابرین باید داده‌های زنده (نرخ دلار→تومان، موقعیت IP خریدار،
 *   وضعیت سرویس‌ها) را از APIهای رایگان بگیرد.چالش اصلی «رایگان بودن» نیست،
 *   «نمردن وقتی API طرف مقابل قطع/کند/مسدود است» است. پس این ماژول سه قانون دارد:
 *
 *   ۱. کش با TTL  → هر provider حداکثر یک بار در بازهٔ خودش فراخوانی می‌شود.
 *   ۲. stale-on-error → اگر fetch شکست، آخرین مقدار سالم برگردانده می‌شود
 *      (`source: "cache-stale"`)، و اگر هیچ‌بار سالم نبود، مقدار fallback (`source: "fallback"`).
 *   ۳. timeout سخت → هیچ درخواست بیرونی نمی‌تواند ریکوئست کاربر را بلوکه کند.
 *
 * روی هاست مقصد (unlimited313.site) همهٔ providerها باز هستند. داخل سندباکسِ
 * Arena فقط دامنه‌های allowlist (api.github.com، pypi.org، registry.npmjs.org)
 * پاسخ می‌دهند و بقیه `blocked` گزارش می‌شوند — دقیقاً همان چیزی که
 * GET /api/ext/health نشان می‌دهد، حدس نمی‌زند؛ اندازه می‌گیرد.
 *
 * هم‌قرارداد با php-backend: نسخهٔ PHP این منطق باید در php-backend/includes/
 * با همین مسیرها و همین پاسخ‌ها پیاده شود تا preview و production یکی بمانند.
 */

const DEFAULTS = {
  fetchTimeoutMs: 4500,
  cacheTtlMs: 5 * 60 * 1000,
};

// ── registry of free, no-key APIs ────────────────────────────────────────────
// auth: 'none' یعنی بدون کلید/ثبت‌نام. ttl: حداقل فاصلهٔ دو فراخوانی واقعی.
// fallback: مقداری که اگر هرگز وصل نشدیم استفاده می‌شود تا UI خالی نماند.
const PROVIDERS = {
  // نرخ ارز — github.com/fawazahmed0/exchange-api (۲٬۷۹۹★، بدون کلید، بدون سقف)
  rates: {
    label: 'نرخ ارز (USD→IRT)',
    auth: 'none',
    ttl: 10 * 60 * 1000,
    url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    parse: (j) => ({ usd_irr: j?.usd?.irr ?? null, updated_at: j?.date ?? null }),
    fallback: { usd_irr: null, updated_at: null },
    map: (r) => (r.usd_irr ? { ...r, usd_irt_toman: Math.round(r.usd_irr / 10) } : r),
  },
  // موقعیت بازدیدکننده — ipwho.is (بدون کلید)؛ برای کشورِ سفارش و سئوی محلی
  ipgeo: {
    label: 'جغرافیای IP',
    auth: 'none',
    ttl: 60 * 60 * 1000,
    url: (ctx) => (ctx?.ip ? `https://ipwho.is/${ctx.ip}` : 'https://ipwho.is/'),
    perRequestIp: true,
    parse: (j) => (j?.success === false ? null : {
      country: j?.country ?? null, country_code: j?.country_code ?? null,
      city: j?.city ?? null, isp: j?.connection?.isp ?? null,
    }),
    fallback: { country: null, country_code: null, city: null, isp: null },
  },
  // وضعیت سرویس/ریلیز از گیت‌هاب — این یکی از همه‌جا (حتی سندباکس) باز است
  github: {
    label: 'GitHub REST (وضعیت سرویس‌ها/ریلیزها)',
    auth: 'none',
    ttl: 60 * 1000,
    url: 'https://api.github.com/zen',
    parse: (t) => ({ zen: String(t).trim(), reachable: true }),
    fallback: { zen: null, reachable: false },
    text: true,
  },
  // بسته‌های npm — برای گزارش‌گیری وابستگی‌ها در پنل ادمین
  npm: {
    label: 'npm Registry (متادیتای بسته‌ها)',
    auth: 'none',
    ttl: 30 * 60 * 1000,
    url: 'https://registry.npmjs.org/express/latest',
    parse: (j) => ({ name: j?.name ?? null, version: j?.version ?? null, license: j?.license ?? null }),
    fallback: { name: null, version: null, license: null },
  },
};

const cache = new Map(); // key -> { value, at, expiresAt }
const stats = new Map(); // key -> { live, stale, fallback, errors, lastError, lastLiveAt }

function bump(key, bucket, err) {
  const s = stats.get(key) || { live: 0, stale: 0, fallback: 0, errors: 0, lastError: null, lastLiveAt: null };
  s[bucket] += 1;
  if (err) s.lastError = String(err).slice(0, 160);
  if (bucket === 'live') s.lastLiveAt = new Date().toISOString();
  stats.set(key, s);
}

// ── تشخیص نوع خطا: «چرا وصل نشد» مهم‌تر از «وصل نشد» است ──────────────────────
const TLS_CODES = new Set([
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_HAS_EXPIRED',
]);
const NET_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE']);

/**
 * @returns {{kind:string, hint:string, fix:string|null}}
 */
export function classifyError(err) {
  const msg = String(err?.message || err || '');
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return { kind: 'timeout', hint: 'پاسخ دیرتر از مهلت رسید (سنگینی/کندی سرویس طرف مقابل).', fix: null };
  }
  const code = String(err?.cause?.code || err?.code || '');
  if (TLS_CODES.has(code)) {
    return {
      kind: 'tls_intercepted',
      hint: 'ترافیک HTTPS توسط یک پروکسی بین‌بینی‌شده (MITM) امضا شده و ریشهٔ CA آن در Node شناخت نیست. این ویژگیِ محیط سندباکس است، نه هدف.',
      fix: 'NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/e2b-ca.crt',
    };
  }
  if (NET_CODES.has(code)) {
    return { kind: 'egress_blocked', hint: 'در این محیط به آن دامنه اجازهٔ خروجی داده نشده (allowlist). روی هاست واقعی باز است.', fix: null };
  }
  const http = msg.match(/^HTTP (\d{3})/);
  if (http) {
    const st = Number(http[1]);
    if (st === 429) return { kind: 'rate_limited', hint: 'سهمیه تمام شد؛ cache/stale وارد می‌شود.', fix: null };
    if (st >= 500) return { kind: 'upstream_down', hint: `سرویس مقصد خطای ${st} داد.`, fix: null };
    return { kind: 'http_error', hint: `پاسخ ${st} از مقصد.`, fix: null };
  }
  if (msg === 'parse_empty') return { kind: 'parse_empty', hint: 'ساختار پاسخ با انتظار ما نمی‌خواند (API عوض شده).', fix: null };
  return { kind: 'unknown', hint: msg.slice(0, 120), fix: null };
}

async function fetchWithTimeout(url, { timeoutMs, headers } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: ac.signal,
      headers: { 'user-agent': 'AbrinCloud-Panel/1.0', accept: 'application/json, text/plain', ...headers },
    });
  } finally {
    clearTimeout(t);
  }
}

/**
 * یک provider را با کش + fallback بخوان.
 * @returns {{key:string, ok:boolean, source:'live'|'cache'|'cache-stale'|'fallback', value:any, age_ms:number, error?:string}}
 */
async function callProvider(key, { force = false, ctx } = {}) {
  const p = PROVIDERS[key];
  if (!p) return { key, ok: false, source: 'fallback', value: null, age_ms: 0, error: 'unknown_provider' };

  const ttl = p.ttl ?? DEFAULTS.cacheTtlMs;
  const cached = cache.get(key);
  const isFresh = cached && Date.now() < cached.expiresAt;

  if (isFresh && !force) {
    bump(key, 'live');
    return { key, ok: cached.ok, source: 'cache', value: cached.value, age_ms: Date.now() - cached.at };
  }

  let url = typeof p.url === 'function' ? p.url(ctx || {}) : p.url;
  if (ctx?.ip && p.perRequestIp) url = `${url}${ctx.ip}`;

  try {
    const res = await fetchWithTimeout(url, { timeoutMs: p.timeoutMs ?? DEFAULTS.fetchTimeoutMs });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = p.text ? await res.text() : await res.json();
    const parsed = p.parse ? p.parse(raw) : raw;
    if (parsed === null || parsed === undefined) throw new Error('parse_empty');
    const value = p.map ? p.map(parsed) : parsed;
    cache.set(key, { value, at: Date.now(), expiresAt: Date.now() + ttl, ok: true });
    bump(key, 'live');
    return { key, ok: true, source: 'live', value, age_ms: 0 };
  } catch (err) {
    if (cached) { // آخرین مقدار سالم بهتر از هیچ است
      bump(key, 'stale', err);
      const cl = classifyError(err);
      return { key, ok: cached.ok, source: 'cache-stale', value: cached.value, age_ms: Date.now() - cached.at, error: String(err.message || err), error_kind: cl.kind, error_hint: cl.hint };
    }
    bump(key, 'fallback', err);
    const cl = classifyError(err);
    return {
      key, ok: false, source: 'fallback',
      value: { ...p.fallback, _reason: cl.kind },
      age_ms: 0, error: String(err.message || err),
      error_kind: cl.kind, error_hint: cl.hint, error_fix: cl.fix,
    };
  }
}

export function registerFreeApiRoutes(app, { requireAdmin } = {}) {
  // سلامت همهٔ providerها — تنها نقطه‌ای که «حدس» را به «اندازه» تبدیل می‌کند
  app.get('/api/ext/health', async (_req, res) => {
    const keys = Object.keys(PROVIDERS);
    const results = await Promise.all(keys.map((k) => callProvider(k, { force: true })));
    const byKey = Object.fromEntries(results.map((r) => [r.key, r]));
    res.json({
      ok: results.some((r) => r.source === 'live' || r.source === 'cache'),
      checked_at: new Date().toISOString(),
      providers: keys.map((k) => ({
        key: k,
        label: PROVIDERS[k].label,
        auth: PROVIDERS[k].auth,
        source: byKey[k].source,
        ok: byKey[k].ok,
        error_kind: byKey[k].error_kind ?? 'none',
        error_hint: byKey[k].error_hint ?? null,
        error_fix: byKey[k].error_fix ?? null,
        stats: stats.get(k) ?? null,
      })),
      environment: {
        node: process.version,
        extra_ca_cert: process.env.NODE_EXTRA_CA_CERTS || null,
        extra_ca_hint: process.env.NODE_EXTRA_CA_CERTS
          ? 'CA بین‌بینی‌شده اضافه شده؛ دامنه‌های allowlist از Node هم قابل‌دسترس‌اند.'
          : 'برای عبور Node از پروکسیِ سندباکس، NODE_EXTRA_CA_CERTS را ست کنید (وگرنه api.github.com با خطای UNABLE_TO_VERIFY_LEAF_SIGNATURE رد می‌شود).',
      },
      note: 'source=live یعنی همان لحظه جواب گرفتیم؛ cache-stale یعنی مقدار قبلی؛ fallback یعنی هرگز وصل نشد.',
    });
  });

  // نرخ ارز → برای قیمت‌گذاری خودکار پلن‌ها به تومان
  app.get('/api/ext/rates', async (req, res) => {
    const r = await callProvider('rates', { force: req.query.refresh === '1' });
    res.json({ ...r, cached_ttl_ms: PROVIDERS.rates.ttl });
  });

  // جغرافیای IP درخواست‌کننده (برای نمایش کشور در سفارش/لاگ)
  app.get('/api/ext/ipgeo', async (req, res) => {
    const ip = (req.query.ip || req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || '').replace(/^\s*/, '');
    const r = await callProvider('ipgeo', { force: req.query.refresh === '1', ctx: { ip: ip && !ip.startsWith('127.') && ip !== '::1' ? ip : '' } });
    res.json({ ...r, queried_ip: ip || 'self' });
  });

  // پراکسی GitHub: وضعیت سرویس‌ها/ریلیزها در پنل (بدون افشای توکل کاربر)
  app.get('/api/ext/github/:owner/:repo', async (req, res) => {
    const { owner, repo } = req.params;
    const kind = req.query.kind === 'releases' ? 'releases' : 'repo';
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${kind === 'releases' ? '/releases?per_page=3' : ''}`;
    try {
      const r = await fetchWithTimeout(url, { timeoutMs: 5000 });
      const j = await r.json();
      if (!r.ok) return res.status(r.status === 404 ? 404 : 502).json({ ok: false, error: `upstream HTTP ${r.status}`, detail: j?.message });
      return res.json({
        ok: true, source: 'live',
        data: kind === 'releases'
          ? (j || []).map((x) => ({ tag: x.tag_name, name: x.name, published_at: x.published_at, assets: (x.assets || []).length }))
          : { full_name: j.full_name, stars: j.stargazers_count, open_issues: j.open_issues_count, pushed_at: j.pushed_at },
      });
    } catch (err) {
      const cl = classifyError(err);
      return res.status(502).json({ ok: false, error: cl.kind, error_kind: cl.kind, detail: String(err.message || err), hint: cl.hint, fix: cl.fix });
    }
  });

  // کالیبراسیون قیمت: تبدیل خودکار قیمت دلاری پلن به تومان (fallback امن)
  app.get('/api/ext/price-calibration', async (_req, res) => {
    const r = await callProvider('rates');
    const toman = r.value?.usd_irt_toman ?? null;
    res.json({
      ok: Boolean(toman), source: r.source, usd_to_toman: toman,
      plans: toman ? Object.fromEntries(
        [['nano', 9], ['start', 13], ['core', 21], ['pro', 36]].map(([n, usd]) => [n, Math.round((usd * toman) / 1000) * 1000])
      ) : null,
      warning: toman ? null : 'نرخ زنده در دسترس نیست؛ قیمت‌های seed شده در دیتابیس دست‌نخورده می‌مانند.',
    });
  });

  // پاک‌سازی کش (فقط ادمین) — تا provider جدید را بدون ری‌استارت تست کنیم
  app.post('/api/ext/cache/flush', requireAdmin ?? ((_, next) => next()), (_req, res) => {
    cache.clear();
    res.json({ ok: true, cleared: true });
  });

  return { PROVIDERS, callProvider, cache, stats };
}
