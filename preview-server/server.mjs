import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { getSettingsMap, renderRobotsTxt, renderSeoPayload, renderSitemapXml } from './ssr.mjs';
import { getAdminPermissions, registerExtraRoutes } from './extra-routes.mjs';
import { registerAnalyticsRoutes } from './analytics-routes.mjs';
import { registerBackupRoutes } from './backup-routes.mjs';
import { registerFreeApiRoutes } from './free-api-routes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_HTML = path.join(ROOT, 'deploy', 'public_html');
const ADMIN_HTML = path.join(PUBLIC_HTML, 'admin');
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'abrin.db');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
db.exec(fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8'));

// --- Security helpers ---
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function toAsciiDigits(str = '') {
  return String(str)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function isValidIranNationalCode(raw, strict = false) {
  const code = toAsciiDigits(raw).replace(/\D/g, '');
  if (!/^\d{10}$/.test(code)) return false;
  if (!strict) return true;
  if (/^(\d)\1{9}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(code[i]) * (10 - i);
  const rem = sum % 11;
  const check = Number(code[9]);
  return rem < 2 ? check === rem : check === 11 - rem;
}

function normalizeIranMobile(raw) {
  const d = toAsciiDigits(raw).replace(/\D/g, '');
  if (d.startsWith('0098') && d.length === 14) return '0' + d.slice(4);
  if (d.startsWith('98') && d.length === 12) return '0' + d.slice(2);
  if (d.startsWith('9') && d.length === 10) return '0' + d;
  return d;
}

function isValidIranMobile(raw) {
  return /^09\d{9}$/.test(normalizeIranMobile(raw));
}

function isValidEmail(email = '') {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim());
}

function detectMagicMime(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: 'image/png', ext: '.png' };
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: '.webp' };
  if (buf.length >= 4 && buf.toString('ascii', 0, 4) === '%PDF') return { mime: 'application/pdf', ext: '.pdf' };
  return null;
}

function makeCode(prefix) {
  return `${prefix}-${Math.floor(100000 + crypto.randomInt(0, 899999))}`;
}

function nowIso() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function addDaysIso(days) {
  const d = new Date(Date.now() + days * 86400_000);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

function inTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const res = fn();
    db.exec('COMMIT');
    return res;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

// --- Seed preview admin & realistic sample operational records ---
const PREVIEW_ADMIN_USER = process.env.PREVIEW_ADMIN_USER || 'admin';
const PREVIEW_ADMIN_PASS = process.env.PREVIEW_ADMIN_PASS || 'AbrinAdmin#2026';

function makeDemoPngBuffer(bgHex, label) {
  // Real 360x220 PNG with subtle stripe & border using built-in node:zlib
  // Wait: simpler — import zlib synchronously? Yes, using dynamic or tiny PNG generator:
  const width = 420;
  const height = 240;
  const r = parseInt(bgHex.slice(1, 3), 16);
  const g = parseInt(bgHex.slice(3, 5), 16);
  const b = parseInt(bgHex.slice(5, 7), 16);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 3;
      const border = x < 8 || y < 8 || x >= width - 8 || y >= height - 8;
      const header = y >= 8 && y < 58 && x >= 8 && x < width - 8;
      const stripe = (y > 85 && y < 102 && x > 40 && x < 280) || (y > 120 && y < 136 && x > 40 && x < 220) || (y > 155 && y < 172 && x > 40 && x < 340);
      const photo = label === 'kyc' && x > 310 && x < 392 && y > 82 && y < 185;
      if (border) { raw[idx] = 16; raw[idx + 1] = 185; raw[idx + 2] = 129; }
      else if (header) { raw[idx] = 15; raw[idx + 1] = 23; raw[idx + 2] = 42; }
      else if (photo) { raw[idx] = 148; raw[idx + 1] = 163; raw[idx + 2] = 184; }
      else if (stripe) { raw[idx] = Math.max(0, r - 35); raw[idx + 1] = Math.max(0, g - 35); raw[idx + 2] = Math.max(0, b - 28); }
      else { raw[idx] = r; raw[idx + 1] = g; raw[idx + 2] = b; }
    }
  }
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return { ihdr, raw, chunk };
}

function saveDemoPng(id, bgHex, label) {
  const { ihdr, raw, chunk } = makeDemoPngBuffer(bgHex, label);
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  const storedName = `${id}.png`;
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), png);
  return { storedName, size: png.length };
}

(function seedPreviewEntities() {
  const existingAdmin = db.prepare('SELECT id FROM admin_users WHERE username = ?').get(PREVIEW_ADMIN_USER);
  if (!existingAdmin) {
    db.prepare(
      'INSERT INTO admin_users (username, email, full_name, password_hash, role) VALUES (?, ?, ?, ?, ?)'
    ).run(PREVIEW_ADMIN_USER, 'admin@unlimited313.site', 'مدیر کل ابرین', hashPassword(PREVIEW_ADMIN_PASS), 'superadmin');
  }

  // Only seed sample operational data once when DB has zero users (for live preview showcase)
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount === 0 && process.env.SKIP_DEMO_SEED !== '1') {
    const u1 = db.prepare(
      `INSERT INTO users (email, display_name, password_hash, profile_completed, wallet_balance, kyc_status, created_at)
       VALUES (?, ?, ?, 1, 5200000, 'approved', datetime('now', '-5 days'))`
    ).run('sara.sample@example.com', 'سارا محمدی (نمونه)', hashPassword('DemoUser#2026')).lastInsertRowid;

    const u2 = db.prepare(
      `INSERT INTO users (email, display_name, password_hash, profile_completed, wallet_balance, kyc_status, created_at)
       VALUES (?, ?, ?, 1, 0, 'pending', datetime('now', '-1 day'))`
    ).run('ali.sample@example.com', 'علی رضایی (نمونه)', hashPassword('DemoUser#2026')).lastInsertRowid;

    const kycFileId = crypto.randomUUID();
    const kycPng = saveDemoPng(kycFileId, '#e2e8f0', 'kyc');
    db.prepare(
      `INSERT INTO stored_files (id, owner_user_id, category, original_name, stored_name, mime_type, size_bytes)
       VALUES (?, ?, 'kyc', 'sample-national-card.png', ?, 'image/png', ?)`
    ).run(kycFileId, u2, kycPng.storedName, kycPng.size);

    db.prepare(
      `INSERT INTO kyc_submissions (user_id, first_name, last_name, mobile, national_code, birth_date, doc_type, document_file_id, status, created_at)
       VALUES (?, 'علی', 'رضایی', '09120000000', '0013520849', '1374/05/12', 'national_card', ?, 'pending', datetime('now', '-6 hours'))`
    ).run(u2, kycFileId);

    const kycFileId1 = crypto.randomUUID();
    const kycPng1 = saveDemoPng(kycFileId1, '#dcfce7', 'kyc');
    db.prepare(
      `INSERT INTO stored_files (id, owner_user_id, category, original_name, stored_name, mime_type, size_bytes)
       VALUES (?, ?, 'kyc', 'sample-kyc-approved.png', ?, 'image/png', ?)`
    ).run(kycFileId1, u1, kycPng1.storedName, kycPng1.size);

    db.prepare(
      `INSERT INTO kyc_submissions (user_id, first_name, last_name, mobile, national_code, birth_date, doc_type, document_file_id, status, reviewed_at, created_at)
       VALUES (?, 'سارا', 'محمدی', '09121111111', '0084575948', '1376/09/20', 'national_card', ?, 'approved', datetime('now', '-4 days'), datetime('now', '-4 days'))`
    ).run(u1, kycFileId1);

    const rec1 = crypto.randomUUID();
    const rec1Png = saveDemoPng(rec1, '#f0fdf4', 'receipt');
    db.prepare(
      `INSERT INTO stored_files (id, owner_user_id, category, original_name, stored_name, mime_type, size_bytes)
       VALUES (?, ?, 'receipt', 'sample-receipt-approved.png', ?, 'image/png', ?)`
    ).run(rec1, u1, rec1Png.storedName, rec1Png.size);

    db.prepare(
      `INSERT INTO wallet_deposits (user_id, amount_toman, card_number_snapshot, tracking_code, receipt_file_id, status, paid_at, reviewed_at, created_at)
       VALUES (?, 9000000, '6037-9975-0000-0000', '498210', ?, 'approved', datetime('now', '-3 days'), datetime('now', '-3 days'), datetime('now', '-3 days'))`
    ).run(u1, rec1);

    const rec2 = crypto.randomUUID();
    const rec2Png = saveDemoPng(rec2, '#fefce8', 'receipt');
    db.prepare(
      `INSERT INTO stored_files (id, owner_user_id, category, original_name, stored_name, mime_type, size_bytes)
       VALUES (?, ?, 'receipt', 'sample-receipt-pending.png', ?, 'image/png', ?)`
    ).run(rec2, u2, rec2Png.storedName, rec2Png.size);

    db.prepare(
      `INSERT INTO wallet_deposits (user_id, amount_toman, card_number_snapshot, tracking_code, receipt_file_id, status, paid_at, created_at)
       VALUES (?, 1900000, '6037-9975-0000-0000', '774129', ?, 'pending', datetime('now', '-2 hours'), datetime('now', '-2 hours'))`
    ).run(u2, rec2);

    const corePlan = db.prepare("SELECT * FROM vps_plans WHERE slug='abrin-core-2'").get();
    const ubuntu = db.prepare("SELECT * FROM os_images WHERE slug='ubuntu-24-04'").get();
    if (corePlan && ubuntu) {
      db.prepare(
        `INSERT INTO vps_orders (order_code, user_id, plan_id, plan_name_snapshot, ram_mb, vcpu, ssd_gb, transfer_tb, os_id, os_name_snapshot, os_family, billing_months, hostname, amount_toman, status, ip_address, ipv6_address, username, server_password, expires_at, created_at)
         VALUES ('ABR-482190', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'app.sample.site', 1900000, 'active', '3.142.208.19', '2600:1f16:8a2::4f1', 'ubuntu', 'Sample#Pass92!', datetime('now', '+27 days'), datetime('now', '-3 days'))`
      ).run(u1, corePlan.id, corePlan.name, corePlan.ram_mb, corePlan.vcpu, corePlan.ssd_gb, corePlan.transfer_tb, ubuntu.id, ubuntu.name, ubuntu.family);

      db.prepare(
        `INSERT INTO wallet_transactions (user_id, type, amount_toman, balance_after, reference_type, reference_id, description, created_at)
         VALUES (?, 'deposit', 9000000, 9000000, 'deposit', '1', 'شارژ کیف پول (رسید نمونه)', datetime('now', '-3 days'))`
      ).run(u1);
      db.prepare(
        `INSERT INTO wallet_transactions (user_id, type, amount_toman, balance_after, reference_type, reference_id, description, created_at)
         VALUES (?, 'purchase', -1900000, 5200000, 'order', 'ABR-482190', 'خرید ابرین کر — 1 ماهه', datetime('now', '-3 days'))`
      ).run(u1);
    }

    const t1 = db.prepare(
      `INSERT INTO tickets (ticket_code, user_id, subject, department, priority, status, created_at, updated_at)
       VALUES ('TKT-310482', ?, 'سوال درباره نصب ویندوز سرور ۲۰۲۲ (نمونه)', 'support', 'normal', 'open', datetime('now', '-4 hours'), datetime('now', '-4 hours'))`
    ).run(u1).lastInsertRowid;
    db.prepare(
      `INSERT INTO ticket_messages (ticket_id, sender_type, sender_id, sender_name, body, created_at)
       VALUES (?, 'user', ?, 'سارا محمدی (نمونه)', 'سلام، آیا می‌توانم بعداً سیستم‌عامل سرورم را به Windows Server 2022 تغییر دهم؟', datetime('now', '-4 hours'))`
    ).run(t1, u1);
  }
})();

