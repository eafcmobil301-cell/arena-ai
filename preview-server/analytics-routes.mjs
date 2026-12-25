import crypto from 'node:crypto';

/**
 * Self-hosted visitor analytics for the preview server (parity with the PHP backend).
 * - POST /api/track/visit  → records one pageview (or a dwell-time update)
 * - GET  /api/admin/analytics → admin dashboard aggregation (perm: visits)
 * Bots, /api|/admin paths and asset requests are filtered. No raw IP is stored.
 */
const VISITOR_PEPPER = 'abrin-visitor-pepper-v1';
const UA = {
  bot: /bot|crawl|spider|slurp|bingpreview|yandex|baidu|duckduck|sogou|facebookexternalhit|semrush|ahrefs|mj12|petalbot|dotbot|headless|python-requests|python-urllib|curl\/|wget|axios|node-fetch|postman|okhttp|libwww|httpclient|java\/|go-http|favicon|monitor|uptime|pingdom|gtmetrix|lighthouse|preview/i,
  tablet: /iPad|Tablet|PlayBook|Silk/i,
  mobile: /Mobi|Android|iPhone|iPod|Opera Mini|IEMobile|BlackBerry|Windows Phone/i,
  edge: /edg\//i,
  opera: /opr\/|opera/i,
  chrome: /chrome/i,
  firefox: /firefox/i,
  safari: /safari/i,
  android: /android/i,
  ios: /iPhone|iPad|iPod|iOS/i,
  win: /windows/i,
  mac: /Mac OS X|Macintosh/i,
  linux: /linux|X11/i,
};
const SEARCH_ENGINES = [
  ['google.', 'گوگل'], ['bing.com', 'Bing'], ['duckduckgo', 'DuckDuckGo'], ['yandex', 'یاندکس'],
  ['yahoo.com', 'Yahoo'], ['ecosia', 'Ecosia'], ['startpage', 'Startpage'], ['ask.com', 'Ask'],
];
const SOCIALS = [
  ['instagram.com', 'اینستاگرام'], ['t.me', 'تلگرام'], ['telegram.me', 'تلگرام'], ['tdesktop', 'تلگرام'],
  ['aparat.com', 'آپارات'], ['youtube.com', 'یوتیوب'], ['youtu.be', 'یوتیوب'], ['twitter.com', 'توییتر (X)'],
  ['x.com', 'توییتر (X)'], ['t.co', 'توییتر (X)'], ['facebook.com', 'فیسبوک'], ['fb.com', 'فیسبوک'],
  ['linkedin.com', 'لینکدین'], ['pinterest', 'پینترست'], ['whatsapp', 'واتساپ'], ['wa.me', 'واتساپ'],
  ['reddit', 'ردیت'], ['virgool.io', 'ویرگول'],
];

