import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

const TABLES = [
  'users', 'user_sessions', 'admin_users', 'admin_sessions',
  'stored_files', 'kyc_submissions', 'vps_plans', 'os_images',
  'wallet_deposits', 'wallet_transactions', 'vps_orders',
  'tickets', 'ticket_messages', 'faqs', 'blog_posts', 'audit_logs',
  'coupons', 'notifications', 'visit_events',
];

const SNAP_RE = /^abrin-(pre-restore|snapshot)-\d{8}-\d{6}\.json$/;

function safeUploadName(name) {
  if (typeof name !== 'string') return null;
  const base = path.basename(name);
  if (base !== name || !base || base === 'index.html' || base.startsWith('.')) return null;
  if (!/^[a-zA-Z0-9._-]{1,140}$/.test(base)) return null;
  const low = base.toLowerCase();
  for (const bad of ['.php', '.phtml', '.phar', '.cgi', '.sh', '.htaccess', '.htpasswd']) {
    if (low.includes(bad)) return null;
  }
  return base;
}

function normMobile(raw) {
  const d = String(raw ?? '').replace(/\D/g, '');
  if (d.startsWith('0098') && d.length === 14) return '0' + d.slice(4);
  if (d.startsWith('98') && d.length === 12) return '0' + d.slice(2);
  if (d.startsWith('9') && d.length === 10) return '0' + d;
  return d;
}