// --- Express App ---
const app = express();
app.set('trust proxy', 1);
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function saveUploadedFile(file, ownerUserId, category) {
  if (!file || !file.buffer) return null;
  const detected = detectMagicMime(file.buffer);
  if (!detected) {
    throw Object.assign(new Error('فرمت فایل مجاز نیست. فقط تصاویر JPG، PNG، WebP یا فایل PDF مجاز است.'), { status: 400 });
  }
  const id = crypto.randomUUID();
  const storedName = `${id}${detected.ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), file.buffer);
  const safeOriginal = String(file.originalname || 'file').replace(/[^a-zA-Z0-9._-\u0600-\u06FF]/g, '_').slice(0, 180);
  db.prepare(
    `INSERT INTO stored_files (id, owner_user_id, category, original_name, stored_name, mime_type, size_bytes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, ownerUserId, category, safeOriginal, storedName, detected.mime, file.buffer.length);
  return id;
}

function isHttps(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function cookieOpts(req, maxAgeMs) {
  const secure = isHttps(req);
  return {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: maxAgeMs,
  };
}

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    display_name: u.display_name,
    avatar_url: u.avatar_url,
    profile_completed: Boolean(u.profile_completed),
    wallet_balance: Number(u.wallet_balance || 0),
    kyc_status: u.kyc_status,
    is_banned: Boolean(u.is_banned),
    ban_reason: u.ban_reason || '',
    has_google: Boolean(u.google_id),
    last_login_at: u.last_login_at,
    created_at: u.created_at,
  };
}

function createUserSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(32).toString('hex');
  const expiresAt = addDaysIso(14);
  db.prepare(
    `INSERT INTO user_sessions (user_id, token_hash, csrf_token, ip_address, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(userId, sha256(token), csrf, req.ip || '', String(req.headers['user-agent'] || '').slice(0, 400), expiresAt);
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(userId);
  res.cookie('abrin_user_sid', token, cookieOpts(req, 14 * 86400_000));
  return csrf;
}

function createAdminSession(req, res, adminId) {
  const token = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(32).toString('hex');
  const expiresAt = addDaysIso(3);
  db.prepare(
    `INSERT INTO admin_sessions (admin_id, token_hash, csrf_token, ip_address, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(adminId, sha256(token), csrf, req.ip || '', String(req.headers['user-agent'] || '').slice(0, 400), expiresAt);
  db.prepare("UPDATE admin_users SET last_login_at = datetime('now') WHERE id = ?").run(adminId);
  res.cookie('abrin_admin_sid', token, cookieOpts(req, 3 * 86400_000));
  return csrf;
}

function getUserAuth(req) {
  const token = req.cookies?.abrin_user_sid;
  if (!token) return null;
  const row = db.prepare(
    `SELECT s.id AS sid, s.csrf_token, u.*
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
  ).get(sha256(token));
  return row || null;
}

function getAdminAuth(req) {
  const token = req.cookies?.abrin_admin_sid;
  if (!token) return null;
  const row = db.prepare(
    `SELECT s.id AS sid, s.csrf_token, a.id, a.username, a.email, a.full_name, a.role, a.permissions, a.is_active, a.last_login_at
     FROM admin_sessions s
     JOIN admin_users a ON a.id = s.admin_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND a.is_active = 1`
  ).get(sha256(token));
  return row || null;
}

function requireUser(req, res, next) {
  const auth = getUserAuth(req);
  if (!auth) return res.status(401).json({ error: 'UNAUTHENTICATED', message: 'لطفاً ابتدا وارد حساب کاربری شوید.' });
  if (auth.is_banned) return res.status(403).json({ error: 'BANNED', message: auth.ban_reason || 'حساب کاربری شما مسدود شده است.' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const hdr = req.headers['x-csrf-token'];
    if (!hdr || hdr !== auth.csrf_token) return res.status(403).json({ error: 'CSRF_INVALID', message: 'نشست امنیتی نامعتبر است. صفحه را رفرش کنید.' });
  }
  req.user = auth;
  next();
}

function requireAdmin(req, res, next) {
  const auth = getAdminAuth(req);
  if (!auth) return res.status(401).json({ error: 'ADMIN_UNAUTHENTICATED', message: 'ورود به پنل مدیریت الزامی است.' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const hdr = req.headers['x-csrf-token'];
    if (!hdr || hdr !== auth.csrf_token) return res.status(403).json({ error: 'CSRF_INVALID', message: 'توکن امنیتی نامعتبر است. صفحه را رفرش کنید.' });
  }
  req.admin = auth;
  next();
}

function logAudit(req, action, targetType, targetId, details = '') {
  db.prepare(
    `INSERT INTO audit_logs (admin_id, admin_username, action, target_type, target_id, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(req.admin?.id || null, req.admin?.username || '', action, targetType, String(targetId || ''), details, req.ip || '');
}

const PUBLIC_SETTING_KEYS = [
  'brand_name', 'brand_name_en', 'domain', 'tagline',
  'seo_title', 'seo_description', 'seo_keywords', 'seo_ga_id',
  'announcement_enabled', 'announcement_text', 'maintenance_mode', 'maintenance_message',
  'registration_enabled', 'kyc_required_for_purchase', 'national_code_strict',
  'support_telegram', 'support_whatsapp', 'support_instagram', 'support_phone', 'support_email', 'support_hours',
  'discount_3m', 'discount_6m', 'discount_12m',
  'min_deposit', 'max_deposit', 'google_demo_enabled',
];

function getPublicSettings() {
  const all = getSettingsMap(db);
  const out = {};
  for (const k of PUBLIC_SETTING_KEYS) out[k] = all[k] ?? '';
  out.google_configured = Boolean(all.google_client_id && all.google_client_secret);
  return out;
}

// --- PUBLIC API ---
app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/bootstrap', (_req, res) => {
  const settings = getPublicSettings();
  const plans = db.prepare('SELECT * FROM vps_plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC').all();
  const os_images = db.prepare('SELECT * FROM os_images WHERE is_active = 1 ORDER BY sort_order ASC, id ASC').all();
  const faqs = db.prepare('SELECT * FROM faqs WHERE is_active = 1 ORDER BY sort_order ASC, id ASC').all();
  const posts = db.prepare(
    'SELECT id, slug, title, excerpt, reading_minutes, published_at, keywords FROM blog_posts WHERE is_published = 1 ORDER BY published_at DESC'
  ).all();
  res.json({ settings, plans, os_images, faqs, posts });
});

app.get('/api/blog/:slug', (req, res) => {
  const post = db.prepare('SELECT * FROM blog_posts WHERE slug = ? AND is_published = 1').get(req.params.slug);
  if (!post) return res.status(404).json({ error: 'NOT_FOUND', message: 'مقاله یافت نشد.' });
  res.json({ post });
});

// --- USER AUTH API ---
app.get('/api/auth/me', (req, res) => {
  const auth = getUserAuth(req);
  const s = getSettingsMap(db);
  res.json({
    user: sanitizeUser(auth),
    csrfToken: auth?.csrf_token || null,
    google: {
      configured: Boolean(s.google_client_id && s.google_client_secret),
      demoEnabled: s.google_demo_enabled !== '0',
    },
  });
});

app.get('/api/auth/google/start', (req, res) => {
  const s = getSettingsMap(db);
  if (!s.google_client_id || !s.google_client_secret) {
    return res.redirect('/register?google=not_configured');
  }
  const state = crypto.randomBytes(20).toString('hex');
  res.cookie('abrin_oauth_state', state, cookieOpts(req, 10 * 60_000));
  const proto = isHttps(req) ? 'https' : 'http';
  const redirectUri = `${proto}://${req.get('host')}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: s.google_client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

app.get('/api/auth/google/callback', async (req, res) => {
  try {
    const s = getSettingsMap(db);
    const { code, state } = req.query;
    if (!code || !state || state !== req.cookies?.abrin_oauth_state) {
      return res.redirect('/login?error=oauth_state');
    }
    res.clearCookie('abrin_oauth_state', { path: '/' });
    const proto = isHttps(req) ? 'https' : 'http';
    const redirectUri = `${proto}://${req.get('host')}/api/auth/google/callback`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: s.google_client_id,
        client_secret: s.google_client_secret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokens = await tokenRes.json();
    if (!tokens.access_token) return res.redirect('/login?error=oauth_token');
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const info = await infoRes.json();
    if (!info.email) return res.redirect('/login?error=oauth_email');

    let user = db.prepare('SELECT * FROM users WHERE google_id = ? OR email = ?').get(info.sub, info.email.toLowerCase());
    if (!user) {
      const id = db.prepare(
        `INSERT INTO users (email, google_id, display_name, avatar_url, profile_completed)
         VALUES (?, ?, ?, ?, 0)`
      ).run(info.email.toLowerCase(), info.sub, info.name || '', info.picture || '').lastInsertRowid;
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    } else if (!user.google_id) {
      db.prepare('UPDATE users SET google_id = ?, avatar_url = COALESCE(NULLIF(avatar_url, ""), ?) WHERE id = ?')
        .run(info.sub, info.picture || '', user.id);
    }
    if (user.is_banned) return res.redirect('/login?error=banned');
    createUserSession(req, res, user.id);
    res.redirect(user.profile_completed ? '/dashboard' : '/register?step=onboarding');
  } catch {
    res.redirect('/login?error=oauth_failed');
  }
});