function sha256(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function deviceInfo(ua) {
  const device = UA.tablet.test(ua) ? 'tablet' : UA.mobile.test(ua) ? 'mobile' : 'desktop';
  let browser = 'سایر';
  if (UA.edge.test(ua)) browser = 'Edge';
  else if (UA.opera.test(ua)) browser = 'Opera';
  else if (UA.chrome.test(ua)) browser = 'Chrome';
  else if (UA.firefox.test(ua)) browser = 'Firefox';
  else if (UA.safari.test(ua)) browser = 'Safari';
  let os = 'سایر';
  if (UA.android.test(ua)) os = 'Android';
  else if (UA.ios.test(ua)) os = 'iOS';
  else if (UA.win.test(ua)) os = 'Windows';
  else if (UA.mac.test(ua)) os = 'macOS';
  else if (UA.linux.test(ua)) os = 'Linux';
  return { device, browser, os };
}

function referrerInfo(ref, ownHost) {
  ref = String(ref || '').trim();
  if (!ref) return { referrer: '', source: 'ورود مستقیم', medium: 'direct' };
  let host = '';
  try {
    host = new URL(ref).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    host = String(ref).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  }
  host = host.replace(/\/$/, '');
  if (!host) return { referrer: '', source: 'ورود مستقیم', medium: 'direct' };
  if (host === ownHost || host.endsWith('.' + ownHost)) return { referrer: host, source: 'داخل سایت', medium: 'internal' };
  for (const [needle, name] of SEARCH_ENGINES) {
    if (host.includes(needle)) return { referrer: host, source: `جستجوی ${name}`, medium: 'organic_search' };
  }
  for (const [needle, name] of SOCIALS) {
    if (host.includes(needle)) return { referrer: host, source: `شبکه اجتماعی: ${name}`, medium: 'social' };
  }
  return { referrer: host, source: `سایت دیگر (${host})`, medium: 'referral' };
}

function pickUtm(key, body, ref) {
  let val = String(body?.[key] || '').trim();
  if (!val && ref) {
    try {
      val = String(new URL(ref).searchParams.get(key) || '').trim();
    } catch {}
  }
  return val.slice(0, 80);
}

export function registerAnalyticsRoutes(app, { db, requireAdmin, getAdminPermissions, logAudit }) {
  // Ensure the table exists on already-provisioned preview databases
  db.exec(`
    CREATE TABLE IF NOT EXISTS visit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL,
      visitor_hash TEXT NOT NULL,
      is_new_visitor INTEGER NOT NULL DEFAULT 0,
      user_id INTEGER,
      path TEXT NOT NULL DEFAULT '/',
      referrer TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'ورود مستقیم',
      medium TEXT NOT NULL DEFAULT 'direct',
      utm_source TEXT NOT NULL DEFAULT '',
      utm_medium TEXT NOT NULL DEFAULT '',
      utm_campaign TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL DEFAULT 'desktop',
      browser TEXT NOT NULL DEFAULT 'سایر',
      os TEXT NOT NULL DEFAULT 'سایر',
      language TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      dwell_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_visit_created ON visit_events (created_at);
    CREATE INDEX IF NOT EXISTS idx_visit_token ON visit_events (token);
  `);

  const isBot = (ua) => !String(ua || '').trim() || String(ua).length < 12 || UA.bot.test(String(ua));
  const skipPath = (p) =>
    /^\/(api|admin)(\/|$)/.test(p) ||
    /\.(js|css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|map|xml|txt|mp4|webm|mp3|json|zip|pdf)$/i.test(p);

  app.post('/api/track/visit', (req, res) => {
    const ua = String(req.headers['user-agent'] || '').slice(0, 300);
    if (isBot(ua)) return res.json({ ok: false, bot: true });
    const body = typeof req.body === 'object' && req.body ? req.body : {};
    let p = String(body.path || '').split('?')[0] || '/';
    if (p.length > 1) p = p.replace(/\/+$/, '') || '/';
    if (p.length > 160) p = p.slice(0, 160);
    if (skipPath(p)) return res.json({ ok: false, skipped: true });

    // Dwell-time update for an existing pageview row
    if (Number(body.dwell_ms) > 0 && typeof body.vid === 'string' && /^[a-f0-9]{16}$/.test(body.vid)) {
      db.prepare('UPDATE visit_events SET dwell_ms = ? WHERE token = ? AND dwell_ms = 0').run(
        Math.max(0, Math.min(3600000, Number(body.dwell_ms) | 0)),
        body.vid
      );
      return res.json({ ok: true });
    }

    let vsid = String(req.cookies?.abrin_vsid || '');
    const isNew = !/^[a-f0-9]{16}$/.test(vsid);
    if (isNew) vsid = crypto.randomBytes(8).toString('hex');
    res.cookie('abrin_vsid', vsid, {
      maxAge: 365 * 86400 * 1000,
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
    });
    const visitorHash = sha256(vsid + '|' + VISITOR_PEPPER).slice(0, 24);

    const ref = String(body.ref || req.headers.referer || '').trim();
    const ownHost = String(req.hostname || '').toLowerCase().replace(/^www\./, '');
    const rInfo = referrerInfo(ref, ownHost);
    const dev = deviceInfo(ua);
    const lang = String(req.headers['accept-language'] || '').split(',')[0].trim().toLowerCase();
    const langOk = /^[a-z]{2}(-[a-z]{2})?$/.test(lang) ? lang : '';
    const country = String(req.headers['cf-ipcountry'] || req.headers['x-country-code'] || '').toUpperCase().slice(0, 2);

    let userId = null;
    const sidToken = String(req.cookies?.abrin_user_sid || '');
    if (sidToken) {
      const row = db.prepare('SELECT user_id FROM user_sessions WHERE token_hash = ? AND expires_at > datetime(\'now\')').get(sha256(sidToken));
      if (row) userId = row.user_id;
    }

    const token = crypto.randomBytes(8).toString('hex');
    db.prepare(
      `INSERT INTO visit_events
        (token, visitor_hash, is_new_visitor, user_id, path, referrer, source, medium,
         utm_source, utm_medium, utm_campaign, device, browser, os, language, country, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      token, visitorHash, isNew ? 1 : 0, userId, p, rInfo.referrer.slice(0, 160), rInfo.source, rInfo.medium,
      pickUtm('utm_source', body, ref), pickUtm('utm_medium', body, ref), pickUtm('utm_campaign', body, ref),
      dev.device, dev.browser, dev.os, langOk, country, ua
    );

    // Keep the table bounded (mirror of the PHP cap)
    const total = db.prepare('SELECT COUNT(*) c FROM visit_events').get().c;
    if (total > 20000) {
      db.prepare('DELETE FROM visit_events WHERE id NOT IN (SELECT id FROM visit_events ORDER BY id DESC LIMIT 12000)').run();
    }
    res.json({ ok: true, vid: token });
  });

  app.get('/api/admin/analytics', requireAdmin, (req, res) => {
    if (!getAdminPermissions(req.admin).includes('visits')) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'شما دسترسی لازم برای این بخش را ندارید.' });
    }
    const E = db;
    const one = (sql, ...args) => E.prepare(sql).get(...args);
    const all = (sql, ...args) => E.prepare(sql).all(...args);
    const groupTop = (col, limit, extra = '') =>
      all(`SELECT ${col} AS name, COUNT(*) AS count FROM visit_events WHERE ${col} != '' ${extra} GROUP BY ${col} ORDER BY count DESC LIMIT ${limit}`);

    const summary = {
      viewsToday: one(`SELECT COUNT(*) c FROM visit_events WHERE substr(created_at,1,10) = date('now')`).c,
      uniquesToday: one(`SELECT COUNT(DISTINCT visitor_hash) c FROM visit_events WHERE substr(created_at,1,10) = date('now')`).c,
      viewsYday: one(`SELECT COUNT(*) c FROM visit_events WHERE substr(created_at,1,10) = date('now','-1 day')`).c,
      uniquesYday: one(`SELECT COUNT(DISTINCT visitor_hash) c FROM visit_events WHERE substr(created_at,1,10) = date('now','-1 day')`).c,
      onlineNow: one(`SELECT COUNT(DISTINCT visitor_hash) c FROM visit_events WHERE created_at >= datetime('now','-120 seconds')`).c,
      views7: one(`SELECT COUNT(*) c FROM visit_events WHERE created_at >= datetime('now','-7 days')`).c,
      views30: one(`SELECT COUNT(*) c FROM visit_events WHERE created_at >= datetime('now','-30 days')`).c,
      totalViews: one('SELECT COUNT(*) c FROM visit_events').c,
      totalUniques: one('SELECT COUNT(DISTINCT visitor_hash) c FROM visit_events').c,
      avgDwellSec: Math.round((one('SELECT AVG(dwell_ms) a FROM visit_events WHERE dwell_ms > 0')?.a || 0) / 1000),
    };

    const dailyRows = all(
      `SELECT substr(created_at,1,10) AS d, COUNT(*) AS views, COUNT(DISTINCT visitor_hash) AS uniques
       FROM visit_events WHERE created_at >= datetime('now','-14 days') GROUP BY d`
    );
    const byDay = Object.fromEntries(dailyRows.map((r) => [r.d, r]));
    const daily = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      daily.push({ date: d.slice(5), views: byDay[d]?.views || 0, uniques: byDay[d]?.uniques || 0 });
    }

    const funnel = {
      visitors: one('SELECT COUNT(DISTINCT visitor_hash) c FROM visit_events').c,
      registered: one('SELECT COUNT(*) c FROM users').c,
      deposited: one('SELECT COUNT(DISTINCT user_id) c FROM wallet_deposits').c,
      purchased: one('SELECT COUNT(DISTINCT user_id) c FROM vps_orders').c,
    };

    const latest = all(
      `SELECT id, path, source, referrer, utm_campaign, utm_source, device, browser, os, language, country,
              is_new_visitor, user_id, CAST(dwell_ms/1000 AS INTEGER) AS dwell_sec, created_at
       FROM visit_events ORDER BY id DESC LIMIT 80`
    ).map((r) => ({ ...r, is_new_visitor: Boolean(r.is_new_visitor) }));

    res.json({
      summary,
      daily,
      sources: groupTop('source', 12),
      referrers: groupTop('referrer', 12),
      utm: groupTop('utm_source', 10),
      pages: groupTop('path', 14),
      devices: groupTop('device', 6),
      browsers: groupTop('browser', 8),
      oses: groupTop('os', 8),
      languages: groupTop('language', 8),
      funnel,
      latest,
    });
  });
}
