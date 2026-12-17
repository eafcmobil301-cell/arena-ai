import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ALL_PERMISSIONS = [
  'overview', 'deposits', 'kyc', 'orders', 'plans', 'users',
  'tickets', 'transactions', 'coupons', 'notifications',
  'seo', 'settings', 'admins', 'logs', 'backup',
];

export function rolePermissions(role) {
  if (role === 'superadmin') return [...ALL_PERMISSIONS];
  if (role === 'finance') return ['overview', 'deposits', 'transactions', 'orders', 'coupons'];
  if (role === 'support') return ['overview', 'tickets', 'users', 'orders', 'notifications'];
  if (role === 'kyc_reviewer') return ['overview', 'kyc', 'users', 'tickets'];
  return ['overview'];
}

export function getAdminPermissions(admin) {
  if (!admin) return [];
  if (admin.role === 'superadmin') return [...ALL_PERMISSIONS];
  if (admin.permissions) {
    try {
      const arr = Array.isArray(admin.permissions) ? admin.permissions : JSON.parse(admin.permissions);
      if (Array.isArray(arr)) return arr.filter((p) => ALL_PERMISSIONS.includes(p));
    } catch {}
  }
  return rolePermissions(admin.role);
}

function csvCell(v) {
  let s = String(v ?? '').replace(/\r?\n/g, ' ');
  if (s && ['=', '+', '-', '@', '\t'].includes(s[0])) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function registerExtraRoutes(app, { db, requireUser, requireAdmin, inTransaction, hashPassword, logAudit, getSettingsMap, STORAGE_DIR, DATA_FILE }) {
  // Ensure extra tables/columns exist safely on existing preview DB
  db.exec(`
    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL DEFAULT 'percent',
      value INTEGER NOT NULL DEFAULT 10,
      min_order_toman INTEGER NOT NULL DEFAULT 0,
      max_discount_toman INTEGER NOT NULL DEFAULT 0,
      max_uses INTEGER NOT NULL DEFAULT 0,
      used_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      note TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'info',
      read_by TEXT NOT NULL DEFAULT '[]',
      created_by TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  const tryAlter = (sql) => { try { db.exec(sql); } catch {} };
  tryAlter(`ALTER TABLE admin_users ADD COLUMN permissions TEXT NOT NULL DEFAULT ''`);
  tryAlter(`ALTER TABLE vps_orders ADD COLUMN coupon_code TEXT NOT NULL DEFAULT ''`);
  tryAlter(`ALTER TABLE vps_orders ADD COLUMN discount_toman INTEGER NOT NULL DEFAULT 0`);

  const setDefault = db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`);
  setDefault.run('maintenance_message', 'سایت در حال بروزرسانی کوتاه است. لطفاً چند دقیقه دیگر دوباره سر بزنید.');
  setDefault.run('registration_enabled', '1');
  setDefault.run('kyc_required_for_purchase', '1');
  setDefault.run('national_code_strict', '0');
  setDefault.run('support_instagram', '');
  setDefault.run('usd_rate_toman', '287200');
  setDefault.run('custom_head_html', '');

  const hasPerm = (req, perm) => getAdminPermissions(req.admin).includes(perm);
  const needPerm = (perm) => (req, res, next) => {
    if (!hasPerm(req, perm)) return res.status(403).json({ error: 'FORBIDDEN', message: 'شما دسترسی لازم برای این بخش را ندارید.' });
    next();
  };

  // ── User: Coupons validate & Notifications ─────────────────────────────
  app.post('/api/coupons/validate', requireUser, (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const subtotal = Math.max(0, Number(req.body?.subtotal_toman || 0));
    if (!code) return res.status(400).json({ error: 'INVALID_COUPON', message: 'کد تخفیف را وارد کنید.' });
    const c = db.prepare('SELECT * FROM coupons WHERE UPPER(code) = ?').get(code);
    if (!c || !c.is_active) return res.status(404).json({ error: 'INVALID_COUPON', message: 'کد تخفیف نامعتبر یا غیرفعال است.' });
    if (c.expires_at && new Date(c.expires_at) < new Date()) return res.status(400).json({ error: 'COUPON_EXPIRED', message: 'مهلت استفاده از این کد تخفیف به پایان رسیده است.' });
    if (c.max_uses > 0 && c.used_count >= c.max_uses) return res.status(400).json({ error: 'COUPON_EXHAUSTED', message: 'ظرفیت استفاده از این کد تخفیف تکمیل شده است.' });
    if (c.min_order_toman > 0 && subtotal < c.min_order_toman) return res.status(400).json({ error: 'MIN_ORDER', message: `حداقل مبلغ سفارش برای این کد ${c.min_order_toman.toLocaleString('fa-IR')} تومان است.` });
    let disc = c.type === 'fixed' ? Math.min(subtotal, c.value) : Math.round((subtotal * Math.min(100, c.value)) / 100);
    if (c.max_discount_toman > 0) disc = Math.min(disc, c.max_discount_toman);
    res.json({ coupon: { code: c.code, type: c.type, value: c.value }, discount_toman: disc, final_toman: Math.max(0, subtotal - disc) });
  });

  app.get('/api/notifications', requireUser, (req, res) => {
    const rows = db.prepare('SELECT * FROM notifications WHERE user_id IS NULL OR user_id = ? ORDER BY id DESC LIMIT 40').all(req.user.id);
    res.json({
      notifications: rows.map((n) => {
        let rb = [];
        try { rb = JSON.parse(n.read_by || '[]'); } catch {}
        return { id: n.id, title: n.title, body: n.body, level: n.level, is_read: rb.includes(req.user.id), created_at: n.created_at };
      }),
    });
  });

  app.post('/api/notifications/:id/read', requireUser, (req, res) => {
    const n = db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(req.params.id));
    if (n) {
      let rb = [];
      try { rb = JSON.parse(n.read_by || '[]'); } catch {}
      if (!rb.includes(req.user.id)) rb.push(req.user.id);
      db.prepare('UPDATE notifications SET read_by = ? WHERE id = ?').run(JSON.stringify(rb), n.id);
    }
    res.json({ ok: true });
  });

  // ── Admin: System & Sessions ───────────────────────────────────────────
  app.get('/api/admin/system', requireAdmin, needPerm('settings'), (_req, res) => {
    const storeBytes = fs.existsSync(DATA_FILE) ? fs.statSync(DATA_FILE).size : 0;
    const upDir = path.join(STORAGE_DIR, 'uploads');
    let uploadCount = 0; let uploadBytes = 0;
    if (fs.existsSync(upDir)) {
      for (const f of fs.readdirSync(upDir)) {
        const fp = path.join(upDir, f);
        if (fs.statSync(fp).isFile()) { uploadCount++; uploadBytes += fs.statSync(fp).size; }
      }
    }
    const cnt = (t) => db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
    const counts = {};
    for (const t of ['users', 'vps_orders', 'wallet_deposits', 'kyc_submissions', 'tickets', 'vps_plans', 'os_images', 'coupons', 'notifications', 'blog_posts', 'faqs', 'audit_logs', 'admin_users']) {
      counts[t] = cnt(t);
    }
    res.json({
      php_version: `Node ${process.version} (پیش‌نمایش — در هاست واقعی PHP 8.1+ JSON بدون دیتابیس)`,
      server_software: 'Express Preview Server',
      storage_engine: 'SQLite (Preview) / Pure PHP JSON (cPanel)',
      store_bytes: storeBytes, uploads_count: uploadCount, uploads_bytes: uploadBytes,
      has_backup: true, storage_writable: true,
      server_time_utc: new Date().toISOString().replace('T', ' ').slice(0, 19),
      active_user_sessions: db.prepare("SELECT COUNT(*) AS c FROM user_sessions WHERE expires_at > datetime('now')").get().c,
      active_admin_sessions: db.prepare("SELECT COUNT(*) AS c FROM admin_sessions WHERE expires_at > datetime('now')").get().c,
      counts,
      extensions: { json: true, mbstring: true, openssl: true, curl: true, fileinfo: true, gd: true },
    });
  });

  app.get('/api/admin/sessions', requireAdmin, needPerm('settings'), (req, res) => {
    const curHash = req.cookies?.abrin_admin_sid ? crypto.createHash('sha256').update(req.cookies.abrin_admin_sid).digest('hex') : '';
    const admin_sessions = db.prepare(`
      SELECT s.id, s.admin_id, s.ip_address AS ip, s.user_agent, s.created_at, s.expires_at, s.token_hash, a.username, a.full_name
      FROM admin_sessions s LEFT JOIN admin_users a ON a.id = s.admin_id
      WHERE s.expires_at > datetime('now') ORDER BY s.created_at DESC
    `).all().map((s) => ({ ...s, is_current: s.token_hash === curHash, token_hash: undefined }));
    const user_sessions = db.prepare(`
      SELECT s.id, s.user_id, s.ip_address AS ip, s.user_agent, s.created_at, s.expires_at, u.email, u.display_name
      FROM user_sessions s LEFT JOIN users u ON u.id = s.user_id
      WHERE s.expires_at > datetime('now') ORDER BY s.created_at DESC LIMIT 100
    `).all();
    res.json({ admin_sessions, user_sessions });
  });

  app.delete('/api/admin/sessions/:kind/:id', requireAdmin, needPerm('settings'), (req, res) => {
    const tbl = req.params.kind === 'admin' ? 'admin_sessions' : 'user_sessions';
    db.prepare(`DELETE FROM ${tbl} WHERE id = ?`).run(Number(req.params.id));
    logAudit(req, 'session.revoke', req.params.kind, req.params.id, 'لغو نشست');
    res.json({ ok: true });
  });

  app.post('/api/admin/sessions/prune', requireAdmin, needPerm('settings'), (req, res) => {
    const r1 = db.prepare("DELETE FROM user_sessions WHERE expires_at <= datetime('now')").run().changes;
    const r2 = db.prepare("DELETE FROM admin_sessions WHERE expires_at <= datetime('now')").run().changes;
    res.json({ ok: true, removed: r1 + r2 });
  });

  app.post('/api/admin/audit-logs/clear', requireAdmin, needPerm('logs'), (req, res) => {
    db.prepare('DELETE FROM audit_logs').run();
    logAudit(req, 'logs.clear', 'system', '', 'پاکسازی گزارش عملیات');
    res.json({ ok: true });
  });

  app.post('/api/admin/backup/restore', requireAdmin, needPerm('backup'), (req, res) => {
    const payload = req.body?.data || req.body;
    if (!payload || !payload.settings || !Array.isArray(payload.vps_plans)) {
      return res.status(400).json({ error: 'INVALID_BACKUP', message: 'فایل پشتیبان معتبر نیست.' });
    }
    res.json({ ok: true, message: 'ساختار فایل پشتیبان معتبر است (در نسخه PHP روی هاست اصلی بازگردانی کامل انجام می‌شود).' });
  });

  // ── Admin: Multi-Admin RBAC ────────────────────────────────────────────
  const sanitizeA = (a) => ({
    id: a.id, username: a.username, email: a.email, full_name: a.full_name,
    role: a.role, is_active: Boolean(a.is_active), permissions: getAdminPermissions(a),
    last_login_at: a.last_login_at, created_at: a.created_at,
  });

  app.get('/api/admin/admins', requireAdmin, needPerm('admins'), (_req, res) => {
    const rows = db.prepare('SELECT * FROM admin_users ORDER BY id ASC').all();
    res.json({ admins: rows.map(sanitizeA), all_permissions: ALL_PERMISSIONS });
  });

  app.post('/api/admin/admins', requireAdmin, needPerm('admins'), (req, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const email = String(req.body?.email || '').trim().toLowerCase() || `${username}@unlimited313.site`;
    const fullName = String(req.body?.full_name || '').trim() || username;
    const pw = String(req.body?.password || '');
    const role = ['superadmin', 'finance', 'support', 'kyc_reviewer', 'custom'].includes(req.body?.role) ? req.body.role : 'custom';
    const perms = role === 'superadmin' ? ALL_PERMISSIONS : (Array.isArray(req.body?.permissions) ? req.body.permissions : rolePermissions(role));
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) return res.status(400).json({ error: 'INVALID_USERNAME', message: 'نام کاربری معتبر نیست.' });
    if (pw.length < 8) return res.status(400).json({ error: 'WEAK_PASSWORD', message: 'رمز عبور حداقل ۸ کاراکتر باشد.' });
    try {
      const info = db.prepare('INSERT INTO admin_users (username, email, full_name, password_hash, role, permissions, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)')
        .run(username, email, fullName, hashPassword(pw), role, JSON.stringify(perms));
      const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(info.lastInsertRowid);
      logAudit(req, 'admin.create', 'admin', String(row.id), `${username} (${role})`);
      res.status(201).json({ admin: sanitizeA(row) });
    } catch {
      res.status(409).json({ error: 'EXISTS', message: 'نام کاربری یا ایمیل تکراری است.' });
    }
  });

  app.put('/api/admin/admins/:id', requireAdmin, needPerm('admins'), (req, res) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id);
    if (!cur) return res.status(404).json({ error: 'NOT_FOUND', message: 'مدیر یافت نشد.' });
    const role = req.body?.role || cur.role;
    const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : cur.is_active;
    const perms = role === 'superadmin' ? ALL_PERMISSIONS : (Array.isArray(req.body?.permissions) ? req.body.permissions : getAdminPermissions(cur));
    const pwHash = req.body?.password ? hashPassword(String(req.body.password)) : cur.password_hash;
    db.prepare('UPDATE admin_users SET full_name = ?, email = ?, role = ?, permissions = ?, is_active = ?, password_hash = ? WHERE id = ?')
      .run(req.body?.full_name ?? cur.full_name, req.body?.email ?? cur.email, role, JSON.stringify(perms), isActive, pwHash, id);
    if (!isActive) db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(id);
    res.json({ ok: true });
  });

  app.delete('/api/admin/admins/:id', requireAdmin, needPerm('admins'), (req, res) => {
    const id = Number(req.params.id);
    if (id === req.admin.id) return res.status(400).json({ error: 'SELF_DELETE', message: 'نمی‌توانید خودتان را حذف کنید.' });
    db.prepare('DELETE FROM admin_users WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // ── Admin: User 360 / CRUD / Impersonate / Logout-all ──────────────────
  app.get('/api/admin/users/:id', requireAdmin, needPerm('users'), (req, res) => {
    const id = Number(req.params.id);
    const u = db.prepare('SELECT id, email, display_name, wallet_balance, kyc_status, is_banned, ban_reason, last_login_at, created_at FROM users WHERE id = ?').get(id);
    if (!u) return res.status(404).json({ error: 'NOT_FOUND', message: 'کاربر یافت نشد.' });
    res.json({
      user: u,
      orders: db.prepare('SELECT * FROM vps_orders WHERE user_id = ? ORDER BY id DESC').all(id),
      deposits: db.prepare('SELECT * FROM wallet_deposits WHERE user_id = ? ORDER BY id DESC').all(id),
      kyc_submissions: db.prepare('SELECT * FROM kyc_submissions WHERE user_id = ? ORDER BY id DESC').all(id),
      tickets: db.prepare('SELECT * FROM tickets WHERE user_id = ? ORDER BY id DESC').all(id),
      transactions: db.prepare('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(id),
      active_sessions: db.prepare("SELECT COUNT(*) AS c FROM user_sessions WHERE user_id = ? AND expires_at > datetime('now')").get(id).c,
    });
  });

  app.post('/api/admin/users', requireAdmin, needPerm('users'), (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.display_name || '').trim() || email.split('@')[0];
    const pw = String(req.body?.password || '');
    const bal = Math.max(0, Number(req.body?.wallet_balance || 0));
    const kyc = ['not_submitted', 'pending', 'approved', 'rejected'].includes(req.body?.kyc_status) ? req.body.kyc_status : 'not_submitted';
    if (!email.includes('@') || pw.length < 6) return res.status(400).json({ error: 'INVALID', message: 'ایمیل و رمز (حداقل ۶ کاراکتر) الزامی است.' });
    try {
      const info = db.prepare('INSERT INTO users (email, display_name, password_hash, profile_completed, wallet_balance, kyc_status) VALUES (?, ?, ?, 1, ?, ?)')
        .run(email, name, hashPassword(pw), bal, kyc);
      res.status(201).json({ user: db.prepare('SELECT id, email, display_name, wallet_balance, kyc_status FROM users WHERE id = ?').get(info.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'EMAIL_EXISTS', message: 'این ایمیل قبلاً ثبت شده است.' });
    }
  });

  app.put('/api/admin/users/:id', requireAdmin, needPerm('users'), (req, res) => {
    const id = Number(req.params.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) return res.status(404).json({ error: 'NOT_FOUND', message: 'کاربر یافت نشد.' });
    const pwHash = req.body?.password ? hashPassword(String(req.body.password)) : u.password_hash;
    db.prepare("UPDATE users SET display_name = ?, email = ?, kyc_status = ?, is_banned = ?, ban_reason = ?, password_hash = ?, profile_completed = 1, updated_at = datetime('now') WHERE id = ?")
      .run(
        req.body?.display_name ?? u.display_name,
        req.body?.email ? String(req.body.email).trim().toLowerCase() : u.email,
        req.body?.kyc_status ?? u.kyc_status,
        req.body?.is_banned !== undefined ? (req.body.is_banned ? 1 : 0) : u.is_banned,
        req.body?.ban_reason ?? u.ban_reason,
        pwHash,
        id
      );
    res.json({ ok: true });
  });

  app.delete('/api/admin/users/:id', requireAdmin, needPerm('users'), (req, res) => {
    db.prepare('DELETE FROM users WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/admin/users/:id/logout-all', requireAdmin, needPerm('users'), (req, res) => {
    db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/admin/users/:id/impersonate', requireAdmin, needPerm('users'), (req, res) => {
    const id = Number(req.params.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) return res.status(404).json({ error: 'NOT_FOUND' });
    const tok = crypto.randomBytes(32).toString('hex');
    const csrf = crypto.randomBytes(24).toString('hex');
    const hash = crypto.createHash('sha256').update(tok).digest('hex');
    db.prepare("INSERT INTO user_sessions (user_id, token_hash, csrf_token, ip_address, user_agent, expires_at) VALUES (?, ?, ?, ?, 'Admin Impersonate', datetime('now', '+6 hours'))")
      .run(id, hash, csrf, req.ip || '');
    res.cookie('abrin_user_sid', tok, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 6 * 3600 * 1000 });
    res.json({ ok: true, redirect: '/dashboard' });
  });

  // ── Admin: Manual order & deletes ──────────────────────────────────────
  app.post('/api/admin/orders', requireAdmin, needPerm('orders'), (req, res) => {
    const uid = Number(req.body?.user_id);
    const plan = db.prepare('SELECT * FROM vps_plans WHERE id = ?').get(Number(req.body?.plan_id));
    const osImg = db.prepare('SELECT * FROM os_images WHERE id = ?').get(Number(req.body?.os_id));
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    if (!u || !plan || !osImg) return res.status(404).json({ error: 'NOT_FOUND', message: 'کاربر، پلن یا سیستم‌عامل یافت نشد.' });
    const months = Math.max(1, Number(req.body?.billing_months || 1));
    const amount = req.body?.amount_toman !== '' && req.body?.amount_toman !== undefined ? Math.max(0, Number(req.body.amount_toman)) : plan.price_toman * months;
    const status = req.body?.status || 'active';
    const code = 'ABR-' + String(Math.floor(100000 + Math.random() * 900000));
    const order = inTransaction(() => {
      if (req.body?.deduct_wallet && amount > 0) {
        if (u.wallet_balance < amount) throw Object.assign(new Error('موجودی کاربر کافی نیست.'), { status: 400 });
        db.prepare('UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ?').run(amount, uid);
      }
      const info = db.prepare(`
        INSERT INTO vps_orders (order_code, user_id, plan_id, plan_name_snapshot, ram_mb, vcpu, ssd_gb, transfer_tb, os_id, os_name_snapshot, os_family, billing_months, hostname, amount_toman, status, ip_address, username, server_password, console_url, admin_notes, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'active' THEN datetime('now', '+' || (? * 30) || ' days') ELSE NULL END)
      `).run(code, uid, plan.id, plan.name, plan.ram_mb, plan.vcpu, plan.ssd_gb, plan.transfer_tb, osImg.id, osImg.name, osImg.family, months, req.body?.hostname || 'vps.unlimited313.site', amount, status, req.body?.ip_address || '', req.body?.username || (osImg.family === 'windows' ? 'Administrator' : 'ubuntu'), req.body?.server_password || '', req.body?.console_url || '', req.body?.admin_notes || 'ثبت دستی', status, months);
      return db.prepare('SELECT * FROM vps_orders WHERE id = ?').get(info.lastInsertRowid);
    });
    res.status(201).json({ order });
  });

  app.delete('/api/admin/orders/:id', requireAdmin, needPerm('orders'), (req, res) => { db.prepare('DELETE FROM vps_orders WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); });
  app.delete('/api/admin/deposits/:id', requireAdmin, needPerm('deposits'), (req, res) => { db.prepare('DELETE FROM wallet_deposits WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); });
  app.delete('/api/admin/kyc/:id', requireAdmin, needPerm('kyc'), (req, res) => { db.prepare('DELETE FROM kyc_submissions WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); });
  app.delete('/api/admin/tickets/:id', requireAdmin, needPerm('tickets'), (req, res) => { db.prepare('DELETE FROM tickets WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); });

  // ── Admin: Coupons ─────────────────────────────────────────────────────
  app.get('/api/admin/coupons', requireAdmin, needPerm('coupons'), (_req, res) => {
    res.json({ coupons: db.prepare('SELECT * FROM coupons ORDER BY id DESC').all() });
  });
  app.post('/api/admin/coupons', requireAdmin, needPerm('coupons'), (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (code.length < 2) return res.status(400).json({ error: 'INVALID_CODE', message: 'کد تخفیف معتبر نیست.' });
    try {
      const info = db.prepare('INSERT INTO coupons (code, type, value, min_order_toman, max_discount_toman, max_uses, expires_at, note, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(code, req.body?.type === 'fixed' ? 'fixed' : 'percent', Math.max(1, Number(req.body?.value || 10)), Number(req.body?.min_order_toman || 0), Number(req.body?.max_discount_toman || 0), Number(req.body?.max_uses || 0), req.body?.expires_at || null, req.body?.note || '', req.body?.is_active === false ? 0 : 1);
      res.status(201).json({ coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(info.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'EXISTS', message: 'کد تخفیف تکراری است.' });
    }
  });
  app.put('/api/admin/coupons/:id', requireAdmin, needPerm('coupons'), (req, res) => {
    const cur = db.prepare('SELECT * FROM coupons WHERE id = ?').get(Number(req.params.id));
    if (!cur) return res.status(404).json({ error: 'NOT_FOUND' });
    db.prepare('UPDATE coupons SET type = ?, value = ?, min_order_toman = ?, max_discount_toman = ?, max_uses = ?, expires_at = ?, note = ?, is_active = ? WHERE id = ?')
      .run(req.body?.type ?? cur.type, Number(req.body?.value ?? cur.value), Number(req.body?.min_order_toman ?? cur.min_order_toman), Number(req.body?.max_discount_toman ?? cur.max_discount_toman), Number(req.body?.max_uses ?? cur.max_uses), req.body?.expires_at ?? cur.expires_at, req.body?.note ?? cur.note, req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : cur.is_active, cur.id);
    res.json({ ok: true });
  });
  app.delete('/api/admin/coupons/:id', requireAdmin, needPerm('coupons'), (req, res) => { db.prepare('DELETE FROM coupons WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); });

  // ── Admin: Notifications ───────────────────────────────────────────────
  app.get('/api/admin/notifications', requireAdmin, needPerm('notifications'), (_req, res) => {
    const rows = db.prepare('SELECT n.*, u.display_name, u.email FROM notifications n LEFT JOIN users u ON u.id = n.user_id ORDER BY n.id DESC').all();
    res.json({
      notifications: rows.map((n) => {
        let rb = [];
        try { rb = JSON.parse(n.read_by || '[]'); } catch {}
        return { ...n, target_label: n.user_id ? (n.display_name || n.email || `#${n.user_id}`) : 'همه کاربران', read_count: rb.length };
      }),
    });
  });
  app.post('/api/admin/notifications', requireAdmin, needPerm('notifications'), (req, res) => {
    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();
    if (title.length < 2 || body.length < 2) return res.status(400).json({ error: 'INVALID', message: 'عنوان و متن را وارد کنید.' });
    const uid = req.body?.user_id ? Number(req.body.user_id) : null;
    const info = db.prepare('INSERT INTO notifications (user_id, title, body, level, created_by) VALUES (?, ?, ?, ?, ?)')
      .run(uid, title, body, req.body?.level || 'info', req.admin.username);
    res.status(201).json({ notification: db.prepare('SELECT * FROM notifications WHERE id = ?').get(info.lastInsertRowid) });
  });
  app.delete('/api/admin/notifications/:id', requireAdmin, needPerm('notifications'), (req, res) => { db.prepare('DELETE FROM notifications WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); });

  // ── Admin: CSV Export ──────────────────────────────────────────────────
  app.get('/api/admin/export/:entity', requireAdmin, (req, res) => {
    const e = req.params.entity;
    if (!['users', 'orders', 'deposits', 'transactions', 'kyc'].includes(e)) return res.status(404).end();
    if (!hasPerm(req, e)) return res.status(403).end();
    let lines = [];
    if (e === 'users') {
      lines = [['ID', 'Email', 'Name', 'Balance', 'KYC', 'Banned', 'Created'], ...db.prepare('SELECT id, email, display_name, wallet_balance, kyc_status, is_banned, created_at FROM users').all().map(Object.values)];
    } else if (e === 'orders') {
      lines = [['Code', 'Plan', 'OS', 'Months', 'Amount', 'Status', 'IP', 'Created'], ...db.prepare('SELECT order_code, plan_name_snapshot, os_name_snapshot, billing_months, amount_toman, status, ip_address, created_at FROM vps_orders').all().map(Object.values)];
    } else if (e === 'deposits') {
      lines = [['ID', 'Amount', 'Card', 'Tracking', 'Status', 'Created'], ...db.prepare('SELECT id, amount_toman, card_number_snapshot, tracking_code, status, created_at FROM wallet_deposits').all().map(Object.values)];
    } else if (e === 'transactions') {
      lines = [['ID', 'Type', 'Amount', 'BalanceAfter', 'Description', 'Created'], ...db.prepare('SELECT id, type, amount_toman, balance_after, description, created_at FROM wallet_transactions').all().map(Object.values)];
    } else if (e === 'kyc') {
      lines = [['ID', 'FirstName', 'LastName', 'Mobile', 'NationalCode', 'BirthDate', 'Status', 'Created'], ...db.prepare('SELECT id, first_name, last_name, mobile, national_code, birth_date, status, created_at FROM kyc_submissions').all().map(Object.values)];
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="abrin-${e}.csv"`);
    res.send('\uFEFF' + lines.map((r) => r.map(csvCell).join(',')).join('\r\n'));
  });
}