// Interactive preview Google Account Chooser when live OAuth keys aren't configured yet
app.post('/api/auth/google/demo', (req, res) => {
  const s = getSettingsMap(db);
  if (s.google_demo_enabled === '0') {
    return res.status(403).json({ error: 'DEMO_DISABLED', message: 'ورود آزمایشی گوگل غیرفعال است.' });
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const suggestedName = String(req.body?.name || '').trim().slice(0, 80);
  if (!isValidEmail(email)) return res.status(400).json({ error: 'INVALID_EMAIL', message: 'ایمیل گوگل معتبر نیست.' });

  const googleId = `demo-google-${sha256(email).slice(0, 20)}`;
  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) {
    const id = db.prepare(
      `INSERT INTO users (email, google_id, display_name, profile_completed)
       VALUES (?, ?, ?, 0)`
    ).run(email, googleId, suggestedName).lastInsertRowid;
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  }
  if (user.is_banned) return res.status(403).json({ error: 'BANNED', message: user.ban_reason || 'این حساب مسدود شده است.' });
  const csrfToken = createUserSession(req, res, user.id);
  res.json({
    user: sanitizeUser(user),
    csrfToken,
    needsOnboarding: !user.profile_completed,
  });
});

app.post('/api/auth/complete-profile', requireUser, (req, res) => {
  const displayName = String(req.body?.display_name || '').trim();
  const password = String(req.body?.password || '');
  if (displayName.length < 2 || displayName.length > 80) {
    return res.status(400).json({ error: 'INVALID_NAME', message: 'لطفاً یک نام معتبر (حداقل ۲ کاراکتر) وارد کنید.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'WEAK_PASSWORD', message: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' });
  }
  db.prepare(
    `UPDATE users SET display_name = ?, password_hash = ?, profile_completed = 1, updated_at = datetime('now') WHERE id = ?`
  ).run(displayName, hashPassword(password), req.user.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

app.post('/api/auth/register', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const displayName = String(req.body?.display_name || '').trim();
  const password = String(req.body?.password || '');
  if (!isValidEmail(email)) return res.status(400).json({ error: 'INVALID_EMAIL', message: 'ایمیل معتبر وارد کنید.' });
  if (displayName.length < 2) return res.status(400).json({ error: 'INVALID_NAME', message: 'نام حداقل باید ۲ کاراکتر باشد.' });
  if (password.length < 6) return res.status(400).json({ error: 'WEAK_PASSWORD', message: 'رمز عبور حداقل باید ۶ کاراکتر باشد.' });

  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) return res.status(409).json({ error: 'EMAIL_EXISTS', message: 'این ایمیل قبلاً ثبت شده است. لطفاً وارد شوید.' });

  const id = db.prepare(
    `INSERT INTO users (email, display_name, password_hash, profile_completed) VALUES (?, ?, ?, 1)`
  ).run(email, displayName, hashPassword(password)).lastInsertRowid;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const csrfToken = createUserSession(req, res, id);
  res.status(201).json({ user: sanitizeUser(user), csrfToken });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'ایمیل یا رمز عبور اشتباه است.' });
  }
  if (user.is_banned) return res.status(403).json({ error: 'BANNED', message: user.ban_reason || 'حساب شما مسدود شده است.' });
  const csrfToken = createUserSession(req, res, user.id);
  res.json({ user: sanitizeUser(user), csrfToken, needsOnboarding: !user.profile_completed });
});

app.post('/api/auth/logout', (req, res) => {
  const token = req.cookies?.abrin_user_sid;
  if (token) db.prepare('DELETE FROM user_sessions WHERE token_hash = ?').run(sha256(token));
  res.clearCookie('abrin_user_sid', { path: '/' });
  res.json({ ok: true });
});