function csvCell(v) {
  let s = String(v ?? '').replace(/\r?\n/g, ' ');
  if (s && ['=', '+', '-', '@', '\t'].includes(s[0])) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

function stampNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export function registerBackupRoutes(app, { db, requireAdmin, getAdminPermissions, getSettingsMap, logAudit, STORAGE_DIR, DATA_FILE }) {
  const upDir = path.join(STORAGE_DIR, 'uploads');
  const snapDir = path.join(STORAGE_DIR, 'snapshots');
  fs.mkdirSync(upDir, { recursive: true });
  fs.mkdirSync(snapDir, { recursive: true });

  const backupUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
  const needBackup = (req, res, next) => {
    if (!getAdminPermissions(req.admin).includes('backup')) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'شما دسترسی بخش پشتیبان‌گیری را ندارید.' });
    }
    next();
  };

  const countPhones = () => {
    const rows = db.prepare('SELECT mobile FROM kyc_submissions').all();
    return new Set(rows.map((r) => normMobile(r.mobile)).filter(Boolean)).size;
  };

  const tableCols = (tbl) => db.prepare(`PRAGMA table_info(${tbl})`).all().map((c) => c.name);

  const exportDbObject = (full = false) => {
    const settings = getSettingsMap(db);
    const out = {
      _backup_meta: {
        format: 'abrincloud-backup-v2',
        full,
        exported_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
        domain: settings.domain || 'unlimited313.site',
        phones_count: countPhones(),
      },
      _seq: {},
      settings,
    };
    for (const t of TABLES) {
      const rows = db.prepare(`SELECT * FROM ${t}`).all();
      out[t] = rows;
      const maxId = rows.reduce((m, r) => (typeof r.id === 'number' && r.id > m ? r.id : m), 0);
      out._seq[t] = maxId;
    }
    if (full) {
      const uploads = {};
      if (fs.existsSync(upDir)) {
        for (const f of fs.readdirSync(upDir)) {
          const safe = safeUploadName(f);
          if (!safe) continue;
          const fp = path.join(upDir, safe);
          if (fs.statSync(fp).isFile()) {
            uploads[safe] = fs.readFileSync(fp).toString('base64');
          }
        }
      }
      out._uploads = uploads;
    }
    return out;
  };

  const listSnapshots = () => {
    if (!fs.existsSync(snapDir)) return [];
    return fs.readdirSync(snapDir)
      .filter((f) => SNAP_RE.test(f))
      .map((f) => {
        const st = fs.statSync(path.join(snapDir, f));
        return {
          name: f,
          kind: f.startsWith('abrin-pre-restore-') ? 'auto_pre_restore' : 'manual',
          bytes: st.size,
          created_at: st.mtime.toISOString().replace('T', ' ').slice(0, 19),
        };
      })
      .sort((a, b) => b.name.localeCompare(a.name));
  };

  const applyRestore = (req, payload, { keepSession = true, restoreUploads = true, sourceLabel = 'فایل' }) => {
    for (const k of ['settings', 'users', 'vps_plans', 'admin_users']) {
      if (!payload || typeof payload[k] !== 'object' || payload[k] === null || (k !== 'settings' && !Array.isArray(payload[k]))) {
        throw Object.assign(new Error(`فایل بکاپ معتبر نیست (بخش ${k} یافت نشد).`), { status: 400 });
      }
    }
    if (!payload.admin_users.length) {
      throw Object.assign(new Error('فایل بکاپ باید حداقل یک حساب مدیر داشته باشد.'), { status: 400 });
    }

    // 1. Save automatic pre-restore safety snapshot
    const snapshotName = `abrin-pre-restore-${stampNow()}.json`;
    fs.writeFileSync(path.join(snapDir, snapshotName), JSON.stringify(exportDbObject(false)));

    // 2. Restore embedded uploads safely
    let restoredUploads = 0;
    if (restoreUploads && payload._uploads && typeof payload._uploads === 'object') {
      for (const [fname, b64] of Object.entries(payload._uploads)) {
        const safe = safeUploadName(fname);
        if (!safe || typeof b64 !== 'string') continue;
        fs.writeFileSync(path.join(upDir, safe), Buffer.from(b64, 'base64'));
        restoredUploads++;
      }
    }

    // 3. Preserve current admin session row before replacing tables
    const curTok = req.cookies?.abrin_admin_sid || '';
    const curHash = curTok ? crypto.createHash('sha256').update(curTok).digest('hex') : '';
    const curSess = keepSession && curHash
      ? db.prepare('SELECT * FROM admin_sessions WHERE token_hash = ?').get(curHash)
      : null;

    let sessionKept = false;
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);

    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN IMMEDIATE;');
      // Wipe tables & restore each from payload
      for (const t of TABLES) {
        db.exec(`DELETE FROM ${t};`);
      }
      db.exec('DELETE FROM settings;');

      const insSet = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
      for (const [k, v] of Object.entries(payload.settings || {})) {
        insSet.run(String(k), String(v ?? ''));
      }
      insSet.run('_restored_at', now);

      for (const t of TABLES) {
        const rows = Array.isArray(payload[t]) ? payload[t] : [];
        if (!rows.length) continue;
        const cols = tableCols(t);
        const placeholders = cols.map(() => '?').join(',');
        const stmt = db.prepare(`INSERT OR REPLACE INTO ${t} (${cols.join(',')}) VALUES (${placeholders})`);
        for (const r of rows) {
          const vals = cols.map((c) => {
            const v = r[c];
            if (v === undefined) return null;
            if (v !== null && typeof v === 'object') return JSON.stringify(v);
            if (typeof v === 'boolean') return v ? 1 : 0;
            return v;
          });
          stmt.run(...vals);
        }
      }

      if (keepSession && curSess) {
        const match = db.prepare('SELECT id FROM admin_users WHERE id = ? OR LOWER(username) = LOWER(?) LIMIT 1')
          .get(req.admin.id, req.admin.username);
        if (match) {
          db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(curHash);
          db.prepare('INSERT INTO admin_sessions (admin_id, token_hash, csrf_token, ip_address, user_agent, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(match.id, curSess.token_hash, curSess.csrf_token, curSess.ip_address || '', curSess.user_agent || '', curSess.expires_at, curSess.created_at || now);
          sessionKept = true;
        }
      }

      db.exec('COMMIT;');
    } catch (e) {
      try { db.exec('ROLLBACK;'); } catch {}
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }

    try { logAudit(req, 'backup.restore', 'system', '', `بازگردانی بکاپ (${sourceLabel})`); } catch {}

    const cnt = (t) => db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
    return {
      ok: true,
      snapshot_created: snapshotName,
      session_kept: sessionKept,
      restored: {
        users: cnt('users'),
        phones: countPhones(),
        kyc: cnt('kyc_submissions'),
        orders: cnt('vps_orders'),
        deposits: cnt('wallet_deposits'),
        transactions: cnt('wallet_transactions'),
        tickets: cnt('tickets'),
        plans: cnt('vps_plans'),
        os_images: cnt('os_images'),
        coupons: cnt('coupons'),
        notifications: cnt('notifications'),
        admins: cnt('admin_users'),
        uploads: restoredUploads,
      },
      message: 'تمام اطلاعات فایل بکاپ با موفقیت روی سایت پیاده شد.',
    };
  };

  // GET /api/admin/backup/info
  app.get('/api/admin/backup/info', requireAdmin, needBackup, (_req, res) => {
    const storeBytes = fs.existsSync(DATA_FILE) ? fs.statSync(DATA_FILE).size : 0;
    let uploadCount = 0; let uploadBytes = 0;
    if (fs.existsSync(upDir)) {
      for (const f of fs.readdirSync(upDir)) {
        if (!safeUploadName(f)) continue;
        const st = fs.statSync(path.join(upDir, f));
        if (st.isFile()) { uploadCount++; uploadBytes += st.size; }
      }
    }
    const s = getSettingsMap(db);
    const cnt = (t) => db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
    res.json({
      store_bytes: storeBytes,
      uploads_count: uploadCount,
      uploads_bytes: uploadBytes,
      upload_max_filesize: '100M',
      post_max_size: '100M',
      last_backup_at: s._last_backup_at || '',
      last_restore_at: s._restored_at || '',
      counts: {
        users: cnt('users'),
        phones: countPhones(),
        kyc: cnt('kyc_submissions'),
        orders: cnt('vps_orders'),
        deposits: cnt('wallet_deposits'),
        transactions: cnt('wallet_transactions'),
        tickets: cnt('tickets'),
        plans: cnt('vps_plans'),
        os_images: cnt('os_images'),
        coupons: cnt('coupons'),
        notifications: cnt('notifications'),
        blog_posts: cnt('blog_posts'),
        faqs: cnt('faqs'),
        admins: cnt('admin_users'),
        settings: Object.keys(s).length,
      },
      snapshots: listSnapshots(),
    });
  });

  // GET /api/admin/backup (?full=1)
  app.get('/api/admin/backup', requireAdmin, needBackup, (req, res) => {
    const full = req.query.full === '1';
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('_last_backup_at', now);
    logAudit(req, 'backup.download', 'system', 'backup', full ? 'دانلود بکاپ کامل با فایل‌ها' : 'دانلود بکاپ اطلاعات');
    const fname = full ? `abrincloud-full-backup-${stampNow()}.json` : `abrincloud-backup-${stampNow()}.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(exportDbObject(full)));
  });

  // POST /api/admin/backup/restore (multipart OR JSON)
  app.post('/api/admin/backup/restore', requireAdmin, needBackup, backupUpload.single('backup'), (req, res) => {
    try {
      let payload;
      let keepSession = true;
      let restoreUploads = true;
      let sourceLabel = 'فایل آپلودشده';
      if (req.file) {
        const decoded = JSON.parse(req.file.buffer.toString('utf8'));
        payload = decoded?.data && typeof decoded.data === 'object' ? decoded.data : decoded;
        keepSession = String(req.body?.keep_session ?? '1') !== '0';
        restoreUploads = String(req.body?.restore_uploads ?? '1') !== '0';
        sourceLabel = path.basename(req.file.originalname || 'backup.json');
      } else {
        const b = req.body || {};
        payload = b.data && typeof b.data === 'object' ? b.data : b;
        keepSession = b.keep_session !== false;
        restoreUploads = b.restore_uploads !== false;
      }
      const result = applyRestore(req, payload, { keepSession, restoreUploads, sourceLabel });
      res.json(result);
    } catch (e) {
      res.status(e.status || 400).json({ error: 'RESTORE_ERROR', message: e.message || 'خطا در بازگردانی فایل بکاپ.' });
    }
  });

  // POST /api/admin/backup/snapshot
  app.post('/api/admin/backup/snapshot', requireAdmin, needBackup, (req, res) => {
    const name = `abrin-snapshot-${stampNow()}.json`;
    fs.writeFileSync(path.join(snapDir, name), JSON.stringify(exportDbObject(false)));
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('_last_backup_at', now);
    logAudit(req, 'backup.snapshot', 'system', name, 'ایجاد اسنپ‌شات فوری روی سرور');
    res.status(201).json({ ok: true, name, message: 'یک بکاپ فوری روی سرور ذخیره شد.' });
  });

  app.get('/api/admin/backup/snapshots/:name', requireAdmin, needBackup, (req, res) => {
    if (!SNAP_RE.test(req.params.name)) return res.status(400).end();
    const fp = path.join(snapDir, req.params.name);
    if (!fs.existsSync(fp)) return res.status(404).end();
    res.download(fp, req.params.name);
  });

  app.post('/api/admin/backup/snapshots/:name/restore', requireAdmin, needBackup, (req, res) => {
    if (!SNAP_RE.test(req.params.name)) return res.status(400).json({ message: 'نام نامعتبر است.' });
    const fp = path.join(snapDir, req.params.name);
    if (!fs.existsSync(fp)) return res.status(404).json({ message: 'فایل یافت نشد.' });
    try {
      const payload = JSON.parse(fs.readFileSync(fp, 'utf8'));
      res.json(applyRestore(req, payload, { keepSession: true, restoreUploads: false, sourceLabel: `اسنپ‌شات ${req.params.name}` }));
    } catch (e) {
      res.status(400).json({ message: e.message || 'خطا در بازگردانی.' });
    }
  });

  app.delete('/api/admin/backup/snapshots/:name', requireAdmin, needBackup, (req, res) => {
    if (!SNAP_RE.test(req.params.name)) return res.status(400).end();
    const fp = path.join(snapDir, req.params.name);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
    res.json({ ok: true });
  });

  // GET /api/admin/export/phones
  app.get('/api/admin/export/phones', requireAdmin, needBackup, (_req, res) => {
    const users = db.prepare('SELECT id, display_name, email, wallet_balance, kyc_status, created_at FROM users ORDER BY id ASC').all();
    const kycs = db.prepare('SELECT user_id, first_name, last_name, mobile, national_code, created_at FROM kyc_submissions ORDER BY id DESC').all();
    const kMap = new Map();
    for (const k of kycs) if (!kMap.has(k.user_id)) kMap.set(k.user_id, k);
    const lines = [['User ID', 'Display Name', 'Full Name (KYC)', 'Mobile', 'National Code', 'Email', 'Wallet Balance (Toman)', 'KYC Status', 'Created At']];
    for (const u of users) {
      const k = kMap.get(u.id);
      lines.push([u.id, u.display_name, k ? `${k.first_name} ${k.last_name}`.trim() : '', k ? normMobile(k.mobile) : '', k?.national_code || '', u.email, u.wallet_balance, u.kyc_status, u.created_at]);
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="abrin-phones-and-users-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('\uFEFF' + lines.map((r) => r.map(csvCell).join(',')).join('\r\n'));
  });
}