app.patch('/api/auth/profile', requireUser, (req, res) => {
  const displayName = String(req.body?.display_name || '').trim();
  if (displayName.length < 2 || displayName.length > 80) {
    return res.status(400).json({ error: 'INVALID_NAME', message: 'نام معتبر وارد کنید.' });
  }
  db.prepare("UPDATE users SET display_name = ?, updated_at = datetime('now') WHERE id = ?").run(displayName, req.user.id);
  res.json({ user: sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});

app.post('/api/auth/change-password', requireUser, (req, res) => {
  const current = String(req.body?.current_password || '');
  const nextPw = String(req.body?.new_password || '');
  if (nextPw.length < 6) return res.status(400).json({ error: 'WEAK_PASSWORD', message: 'رمز جدید حداقل باید ۶ کاراکتر باشد.' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (user.password_hash && !verifyPassword(current, user.password_hash)) {
    return res.status(400).json({ error: 'WRONG_PASSWORD', message: 'رمز عبور فعلی نادرست است.' });
  }
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(hashPassword(nextPw), req.user.id);
  res.json({ ok: true });
});

// --- USER DASHBOARD API ---
app.get('/api/dashboard/summary', requireUser, (req, res) => {
  const uid = req.user.id;
  const activeOrders = db.prepare("SELECT COUNT(*) AS c FROM vps_orders WHERE user_id = ? AND status = 'active'").get(uid).c;
  const pendingOrders = db.prepare("SELECT COUNT(*) AS c FROM vps_orders WHERE user_id = ? AND status = 'pending'").get(uid).c;
  const openTickets = db.prepare("SELECT COUNT(*) AS c FROM tickets WHERE user_id = ? AND status != 'closed'").get(uid).c;
  const pendingDeposits = db.prepare("SELECT COUNT(*) AS c FROM wallet_deposits WHERE user_id = ? AND status = 'pending'").get(uid).c;
  const recentOrders = db.prepare('SELECT * FROM vps_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 4').all(uid);
  const recentTx = db.prepare('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 5').all(uid);
  const latestKyc = db.prepare('SELECT id, status, admin_note, created_at, reviewed_at FROM kyc_submissions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(uid) || null;
  res.json({
    user: sanitizeUser(req.user),
    stats: { activeOrders, pendingOrders, openTickets, pendingDeposits },
    recentOrders,
    recentTx,
    latestKyc,
  });
});

app.get('/api/kyc', requireUser, (req, res) => {
  const submissions = db.prepare(
    `SELECT k.*, f.original_name, f.mime_type
     FROM kyc_submissions k
     LEFT JOIN stored_files f ON f.id = k.document_file_id
     WHERE k.user_id = ? ORDER BY k.created_at DESC`
  ).all(req.user.id);
  res.json({ kyc_status: req.user.kyc_status, submissions });
});

app.post('/api/kyc', requireUser, upload.single('document'), (req, res) => {
  try {
    if (req.user.kyc_status === 'approved') {
      return res.status(400).json({ error: 'ALREADY_APPROVED', message: 'احراز هویت شما قبلاً تأیید شده است.' });
    }
    if (req.user.kyc_status === 'pending') {
      return res.status(400).json({ error: 'ALREADY_PENDING', message: 'درخواست احراز هویت شما در حال بررسی توسط مدیریت است.' });
    }
    const firstName = String(req.body?.first_name || '').trim();
    const lastName = String(req.body?.last_name || '').trim();
    const mobile = toAsciiDigits(req.body?.mobile || '').replace(/\D/g, '');
    const nationalCode = toAsciiDigits(req.body?.national_code || '').replace(/\D/g, '');
    const birthDate = toAsciiDigits(req.body?.birth_date || '').trim();
    const docType = req.body?.doc_type === 'shenasnameh' ? 'shenasnameh' : 'national_card';

    if (firstName.length < 2 || lastName.length < 2) {
      return res.status(400).json({ error: 'INVALID_NAME', message: 'نام و نام خانوادگی را به‌طور کامل وارد کنید.' });
    }
    const normMob = normalizeIranMobile(mobile);
    const normBd = String(birthDate).replace(/[-.]/g, '/');
    if (!isValidIranMobile(normMob)) {
      return res.status(400).json({ error: 'INVALID_MOBILE', message: 'شماره موبایل معتبر وارد کنید (مثال: 09123456789).' });
    }
    const sKyc = getSettingsMap(db);
    const strictNc = sKyc.national_code_strict === '1';
    if (!isValidIranNationalCode(nationalCode, strictNc)) {
      return res.status(400).json({ error: 'INVALID_NATIONAL_CODE', message: strictNc ? 'کد ملی ۱۰ رقمی معتبر نیست.' : 'کد ملی باید دقیقاً ۱۰ رقم باشد.' });
    }
    if (!/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(normBd)) {
      return res.status(400).json({ error: 'INVALID_BIRTH_DATE', message: 'تاریخ تولد را به فرمت شمسی وارد کنید (مثال: 1375/04/18).' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'MISSING_DOCUMENT', message: 'تصویر کارت ملی یا شناسنامه را بارگذاری کنید.' });
    }
    const fileId = saveUploadedFile(req.file, req.user.id, 'kyc');
    inTransaction(() => {
      db.prepare(
        `INSERT INTO kyc_submissions (user_id, first_name, last_name, mobile, national_code, birth_date, doc_type, document_file_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      ).run(req.user.id, firstName, lastName, normMob, nationalCode, normBd, docType, fileId);
      db.prepare("UPDATE users SET kyc_status = 'pending', updated_at = datetime('now') WHERE id = ?").run(req.user.id);
    });
    res.status(201).json({ ok: true, kyc_status: 'pending', message: 'مدارک احراز هویت با موفقیت ارسال شد و در انتظار تأیید مدیریت است.' });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'KYC_ERROR', message: err.message || 'خطا در ثبت احراز هویت.' });
  }
});

app.get('/api/wallet', requireUser, (req, res) => {
  const s = getSettingsMap(db);
  const deposits = db.prepare(
    `SELECT d.*, f.original_name, f.mime_type
     FROM wallet_deposits d
     LEFT JOIN stored_files f ON f.id = d.receipt_file_id
     WHERE d.user_id = ? ORDER BY d.created_at DESC`
  ).all(req.user.id);
  const transactions = db.prepare(
    'SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
  ).all(req.user.id);
  res.json({
    balance: Number(req.user.wallet_balance || 0),
    payment: {
      card_number: s.card_number || '',
      card_holder: s.card_holder || '',
      card_bank: s.card_bank || '',
      card_sheba: s.card_sheba || '',
      min_deposit: Number(s.min_deposit || 200000),
      max_deposit: Number(s.max_deposit || 200000000),
      instructions: s.payment_instructions || '',
    },
    deposits,
    transactions,
  });
});

app.post('/api/wallet/deposits', requireUser, upload.single('receipt'), (req, res) => {
  try {
    const s = getSettingsMap(db);
    const minDep = Number(s.min_deposit || 200000);
    const maxDep = Number(s.max_deposit || 200000000);
    const amount = Math.floor(Number(toAsciiDigits(req.body?.amount_toman || '0').replace(/[^\d]/g, '')));
    const trackingCode = toAsciiDigits(req.body?.tracking_code || '').trim().slice(0, 60);
    if (!Number.isFinite(amount) || amount < minDep || amount > maxDep) {
      return res.status(400).json({
        error: 'INVALID_AMOUNT',
        message: `مبلغ شارژ باید بین ${minDep.toLocaleString('fa-IR')} تا ${maxDep.toLocaleString('fa-IR')} تومان باشد.`,
      });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'MISSING_RECEIPT', message: 'لطفاً تصویر یا PDF رسید پرداخت را بارگذاری کنید.' });
    }
    const fileId = saveUploadedFile(req.file, req.user.id, 'receipt');
    const id = db.prepare(
      `INSERT INTO wallet_deposits (user_id, amount_toman, card_number_snapshot, tracking_code, receipt_file_id, paid_at, status)
       VALUES (?, ?, ?, ?, ?, datetime('now'), 'pending')`
    ).run(req.user.id, amount, s.card_number || '', trackingCode, fileId).lastInsertRowid;
    const deposit = db.prepare('SELECT * FROM wallet_deposits WHERE id = ?').get(id);
    res.status(201).json({ deposit, message: 'رسید پرداخت شما با موفقیت ثبت شد و پس از تأیید مدیریت، کیف پولتان شارژ می‌شود.' });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'DEPOSIT_ERROR', message: err.message || 'خطا در ثبت رسید.' });
  }
});

app.get('/api/orders', requireUser, (req, res) => {
  const orders = db.prepare('SELECT * FROM vps_orders WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  res.json({ orders });
});

app.post('/api/orders', requireUser, (req, res) => {
  try {
    const planId = Number(req.body?.plan_id);
    const osId = Number(req.body?.os_id);
    const billingMonths = [1, 3, 6, 12].includes(Number(req.body?.billing_months)) ? Number(req.body.billing_months) : 1;
    const hostname = String(req.body?.hostname || '').trim().replace(/[^a-zA-Z0-9.-]/g, '').slice(0, 120) || 'vps.unlimited313.site';

    const order = inTransaction(() => {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      // STRICT BACKEND KYC LOCK
      if (!user || user.kyc_status !== 'approved') {
        throw Object.assign(new Error('تا زمانی که احراز هویت شما توسط مدیریت تأیید نشود، امکان خرید VPS وجود ندارد.'), {
          status: 403,
          code: 'KYC_REQUIRED',
        });
      }
      if (!user.profile_completed) {
        throw Object.assign(new Error('لطفاً ابتدا تکمیل پروفایل (نام و رمز عبور) را انجام دهید.'), { status: 403, code: 'PROFILE_INCOMPLETE' });
      }
      const plan = db.prepare('SELECT * FROM vps_plans WHERE id = ? AND is_active = 1').get(planId);
      if (!plan) throw Object.assign(new Error('پلن انتخابی یافت نشد یا غیرفعال است.'), { status: 404, code: 'PLAN_NOT_FOUND' });

      const osImg = db.prepare('SELECT * FROM os_images WHERE id = ? AND is_active = 1').get(osId);
      if (!osImg) throw Object.assign(new Error('سیستم‌عامل انتخابی معتبر نیست.'), { status: 404, code: 'OS_NOT_FOUND' });
      if (osImg.family === 'windows' && !plan.windows_supported) {
        throw Object.assign(new Error('این پلن فقط از سیستم‌عامل لینوکس پشتیبانی می‌کند.'), { status: 400, code: 'WINDOWS_UNSUPPORTED' });
      }
      if (plan.ram_mb < osImg.min_ram_mb) {
        throw Object.assign(new Error(`حداقل رم مورد نیاز برای ${osImg.name} برابر ${osImg.min_ram_mb >= 1024 ? osImg.min_ram_mb / 1024 + ' گیگابایت' : osImg.min_ram_mb + ' مگابایت'} است.`), { status: 400, code: 'INSUFFICIENT_RAM' });
      }

      const s = getSettingsMap(db);
      const discPct = billingMonths === 3 ? Number(s.discount_3m || 0) : billingMonths === 6 ? Number(s.discount_6m || 0) : billingMonths === 12 ? Number(s.discount_12m || 0) : 0;
      const monthly = Number(plan.price_toman) + (osImg.family === 'windows' ? Number(plan.windows_extra_toman || 0) : 0);
      let total = Math.round((monthly * billingMonths * (100 - discPct)) / 100);
      const couponCode = String(req.body?.coupon_code || '').trim().toUpperCase();
      let appliedCoupon = '';
      let couponDisc = 0;
      if (couponCode) {
        const cp = db.prepare('SELECT * FROM coupons WHERE UPPER(code) = ?').get(couponCode);
        if (!cp || !cp.is_active) throw Object.assign(new Error('کد تخفیف نامعتبر یا غیرفعال است.'), { status: 400 });
        if (cp.expires_at && new Date(cp.expires_at) < new Date()) throw Object.assign(new Error('کد تخفیف منقضی شده است.'), { status: 400 });
        if (cp.max_uses > 0 && cp.used_count >= cp.max_uses) throw Object.assign(new Error('ظرفیت کد تخفیف تکمیل شده است.'), { status: 400 });
        if (cp.min_order_toman > 0 && total < cp.min_order_toman) throw Object.assign(new Error('مبلغ سفارش به حداقل مجاز کد تخفیف نرسیده است.'), { status: 400 });
        couponDisc = cp.type === 'fixed' ? Math.min(total, cp.value) : Math.round((total * Math.min(100, cp.value)) / 100);
        if (cp.max_discount_toman > 0) couponDisc = Math.min(couponDisc, cp.max_discount_toman);
        total = Math.max(0, total - couponDisc);
        db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(cp.id);
        appliedCoupon = cp.code;
      }

      if (Number(user.wallet_balance) < total) {
        throw Object.assign(new Error(`موجودی کیف پول شما کافی نیست. مبلغ سفارش ${total.toLocaleString('fa-IR')} تومان و موجودی فعلی ${Number(user.wallet_balance).toLocaleString('fa-IR')} تومان است.`), {
          status: 402,
          code: 'INSUFFICIENT_BALANCE',
          required: total,
          balance: Number(user.wallet_balance),
        });
      }

      const newBalance = Number(user.wallet_balance) - total;
      db.prepare("UPDATE users SET wallet_balance = ?, updated_at = datetime('now') WHERE id = ?").run(newBalance, user.id);

      const code = makeCode('ABR');
      const ordId = db.prepare(
        `INSERT INTO vps_orders (order_code, user_id, plan_id, plan_name_snapshot, ram_mb, vcpu, ssd_gb, transfer_tb, os_id, os_name_snapshot, os_family, billing_months, hostname, amount_toman, coupon_code, discount_toman, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      ).run(code, user.id, plan.id, plan.name, plan.ram_mb, plan.vcpu, plan.ssd_gb, plan.transfer_tb, osImg.id, osImg.name, osImg.family, billingMonths, hostname, total, appliedCoupon, couponDisc).lastInsertRowid;

      db.prepare(
        `INSERT INTO wallet_transactions (user_id, type, amount_toman, balance_after, reference_type, reference_id, description)
         VALUES (?, 'purchase', ?, ?, 'order', ?, ?)`
      ).run(user.id, -total, newBalance, code, `خرید ${plan.name} (${osImg.name}) — ${billingMonths} ماهه`);

      return { order: db.prepare('SELECT * FROM vps_orders WHERE id = ?').get(ordId), balance: newBalance };
    });
    res.status(201).json({ ...order, message: 'سفارش VPS شما با موفقیت ثبت شد! سرور در صف راه‌اندازی است.' });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.code || 'ORDER_ERROR', message: err.message, required: err.required, balance: err.balance });
  }
});

// Tickets (User)
app.get('/api/tickets', requireUser, (req, res) => {
  const tickets = db.prepare('SELECT * FROM tickets WHERE user_id = ? ORDER BY updated_at DESC').all(req.user.id);
  res.json({ tickets });
});

app.post('/api/tickets', requireUser, upload.single('attachment'), (req, res) => {
  try {
    const subject = String(req.body?.subject || '').trim();
    const department = ['support', 'sales', 'billing', 'kyc'].includes(req.body?.department) ? req.body.department : 'support';
    const priority = ['low', 'normal', 'high'].includes(req.body?.priority) ? req.body.priority : 'normal';
    const body = String(req.body?.body || '').trim();
    if (subject.length < 3) return res.status(400).json({ error: 'INVALID_SUBJECT', message: 'موضوع تیکت را وارد کنید.' });
    if (body.length < 5) return res.status(400).json({ error: 'INVALID_BODY', message: 'متن پیام تیکت را بنویسید.' });
    const fileId = req.file ? saveUploadedFile(req.file, req.user.id, 'ticket') : null;
    const ticket = inTransaction(() => {
      const code = makeCode('TKT');
      const tid = db.prepare(
        `INSERT INTO tickets (ticket_code, user_id, subject, department, priority, status)
         VALUES (?, ?, ?, ?, ?, 'open')`
      ).run(code, req.user.id, subject, department, priority).lastInsertRowid;
      db.prepare(
        `INSERT INTO ticket_messages (ticket_id, sender_type, sender_id, sender_name, body, attachment_file_id)
         VALUES (?, 'user', ?, ?, ?, ?)`
      ).run(tid, req.user.id, req.user.display_name || req.user.email, body, fileId);
      return db.prepare('SELECT * FROM tickets WHERE id = ?').get(tid);
    });
    res.status(201).json({ ticket });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'TICKET_ERROR', message: err.message });
  }
});

app.get('/api/tickets/:id', requireUser, (req, res) => {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!ticket) return res.status(404).json({ error: 'NOT_FOUND', message: 'تیکت یافت نشد.' });
  const messages = db.prepare(
    `SELECT m.*, f.original_name, f.mime_type
     FROM ticket_messages m
     LEFT JOIN stored_files f ON f.id = m.attachment_file_id
     WHERE m.ticket_id = ? ORDER BY m.created_at ASC`
  ).all(ticket.id);
  res.json({ ticket, messages });
});

app.post('/api/tickets/:id/messages', requireUser, upload.single('attachment'), (req, res) => {
  try {
    const ticket = db.prepare('SELECT * FROM tickets WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!ticket) return res.status(404).json({ error: 'NOT_FOUND', message: 'تیکت یافت نشد.' });
    const body = String(req.body?.body || '').trim();
    if (!body) return res.status(400).json({ error: 'EMPTY', message: 'متن پیام نمی‌تواند خالی باشد.' });
    const fileId = req.file ? saveUploadedFile(req.file, req.user.id, 'ticket') : null;
    inTransaction(() => {
      db.prepare(
        `INSERT INTO ticket_messages (ticket_id, sender_type, sender_id, sender_name, body, attachment_file_id)
         VALUES (?, 'user', ?, ?, ?, ?)`
      ).run(ticket.id, req.user.id, req.user.display_name || req.user.email, body, fileId);
      db.prepare("UPDATE tickets SET status = 'customer_reply', updated_at = datetime('now') WHERE id = ?").run(ticket.id);
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'REPLY_ERROR', message: err.message });
  }
});

app.post('/api/tickets/:id/close', requireUser, (req, res) => {
  db.prepare("UPDATE tickets SET status = 'closed', updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

// Secure private file serving (owner OR authenticated admin ONLY)
function serveStoredFile(req, res, adminOnly = false) {
  const admin = getAdminAuth(req);
  const user = adminOnly ? null : getUserAuth(req);
  if (!admin && !user) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const file = db.prepare('SELECT * FROM stored_files WHERE id = ?').get(req.params.id);
  if (!file) return res.status(404).json({ error: 'NOT_FOUND' });
  if (!admin && Number(file.owner_user_id) !== Number(user.id)) return res.status(403).json({ error: 'FORBIDDEN' });
  const fullPath = path.join(UPLOAD_DIR, path.basename(file.stored_name));
  if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'MISSING' });
  res.setHeader('Content-Type', file.mime_type);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.original_name)}"`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  fs.createReadStream(fullPath).pipe(res);
}

app.get('/api/files/:id', (req, res) => serveStoredFile(req, res, false));
app.get('/api/admin/files/:id', (req, res) => serveStoredFile(req, res, true));

// --- SEPARATE ADMIN PANEL API ---
app.get('/api/admin/auth/me', (req, res) => {
  const admin = getAdminAuth(req);
  res.json({
    admin: admin ? { id: admin.id, username: admin.username, email: admin.email, full_name: admin.full_name, role: admin.role, permissions: getAdminPermissions(admin) } : null,
    csrfToken: admin?.csrf_token || null,
  });
});

app.post('/api/admin/auth/login', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const admin = db.prepare('SELECT * FROM admin_users WHERE (username = ? OR email = ?) AND is_active = 1').get(username, username.toLowerCase());
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'نام کاربری یا رمز عبور مدیر اشتباه است.' });
  }
  const csrfToken = createAdminSession(req, res, admin.id);
  req.admin = admin;
  logAudit(req, 'admin.login', 'admin', admin.id, 'ورود موفق به پنل مدیریت');
  res.json({
    admin: { id: admin.id, username: admin.username, email: admin.email, full_name: admin.full_name, role: admin.role, permissions: getAdminPermissions(admin) },
    csrfToken,
  });
});

app.post('/api/admin/auth/logout', (req, res) => {
  const token = req.cookies?.abrin_admin_sid;
  if (token) db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(sha256(token));
  res.clearCookie('abrin_admin_sid', { path: '/' });
  res.json({ ok: true });
});

app.post('/api/admin/auth/change-password', requireAdmin, (req, res) => {
  const current = String(req.body?.current_password || '');
  const nextPw = String(req.body?.new_password || '');
  if (nextPw.length < 8) return res.status(400).json({ error: 'WEAK_PASSWORD', message: 'رمز مدیر حداقل باید ۸ کاراکتر باشد.' });
  const admin = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(req.admin.id);
  if (!verifyPassword(current, admin.password_hash)) return res.status(400).json({ error: 'WRONG_PASSWORD', message: 'رمز فعلی اشتباه است.' });
  db.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').run(hashPassword(nextPw), req.admin.id);
  logAudit(req, 'admin.password_change', 'admin', req.admin.id, 'تغییر رمز عبور مدیر');
  res.json({ ok: true });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const kpis = {
    totalUsers: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    approvedKyc: db.prepare("SELECT COUNT(*) AS c FROM users WHERE kyc_status='approved'").get().c,
    pendingKyc: db.prepare("SELECT COUNT(*) AS c FROM kyc_submissions WHERE status='pending'").get().c,
    pendingDeposits: db.prepare("SELECT COUNT(*) AS c FROM wallet_deposits WHERE status='pending'").get().c,
    pendingDepositsSum: db.prepare("SELECT COALESCE(SUM(amount_toman),0) AS s FROM wallet_deposits WHERE status='pending'").get().s,
    approvedDepositsSum: db.prepare("SELECT COALESCE(SUM(amount_toman),0) AS s FROM wallet_deposits WHERE status='approved'").get().s,
    totalRevenue: db.prepare("SELECT COALESCE(SUM(amount_toman),0) AS s FROM vps_orders WHERE status IN ('pending','active','suspended')").get().s,
    pendingOrders: db.prepare("SELECT COUNT(*) AS c FROM vps_orders WHERE status='pending'").get().c,
    activeOrders: db.prepare("SELECT COUNT(*) AS c FROM vps_orders WHERE status='active'").get().c,
    openTickets: db.prepare("SELECT COUNT(*) AS c FROM tickets WHERE status IN ('open','customer_reply')").get().c,
    totalWalletFloat: db.prepare('SELECT COALESCE(SUM(wallet_balance),0) AS s FROM users').get().s,
    visitsToday: db.prepare("SELECT COUNT(*) AS c FROM visit_events WHERE substr(created_at,1,10)=date('now')").get().c,
    onlineNow: db.prepare("SELECT COUNT(DISTINCT visitor_hash) AS c FROM visit_events WHERE created_at >= datetime('now','-120 seconds')").get().c,
  };

  // Last 7 days chart
  const chart = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
    const dep = db.prepare("SELECT COALESCE(SUM(amount_toman),0) AS s FROM wallet_deposits WHERE status='approved' AND date(created_at)=?").get(d).s;
    const ord = db.prepare("SELECT COALESCE(SUM(amount_toman),0) AS s FROM vps_orders WHERE status!='cancelled' AND date(created_at)=?").get(d).s;
    chart.push({ date: d.slice(5), deposits: Math.round(dep / 1000000 * 100) / 100, orders: Math.round(ord / 1000000 * 100) / 100 });
  }

  const recentDeposits = db.prepare(
    `SELECT d.*, u.display_name, u.email FROM wallet_deposits d JOIN users u ON u.id=d.user_id ORDER BY d.created_at DESC LIMIT 6`
  ).all();
  const recentKyc = db.prepare(
    `SELECT k.*, u.email, u.display_name FROM kyc_submissions k JOIN users u ON u.id=k.user_id ORDER BY k.created_at DESC LIMIT 6`
  ).all();
  const recentOrders = db.prepare(
    `SELECT o.*, u.email, u.display_name FROM vps_orders o JOIN users u ON u.id=o.user_id ORDER BY o.created_at DESC LIMIT 6`
  ).all();
  const recentLogs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 10').all();

  res.json({ kpis, chart, recentDeposits, recentKyc, recentOrders, recentLogs });
});

// Admin Deposits
app.get('/api/admin/deposits', requireAdmin, (req, res) => {
  const status = req.query.status;
  const where = ['pending', 'approved', 'rejected'].includes(status) ? 'WHERE d.status = ?' : '';
  const rows = db.prepare(
    `SELECT d.*, u.display_name, u.email, u.wallet_balance, f.original_name, f.mime_type
     FROM wallet_deposits d
     JOIN users u ON u.id = d.user_id
     LEFT JOIN stored_files f ON f.id = d.receipt_file_id
     ${where}
     ORDER BY CASE WHEN d.status='pending' THEN 0 ELSE 1 END, d.created_at DESC`
  ).all(...(where ? [status] : []));
  res.json({ deposits: rows });
});

app.post('/api/admin/deposits/:id/review', requireAdmin, (req, res) => {
  try {
    const id = Number(req.params.id);
    const decision = req.body?.decision; // 'approve' | 'reject'
    const note = String(req.body?.admin_note || '').trim().slice(0, 500);
    if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'INVALID_DECISION' });

    inTransaction(() => {
      const dep = db.prepare('SELECT * FROM wallet_deposits WHERE id = ?').get(id);
      if (!dep) throw Object.assign(new Error('رسید یافت نشد.'), { status: 404 });
      if (dep.status !== 'pending') throw Object.assign(new Error('این رسید قبلاً بررسی شده است.'), { status: 409 });

      if (decision === 'approve') {
        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(dep.user_id);
        const override = req.body?.amount_toman !== undefined && req.body?.amount_toman !== '' ? Math.round(Number(req.body.amount_toman)) : null;
        const finalAmt = override && override >= 1000 ? override : Number(dep.amount_toman);
        db.prepare('UPDATE wallet_deposits SET amount_toman = ? WHERE id = ?').run(finalAmt, id);
        const newBalance = Number(user.wallet_balance) + finalAmt;
        db.prepare("UPDATE users SET wallet_balance = ?, updated_at = datetime('now') WHERE id = ?").run(newBalance, dep.user_id);
        db.prepare(
          `UPDATE wallet_deposits SET status='approved', admin_note=?, reviewed_by=?, reviewed_at=datetime('now'), updated_at=datetime('now') WHERE id=?`
        ).run(note, req.admin.id, id);
        db.prepare(
          `INSERT INTO wallet_transactions (user_id, type, amount_toman, balance_after, reference_type, reference_id, description)
           VALUES (?, 'deposit', ?, ?, 'deposit', ?, ?)`
        ).run(dep.user_id, finalAmt, newBalance, String(id), `تأیید شارژ کیف پول کارت‌به‌کارت${dep.tracking_code ? ' (پیگیری: ' + dep.tracking_code + ')' : ''}`);
        logAudit(req, 'deposit.approve', 'deposit', id, `مبلغ ${finalAmt} تومان برای کاربر #${dep.user_id}`);
      } else {
        db.prepare(
          `UPDATE wallet_deposits SET status='rejected', admin_note=?, reviewed_by=?, reviewed_at=datetime('now'), updated_at=datetime('now') WHERE id=?`
        ).run(note || 'رسید مورد تأیید قرار نگرفت.', req.admin.id, id);
        logAudit(req, 'deposit.reject', 'deposit', id, note || 'رد رسید');
      }
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'REVIEW_ERROR', message: err.message });
  }
});

// Admin KYC
app.get('/api/admin/kyc', requireAdmin, (req, res) => {
  const status = req.query.status;
  const where = ['pending', 'approved', 'rejected'].includes(status) ? 'WHERE k.status = ?' : '';
  const rows = db.prepare(
    `SELECT k.*, u.email, u.display_name, u.kyc_status AS user_kyc_status, f.original_name, f.mime_type
     FROM kyc_submissions k
     JOIN users u ON u.id = k.user_id
     LEFT JOIN stored_files f ON f.id = k.document_file_id
     ${where}
     ORDER BY CASE WHEN k.status='pending' THEN 0 ELSE 1 END, k.created_at DESC`
  ).all(...(where ? [status] : []));
  res.json({ submissions: rows });
});

app.post('/api/admin/kyc/:id/review', requireAdmin, (req, res) => {
  try {
    const id = Number(req.params.id);
    const decision = req.body?.decision; // 'approve' | 'reject'
    const note = String(req.body?.admin_note || '').trim().slice(0, 500);
    if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'INVALID_DECISION' });

    inTransaction(() => {
      const kyc = db.prepare('SELECT * FROM kyc_submissions WHERE id = ?').get(id);
      if (!kyc) throw Object.assign(new Error('درخواست احراز هویت یافت نشد.'), { status: 404 });
      const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
      db.prepare(
        `UPDATE kyc_submissions SET status=?, admin_note=?, reviewed_by=?, reviewed_at=datetime('now'), updated_at=datetime('now') WHERE id=?`
      ).run(nextStatus, note, req.admin.id, id);
      db.prepare("UPDATE users SET kyc_status=?, updated_at=datetime('now') WHERE id=?").run(nextStatus, kyc.user_id);
      logAudit(req, `kyc.${decision}`, 'kyc', id, `کاربر #${kyc.user_id} — ${kyc.first_name} ${kyc.last_name}`);
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'KYC_REVIEW_ERROR', message: err.message });
  }
});

// Admin Plans & OS
app.get('/api/admin/plans', requireAdmin, (_req, res) => {
  res.json({
    plans: db.prepare('SELECT * FROM vps_plans ORDER BY sort_order ASC, id ASC').all(),
    os_images: db.prepare('SELECT * FROM os_images ORDER BY sort_order ASC, id ASC').all(),
  });
});

app.post('/api/admin/plans', requireAdmin, (req, res) => {
  const b = req.body || {};
  const slug = String(b.slug || `plan-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const id = db.prepare(
    `INSERT INTO vps_plans (slug, name, badge, description, location, location_code, network_stack, ram_mb, vcpu, ssd_gb, transfer_tb, price_toman, competitor_price_toman, competitor_note, windows_supported, windows_extra_toman, is_popular, is_active, sort_order)
     VALUES (?, ?, ?, ?, ?, 'US', 'Dual-stack IPv4 + IPv6', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    slug, String(b.name || 'پلن جدید'), String(b.badge || ''), String(b.description || ''),
    String(b.location || 'آمریکا — اوهایو (US-East)'),
    Number(b.ram_mb || 1024), Number(b.vcpu || 2), Number(b.ssd_gb || 40), Number(b.transfer_tb || 2),
    Number(b.price_toman || 0), Number(b.competitor_price_toman || 0), String(b.competitor_note || ''),
    b.windows_supported ? 1 : 0, Number(b.windows_extra_toman || 0),
    b.is_popular ? 1 : 0, b.is_active === false ? 0 : 1, Number(b.sort_order || 10)
  ).lastInsertRowid;
  logAudit(req, 'plan.create', 'plan', id, String(b.name || slug));
  res.status(201).json({ plan: db.prepare('SELECT * FROM vps_plans WHERE id = ?').get(id) });
});

app.put('/api/admin/plans/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  db.prepare(
    `UPDATE vps_plans SET name=?, badge=?, description=?, location=?, ram_mb=?, vcpu=?, ssd_gb=?, transfer_tb=?, price_toman=?, competitor_price_toman=?, competitor_note=?, windows_supported=?, windows_extra_toman=?, is_popular=?, is_active=?, sort_order=?, updated_at=datetime('now') WHERE id=?`
  ).run(
    String(b.name || ''), String(b.badge || ''), String(b.description || ''), String(b.location || ''),
    Number(b.ram_mb || 512), Number(b.vcpu || 2), Number(b.ssd_gb || 20), Number(b.transfer_tb || 1),
    Number(b.price_toman || 0), Number(b.competitor_price_toman || 0), String(b.competitor_note || ''),
    b.windows_supported ? 1 : 0, Number(b.windows_extra_toman || 0),
    b.is_popular ? 1 : 0, b.is_active ? 1 : 0, Number(b.sort_order || 0), id
  );
  logAudit(req, 'plan.update', 'plan', id, `${b.name} — ${b.price_toman} تومان`);
  res.json({ plan: db.prepare('SELECT * FROM vps_plans WHERE id = ?').get(id) });
});

app.delete('/api/admin/plans/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM vps_plans WHERE id = ?').run(id);
  logAudit(req, 'plan.delete', 'plan', id, '');
  res.json({ ok: true });
});

app.post('/api/admin/plans/bulk-adjust', requireAdmin, (req, res) => {
  const percent = Number(req.body?.percent || 0);
  if (!Number.isFinite(percent) || percent < -80 || percent > 300) {
    return res.status(400).json({ error: 'INVALID_PERCENT', message: 'درصد تغییر باید بین ۸۰- تا ۳۰۰+ باشد.' });
  }
  const factor = 1 + percent / 100;
  db.prepare(`UPDATE vps_plans SET price_toman = MAX(100000, ROUND((price_toman * ?) / 10000) * 10000), updated_at = datetime('now')`).run(factor);
  logAudit(req, 'plan.bulk_adjust', 'plan', 'all', `تغییر ${percent}% روی همه پلن‌ها`);
  res.json({ ok: true, plans: db.prepare('SELECT * FROM vps_plans ORDER BY sort_order ASC').all() });
});

app.post('/api/admin/os', requireAdmin, (req, res) => {
  const b = req.body || {};
  const slug = String(b.slug || `os-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const id = db.prepare(
    `INSERT INTO os_images (slug, name, family, version, min_ram_mb, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(slug, String(b.name || ''), b.family === 'windows' ? 'windows' : 'linux', String(b.version || ''), Number(b.min_ram_mb || 512), 1, Number(b.sort_order || 20)).lastInsertRowid;
  res.status(201).json({ os: db.prepare('SELECT * FROM os_images WHERE id=?').get(id) });
});

app.put('/api/admin/os/:id', requireAdmin, (req, res) => {
  const b = req.body || {};
  db.prepare('UPDATE os_images SET name=?, family=?, version=?, min_ram_mb=?, is_active=?, sort_order=? WHERE id=?')
    .run(String(b.name || ''), b.family === 'windows' ? 'windows' : 'linux', String(b.version || ''), Number(b.min_ram_mb || 512), b.is_active ? 1 : 0, Number(b.sort_order || 0), Number(req.params.id));
  res.json({ ok: true });
});

app.delete('/api/admin/os/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM os_images WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Admin Orders
app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const status = req.query.status;
  const where = ['pending', 'active', 'suspended', 'cancelled'].includes(status) ? 'WHERE o.status = ?' : '';
  const orders = db.prepare(
    `SELECT o.*, u.display_name, u.email FROM vps_orders o JOIN users u ON u.id = o.user_id ${where}
     ORDER BY CASE WHEN o.status='pending' THEN 0 ELSE 1 END, o.created_at DESC`
  ).all(...(where ? [status] : []));
  res.json({ orders });
});

app.put('/api/admin/orders/:id', requireAdmin, (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    inTransaction(() => {
      const ord = db.prepare('SELECT * FROM vps_orders WHERE id = ?').get(id);
      if (!ord) throw Object.assign(new Error('سفارش یافت نشد.'), { status: 404 });
      const nextStatus = ['pending', 'active', 'suspended', 'cancelled'].includes(b.status) ? b.status : ord.status;
      const expiresAt = b.expires_at || (nextStatus === 'active' && !ord.expires_at ? addDaysIso(ord.billing_months * 30) : ord.expires_at);
      db.prepare(
        `UPDATE vps_orders SET status=?, ip_address=?, ipv6_address=?, username=?, server_password=?, console_url=?, admin_notes=?, expires_at=?, updated_at=datetime('now') WHERE id=?`
      ).run(
        nextStatus, String(b.ip_address || '').trim(), String(b.ipv6_address || '').trim(),
        String(b.username || '').trim(), String(b.server_password || '').trim(),
        String(b.console_url || '').trim(), String(b.admin_notes || '').trim(),
        expiresAt, id
      );
      if (b.refund && nextStatus === 'cancelled' && ord.status !== 'cancelled') {
        const user = db.prepare('SELECT * FROM users WHERE id=?').get(ord.user_id);
        const newBal = Number(user.wallet_balance) + Number(ord.amount_toman);
        db.prepare("UPDATE users SET wallet_balance=?, updated_at=datetime('now') WHERE id=?").run(newBal, ord.user_id);
        db.prepare(
          `INSERT INTO wallet_transactions (user_id, type, amount_toman, balance_after, reference_type, reference_id, description)
           VALUES (?, 'refund', ?, ?, 'order', ?, ?)`
        ).run(ord.user_id, ord.amount_toman, newBal, ord.order_code, `بازگشت وجه لغو سفارش ${ord.order_code}`);
      }
      logAudit(req, 'order.update', 'order', ord.order_code, `وضعیت: ${nextStatus}${b.refund ? ' + بازگشت وجه' : ''}`);
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'ORDER_UPDATE_ERROR', message: err.message });
  }
});

// Admin Users
app.get('/api/admin/users', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim();
  const where = q ? 'WHERE email LIKE ? OR display_name LIKE ?' : '';
  const users = db.prepare(
    `SELECT u.id, u.email, u.display_name, u.wallet_balance, u.kyc_status, u.is_banned, u.ban_reason, u.profile_completed, u.last_login_at, u.created_at,
     (SELECT COUNT(*) FROM vps_orders o WHERE o.user_id=u.id) AS orders_count
     FROM users u ${where} ORDER BY u.created_at DESC`
  ).all(...(q ? [`%${q}%`, `%${q}%`] : []));
  res.json({ users });
});

app.post('/api/admin/users/:id/wallet', requireAdmin, (req, res) => {
  try {
    const uid = Number(req.params.id);
    const amount = Math.floor(Number(toAsciiDigits(req.body?.amount_toman || '0').replace(/[^\d]/g, '')));
    const kind = req.body?.kind === 'debit' ? 'debit' : 'credit';
    const reason = String(req.body?.reason || '').trim() || 'تعدیل دستی توسط مدیریت';
    if (!amount || amount <= 0) return res.status(400).json({ error: 'INVALID_AMOUNT', message: 'مبلغ معتبر وارد کنید.' });
    inTransaction(() => {
      const user = db.prepare('SELECT * FROM users WHERE id=?').get(uid);
      if (!user) throw Object.assign(new Error('کاربر یافت نشد.'), { status: 404 });
      const delta = kind === 'debit' ? -amount : amount;
      const newBal = Math.max(0, Number(user.wallet_balance) + delta);
      const actualDelta = newBal - Number(user.wallet_balance);
      db.prepare("UPDATE users SET wallet_balance=?, updated_at=datetime('now') WHERE id=?").run(newBal, uid);
      db.prepare(
        `INSERT INTO wallet_transactions (user_id, type, amount_toman, balance_after, reference_type, reference_id, description)
         VALUES (?, ?, ?, ?, 'admin', ?, ?)`
      ).run(uid, kind === 'debit' ? 'admin_debit' : 'admin_credit', actualDelta, newBal, String(req.admin.id), reason);
      logAudit(req, `user.wallet_${kind}`, 'user', uid, `${actualDelta} تومان — ${reason}`);
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'WALLET_ADJ_ERROR', message: err.message });
  }
});

app.post('/api/admin/users/:id/status', requireAdmin, (req, res) => {
  const uid = Number(req.params.id);
  const b = req.body || {};
  if (typeof b.is_banned === 'boolean') {
    db.prepare("UPDATE users SET is_banned=?, ban_reason=?, updated_at=datetime('now') WHERE id=?")
      .run(b.is_banned ? 1 : 0, String(b.ban_reason || ''), uid);
    logAudit(req, b.is_banned ? 'user.ban' : 'user.unban', 'user', uid, String(b.ban_reason || ''));
  }
  if (['not_submitted', 'pending', 'approved', 'rejected'].includes(b.kyc_status)) {
    db.prepare("UPDATE users SET kyc_status=?, updated_at=datetime('now') WHERE id=?").run(b.kyc_status, uid);
    logAudit(req, 'user.kyc_override', 'user', uid, b.kyc_status);
  }
  res.json({ ok: true });
});

// Admin Tickets
app.get('/api/admin/tickets', requireAdmin, (req, res) => {
  const status = req.query.status;
  const where = ['open', 'answered', 'customer_reply', 'closed'].includes(status) ? 'WHERE t.status = ?' : '';
  const tickets = db.prepare(
    `SELECT t.*, u.display_name, u.email FROM tickets t JOIN users u ON u.id = t.user_id ${where}
     ORDER BY CASE WHEN t.status IN ('open','customer_reply') THEN 0 ELSE 1 END, t.updated_at DESC`
  ).all(...(where ? [status] : []));
  res.json({ tickets });
});

app.get('/api/admin/tickets/:id', requireAdmin, (req, res) => {
  const ticket = db.prepare(
    'SELECT t.*, u.display_name, u.email FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.id=?'
  ).get(Number(req.params.id));
  if (!ticket) return res.status(404).json({ error: 'NOT_FOUND' });
  const messages = db.prepare(
    `SELECT m.*, f.original_name, f.mime_type FROM ticket_messages m LEFT JOIN stored_files f ON f.id=m.attachment_file_id WHERE m.ticket_id=? ORDER BY m.created_at ASC`
  ).all(ticket.id);
  res.json({ ticket, messages });
});

app.post('/api/admin/tickets/:id/reply', requireAdmin, (req, res) => {
  const tid = Number(req.params.id);
  const body = String(req.body?.body || '').trim();
  if (!body) return res.status(400).json({ error: 'EMPTY', message: 'متن پاسخ را وارد کنید.' });
  inTransaction(() => {
    db.prepare(
      `INSERT INTO ticket_messages (ticket_id, sender_type, sender_id, sender_name, body)
       VALUES (?, 'admin', ?, ?, ?)`
    ).run(tid, req.admin.id, req.admin.full_name || 'پشتیبانی ابرین', body);
    db.prepare("UPDATE tickets SET status='answered', updated_at=datetime('now') WHERE id=?").run(tid);
  });
  logAudit(req, 'ticket.reply', 'ticket', tid, '');
  res.json({ ok: true });
});

app.patch('/api/admin/tickets/:id', requireAdmin, (req, res) => {
  const status = req.body?.status;
  if (!['open', 'answered', 'customer_reply', 'closed'].includes(status)) return res.status(400).json({ error: 'INVALID' });
  db.prepare("UPDATE tickets SET status=?, updated_at=datetime('now') WHERE id=?").run(status, Number(req.params.id));
  res.json({ ok: true });
});

// Admin Transactions & Audit Logs
app.get('/api/admin/transactions', requireAdmin, (_req, res) => {
  const transactions = db.prepare(
    `SELECT t.*, u.display_name, u.email FROM wallet_transactions t JOIN users u ON u.id=t.user_id ORDER BY t.created_at DESC LIMIT 200`
  ).all();
  res.json({ transactions });
});

app.get('/api/admin/audit-logs', requireAdmin, (_req, res) => {
  res.json({ logs: db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150').all() });
});

// Admin FAQs & Blog
app.get('/api/admin/faqs', requireAdmin, (_req, res) => {
  res.json({ faqs: db.prepare('SELECT * FROM faqs ORDER BY sort_order ASC, id ASC').all() });
});
app.post('/api/admin/faqs', requireAdmin, (req, res) => {
  const b = req.body || {};
  const id = db.prepare('INSERT INTO faqs (question, answer, category, is_active, sort_order) VALUES (?, ?, ?, ?, ?)')
    .run(String(b.question || ''), String(b.answer || ''), String(b.category || 'general'), b.is_active === false ? 0 : 1, Number(b.sort_order || 10)).lastInsertRowid;
  res.status(201).json({ id });
});
app.put('/api/admin/faqs/:id', requireAdmin, (req, res) => {
  const b = req.body || {};
  db.prepare("UPDATE faqs SET question=?, answer=?, category=?, is_active=?, sort_order=?, updated_at=datetime('now') WHERE id=?")
    .run(String(b.question || ''), String(b.answer || ''), String(b.category || 'general'), b.is_active ? 1 : 0, Number(b.sort_order || 0), Number(req.params.id));
  res.json({ ok: true });
});
app.delete('/api/admin/faqs/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM faqs WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/admin/blog', requireAdmin, (_req, res) => {
  res.json({ posts: db.prepare('SELECT * FROM blog_posts ORDER BY created_at DESC').all() });
});
app.post('/api/admin/blog', requireAdmin, (req, res) => {
  const b = req.body || {};
  const slug = String(b.slug || `post-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const id = db.prepare(
    `INSERT INTO blog_posts (slug, title, excerpt, content_html, meta_title, meta_description, keywords, reading_minutes, is_published)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(slug, String(b.title || ''), String(b.excerpt || ''), String(b.content_html || ''), String(b.meta_title || ''), String(b.meta_description || ''), String(b.keywords || ''), Number(b.reading_minutes || 4), b.is_published === false ? 0 : 1).lastInsertRowid;
  logAudit(req, 'blog.create', 'blog', slug, String(b.title || ''));
  res.status(201).json({ id });
});
app.put('/api/admin/blog/:id', requireAdmin, (req, res) => {
  const b = req.body || {};
  db.prepare(
    `UPDATE blog_posts SET slug=?, title=?, excerpt=?, content_html=?, meta_title=?, meta_description=?, keywords=?, reading_minutes=?, is_published=?, updated_at=datetime('now') WHERE id=?`
  ).run(String(b.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '-'), String(b.title || ''), String(b.excerpt || ''), String(b.content_html || ''), String(b.meta_title || ''), String(b.meta_description || ''), String(b.keywords || ''), Number(b.reading_minutes || 4), b.is_published ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
});
app.delete('/api/admin/blog/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM blog_posts WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Admin Settings & Backup
app.get('/api/admin/settings', requireAdmin, (_req, res) => {
  res.json({ settings: getSettingsMap(db) });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const incoming = req.body?.settings || {};
  const stmt = db.prepare("INSERT INTO settings (`key`, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(`key`) DO UPDATE SET value=excluded.value, updated_at=datetime('now')");
  inTransaction(() => {
    for (const [k, v] of Object.entries(incoming)) {
      if (/^[a-z0-9_]+$/.test(k)) stmt.run(k, String(v ?? ''));
    }
  });
  logAudit(req, 'settings.update', 'settings', 'global', Object.keys(incoming).join(', '));
  res.json({ ok: true, settings: getSettingsMap(db) });
});

// /api/admin/backup* routes are registered in backup-routes.mjs

// --- SEO Files ---
app.get('/sitemap.xml', (_req, res) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(renderSitemapXml(db));
});

app.get('/robots.txt', (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(renderRobotsTxt(db));
});

// --- Preview-only direct download for the cPanel deploy bundle (not in php-backend) ---
app.get('/unlimited313-cpanel-deploy.zip', (_req, res) => {
  const zipPath = path.join(ROOT, 'deploy', 'unlimited313-cpanel-deploy.zip');
  if (!fs.existsSync(zipPath)) {
    return res.status(404).send('Deploy zip not found. Run npm run package first.');
  }
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.download(zipPath, 'unlimited313-cpanel-deploy.zip');
});

app.get('/abrin-instagram-logo.png', (_req, res) => {
  const p = path.join(ROOT, 'assets', 'abrin-instagram-logo.png');
  if (!fs.existsSync(p)) return res.status(404).end();
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Content-Disposition', 'inline; filename="abrin-instagram-logo.png"');
  res.sendFile(p);
});
app.get('/abrin-logo-transparent.png', (_req, res) => {
  const p = path.join(ROOT, 'assets', 'abrin-logo-transparent.png');
  if (!fs.existsSync(p)) return res.status(404).end();
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Content-Disposition', 'inline; filename="abrin-logo-transparent.png"');
  res.sendFile(p);
});

// --- Preview-only Instagram Reels #1 Motion-Graphics Studio & Video Exporter ---
app.get('/reel-01', (_req, res) => {
  const p = path.join(ROOT, 'assets', 'reel-01-motion.html');
  if (!fs.existsSync(p)) return res.status(404).end();
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(p);
});
app.get('/reel-assets/audio/s:num.mp3', (req, res) => {
  const n = String(req.params.num || '');
  if (!/^[1-6]$/.test(n)) return res.status(400).end();
  const p = path.join(ROOT, 'assets', `reel-01-s${n}.mp3`);
  if (!fs.existsSync(p)) return res.status(404).end();
  res.setHeader('Content-Type', 'audio/mpeg');
  res.sendFile(p);
});
app.get('/reel-assets/img/:file', (req, res) => {
  const map = {
    'logo.svg': path.join(ROOT, 'site', 'public', 'logo-abrin.svg'),
    '3d-shield-core.webp': path.join(ROOT, 'site', 'public', '3d-shield-core.webp'),
    '3d-globe-network.webp': path.join(ROOT, 'site', 'public', '3d-globe-network.webp'),
    '3d-server-cube.webp': path.join(ROOT, 'site', 'public', '3d-server-cube.webp'),
  };
  const p = map[req.params.file];
  if (!p || !fs.existsSync(p)) return res.status(404).end();
  res.sendFile(p);
});
app.get('/reel-assets/fonts/:file', (req, res) => {
  const map = {
    'ar-400.woff2': 'vazirmatn-arabic-400-normal.woff2',
    'ar-600.woff2': 'vazirmatn-arabic-600-normal.woff2',
    'ar-700.woff2': 'vazirmatn-arabic-700-normal.woff2',
    'ar-800.woff2': 'vazirmatn-arabic-800-normal.woff2',
    'ar-900.woff2': 'vazirmatn-arabic-900-normal.woff2',
    'la-700.woff2': 'vazirmatn-latin-700-normal.woff2',
    'la-900.woff2': 'vazirmatn-latin-900-normal.woff2',
  };
  const fname = map[req.params.file];
  if (!fname) return res.status(404).end();
  const p = path.join(ROOT, 'site', 'node_modules', '@fontsource', 'vazirmatn', 'files', fname);
  if (!fs.existsSync(p)) return res.status(404).end();
  res.setHeader('Content-Type', 'font/woff2');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(p);
});

// Register backup/restore routes before parameterized /export/:entity, then extended admin routes
registerBackupRoutes(app, { db, requireAdmin, getAdminPermissions, getSettingsMap, logAudit, STORAGE_DIR: DATA_DIR, DATA_FILE: DB_PATH });
registerExtraRoutes(app, { db, requireUser, requireAdmin, inTransaction, hashPassword, logAudit, getSettingsMap, STORAGE_DIR: DATA_DIR, DATA_FILE: DB_PATH });
registerAnalyticsRoutes(app, { db, requireAdmin, getAdminPermissions, logAudit });
registerFreeApiRoutes(app, { requireAdmin });

// --- Serve Separate Admin Panel at /admin ---
app.use('/admin/assets', express.static(path.join(ADMIN_HTML, 'assets'), { maxAge: '7d' }));
app.get(['/admin', '/admin/*'], (req, res, next) => {
  if (req.path === '/admin') return res.redirect(301, '/admin/');
  const candidate = path.join(ADMIN_HTML, req.path.slice('/admin/'.length));
  if (req.path !== '/admin/' && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return res.sendFile(candidate);
  }
  const idx = path.join(ADMIN_HTML, 'index.html');
  if (!fs.existsSync(idx)) return res.status(503).send('Admin panel not built yet.');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.sendFile(idx);
});

// --- Serve Main Site static assets (excluding _storage and index.html so SSR runs) ---
app.use((req, res, next) => {
  if (req.path.startsWith('/_storage') || req.path.endsWith('.php') || req.path.endsWith('.sql')) {
    return res.status(403).send('Forbidden');
  }
  next();
});
app.use(express.static(PUBLIC_HTML, { index: false, maxAge: '7d' }));

// --- Main Site SSR SEO HTML injection ---
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'NOT_FOUND' });
  const idxPath = path.join(PUBLIC_HTML, 'index.html');
  if (!fs.existsSync(idxPath)) return res.status(503).send('Site not built yet. Run npm run build.');
  let html = fs.readFileSync(idxPath, 'utf8');
  const { head, body, robots } = renderSeoPayload(db, req.path);
  html = html.replace('<!--SSR_HEAD-->', head).replace('<!--SSR_BODY-->', body);
  if (robots.includes('noindex')) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// Global error handler (incl. multer file size)
app.use((err, _req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'FILE_TOO_LARGE', message: 'حداکثر حجم مجاز هر فایل ۵ مگابایت است.' });
  }
  res.status(err?.status || 500).json({ error: 'SERVER_ERROR', message: err?.message || 'خطای داخلی سرور.' });
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`AbrinCloud preview server listening on http://0.0.0.0:${PORT}`);
});
