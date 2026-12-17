<?php
declare(strict_types=1);

/**
 * Extended admin routes: multi-admin RBAC, user 360/CRUD/impersonate/logout,
 * manual orders, deletes, coupons, notifications, system info, sessions,
 * backup restore, audit log clear, and CSV export.
 * Included inside php-backend/api/index.php after $admin = abrin_require_admin().
 */

function abrin_csv_cell(mixed $val): string {
    $s = str_replace(["\r\n", "\r", "\n"], ' ', (string)($val ?? ''));
    // Prevent CSV formula injection in Excel
    if ($s !== '' && in_array($s[0], ['=', '+', '-', '@', "\t"], true)) {
        $s = "'" . $s;
    }
    return '"' . str_replace('"', '""', $s) . '"';
}

function abrin_handle_admin_extra(string $method, string $path, array $admin, string $now): void {
    // ── System & Storage Stats ────────────────────────────────────────────
    if ($method === 'GET' && $path === '/admin/system') {
        abrin_require_perm($admin, 'settings');
        $db = abrin_read();
        $storeBytes = is_file(ABRIN_DATA_FILE) ? (int)@filesize(ABRIN_DATA_FILE) : 0;
        $uploadCount = 0;
        $uploadBytes = 0;
        if (is_dir(ABRIN_UPLOADS)) {
            $items = @scandir(ABRIN_UPLOADS);
            if (is_array($items)) {
                foreach ($items as $f) {
                    if ($f === '.' || $f === '..' || $f === 'index.html' || str_starts_with($f, '.')) {
                        continue;
                    }
                    $fp = ABRIN_UPLOADS . '/' . $f;
                    if (is_file($fp)) {
                        $uploadCount++;
                        $uploadBytes += (int)@filesize($fp);
                    }
                }
            }
        }
        $activeUserSess = count(array_filter($db['user_sessions'], static fn(array $s): bool => strcmp((string)$s['expires_at'], $now) > 0));
        $activeAdminSess = count(array_filter($db['admin_sessions'], static fn(array $s): bool => strcmp((string)$s['expires_at'], $now) > 0));
        $counts = [];
        foreach (['users', 'vps_orders', 'wallet_deposits', 'kyc_submissions', 'tickets', 'vps_plans', 'os_images', 'coupons', 'notifications', 'blog_posts', 'faqs', 'audit_logs', 'admin_users'] as $tbl) {
            $counts[$tbl] = count($db[$tbl] ?? []);
        }
        abrin_json([
            'php_version' => PHP_VERSION,
            'server_software' => (string)($_SERVER['SERVER_SOFTWARE'] ?? 'Unknown'),
            'storage_engine' => 'Pure PHP JSON + flock (Zero-DB)',
            'store_bytes' => $storeBytes,
            'uploads_count' => $uploadCount,
            'uploads_bytes' => $uploadBytes,
            'has_backup' => is_file(ABRIN_DATA_BAK),
            'storage_writable' => is_writable(ABRIN_STORAGE),
            'server_time_utc' => $now,
            'active_user_sessions' => $activeUserSess,
            'active_admin_sessions' => $activeAdminSess,
            'counts' => $counts,
            'extensions' => [
                'json' => extension_loaded('json'),
                'mbstring' => extension_loaded('mbstring'),
                'openssl' => extension_loaded('openssl'),
                'curl' => extension_loaded('curl'),
                'fileinfo' => extension_loaded('fileinfo'),
                'gd' => extension_loaded('gd'),
            ],
        ]);
    }

    // ── Active Sessions ───────────────────────────────────────────────────
    if ($method === 'GET' && $path === '/admin/sessions') {
        abrin_require_perm($admin, 'settings');
        $db = abrin_read();
        $curToken = (string)($_COOKIE['abrin_admin_sid'] ?? '');
        $curHash = $curToken !== '' ? hash('sha256', $curToken) : '';
        $aMap = abrin_map_by_id($db['admin_users']);
        $uMap = abrin_map_by_id($db['users']);

        $adminSess = [];
        foreach ($db['admin_sessions'] as $s) {
            if (strcmp((string)$s['expires_at'], $now) <= 0) {
                continue;
            }
            $a = $aMap[(string)$s['admin_id']] ?? null;
            $adminSess[] = [
                'id' => (int)$s['id'],
                'admin_id' => (int)$s['admin_id'],
                'username' => (string)($a['username'] ?? '?'),
                'full_name' => (string)($a['full_name'] ?? ''),
                'ip' => (string)($s['ip_address'] ?? $s['ip'] ?? ''),
                'user_agent' => substr((string)($s['user_agent'] ?? ''), 0, 120),
                'created_at' => (string)($s['created_at'] ?? ''),
                'expires_at' => (string)($s['expires_at'] ?? ''),
                'is_current' => $curHash !== '' && hash_equals((string)($s['token_hash'] ?? ''), $curHash),
            ];
        }
        $userSess = [];
        foreach ($db['user_sessions'] as $s) {
            if (strcmp((string)$s['expires_at'], $now) <= 0) {
                continue;
            }
            $u = $uMap[(string)$s['user_id']] ?? null;
            $userSess[] = [
                'id' => (int)$s['id'],
                'user_id' => (int)$s['user_id'],
                'email' => (string)($u['email'] ?? '?'),
                'display_name' => (string)($u['display_name'] ?? ''),
                'ip' => (string)($s['ip_address'] ?? $s['ip'] ?? ''),
                'user_agent' => substr((string)($s['user_agent'] ?? ''), 0, 120),
                'created_at' => (string)($s['created_at'] ?? ''),
                'expires_at' => (string)($s['expires_at'] ?? ''),
            ];
        }
        usort($adminSess, static fn(array $x, array $y): int => strcmp((string)$y['created_at'], (string)$x['created_at']));
        usort($userSess, static fn(array $x, array $y): int => strcmp((string)$y['created_at'], (string)$x['created_at']));
        abrin_json(['admin_sessions' => $adminSess, 'user_sessions' => array_slice($userSess, 0, 100)]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/sessions/(admin|user)/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'settings');
        $kind = $m[1];
        $sid = (int)$m[2];
        $tbl = $kind === 'admin' ? 'admin_sessions' : 'user_sessions';
        abrin_tx(static function (array &$db) use ($tbl, $sid, $admin, $kind): void {
            $db[$tbl] = array_values(array_filter($db[$tbl], static fn(array $s): bool => (int)$s['id'] !== $sid));
            abrin_audit_add($db, $admin, 'session.revoke', $kind, (string)$sid, 'لغو نشست فعال');
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'POST' && $path === '/admin/sessions/prune') {
        abrin_require_perm($admin, 'settings');
        $removed = abrin_tx(static function (array &$db) use ($now, $admin): int {
            $before = count($db['user_sessions']) + count($db['admin_sessions']);
            $db['user_sessions'] = array_values(array_filter($db['user_sessions'], static fn(array $s): bool => strcmp((string)$s['expires_at'], $now) > 0));
            $db['admin_sessions'] = array_values(array_filter($db['admin_sessions'], static fn(array $s): bool => strcmp((string)$s['expires_at'], $now) > 0));
            $after = count($db['user_sessions']) + count($db['admin_sessions']);
            $diff = $before - $after;
            abrin_audit_add($db, $admin, 'session.prune', 'system', '', 'پاکسازی ' . (string)$diff . ' نشست منقضی');
            return $diff;
        });
        abrin_json(['ok' => true, 'removed' => $removed]);
    }

    // ── Backup Restore & Audit Log Clear ──────────────────────────────────
    if ($method === 'POST' && $path === '/admin/backup/restore') {
        abrin_require_perm($admin, 'backup');
        $b = abrin_body();
        $payload = isset($b['data']) && is_array($b['data']) ? $b['data'] : $b;
        foreach (['settings', 'users', 'vps_plans', 'admin_users'] as $req) {
            if (!isset($payload[$req]) || !is_array($payload[$req])) {
                abrin_fail('INVALID_BACKUP', 'فایل پشتیبان معتبر نیست (ساختار ناقص است).', 400);
            }
        }
        if (empty($payload['admin_users'])) {
            abrin_fail('INVALID_BACKUP', 'فایل پشتیبان باید حداقل یک حساب مدیر داشته باشد.', 400);
        }
        $normalized = abrin_ensure_tables($payload);
        abrin_tx(static function (array &$db) use ($normalized, $admin, $now): void {
            if (is_file(ABRIN_DATA_FILE)) {
                $stamp = gmdate('Ymd-His');
                @copy(ABRIN_DATA_FILE, ABRIN_STORAGE . '/abrin-pre-restore-' . $stamp . '.json');
            }
            $curAdminSessions = $db['admin_sessions'];
            $db = $normalized;
            // Preserve current admin sessions so uploader isn't kicked out unexpectedly if same admin exists
            if (empty($db['admin_sessions'])) {
                $db['admin_sessions'] = $curAdminSessions;
            }
            $db['settings']['_restored_at'] = $now;
            abrin_audit_add($db, $admin, 'backup.restore', 'system', '', 'بازگردانی کامل نسخه پشتیبان');
        });
        abrin_json(['ok' => true, 'message' => 'نسخه پشتیبان با موفقیت بازگردانی شد (یک کپی ایمنی از وضعیت قبلی در _storage ذخیره گردید).']);
    }

    if ($method === 'POST' && $path === '/admin/audit-logs/clear') {
        abrin_require_perm($admin, 'logs');
        abrin_tx(static function (array &$db) use ($admin): void {
            $count = count($db['audit_logs']);
            $db['audit_logs'] = [];
            abrin_audit_add($db, $admin, 'logs.clear', 'system', '', 'پاکسازی ' . (string)$count . ' رکورد گزارش عملیات');
        });
        abrin_json(['ok' => true]);
    }

    // ── Multi-Admin RBAC ──────────────────────────────────────────────────
    if ($method === 'GET' && $path === '/admin/admins') {
        abrin_require_perm($admin, 'admins');
        $db = abrin_read();
        $list = array_map(static fn(array $a): array => abrin_sanitize_admin($a), $db['admin_users']);
        usort($list, static fn(array $x, array $y): int => (int)$x['id'] <=> (int)$y['id']);
        abrin_json(['admins' => $list, 'all_permissions' => abrin_all_permissions()]);
    }

    if ($method === 'POST' && $path === '/admin/admins') {
        abrin_require_perm($admin, 'admins');
        $b = abrin_body();
        $username = strtolower(trim((string)($b['username'] ?? '')));
        $email = strtolower(trim((string)($b['email'] ?? '')));
        $fullName = trim((string)($b['full_name'] ?? ''));
        $pw = (string)($b['password'] ?? '');
        $role = (string)($b['role'] ?? 'support');
        if (!in_array($role, ['superadmin', 'finance', 'support', 'kyc_reviewer', 'custom'], true)) {
            $role = 'custom';
        }
        $perms = $role === 'superadmin'
            ? abrin_all_permissions()
            : (isset($b['permissions']) && is_array($b['permissions'])
                ? array_values(array_intersect(abrin_all_permissions(), array_map('strval', $b['permissions'])))
                : abrin_role_permissions($role));
        if (!preg_match('/^[a-z0-9._\-]{3,32}$/', $username)) {
            abrin_fail('INVALID_USERNAME', 'نام کاربری مدیر باید ۳ تا ۳۲ کاراکتر انگلیسی/عدد باشد.', 400);
        }
        if (strlen($pw) < 8) {
            abrin_fail('WEAK_PASSWORD', 'رمز عبور مدیر حداقل ۸ کاراکتر باشد.', 400);
        }
        $created = abrin_tx(static function (array &$db) use ($username, $email, $fullName, $pw, $role, $perms, $admin, $now): array {
            foreach ($db['admin_users'] as $a) {
                if (strtolower((string)$a['username']) === $username) {
                    abrin_fail('EXISTS', 'این نام کاربری مدیر قبلاً ثبت شده است.', 409);
                }
            }
            $rec = [
                'id' => abrin_next_id($db, 'admin_users'),
                'username' => $username,
                'email' => $email !== '' ? $email : $username . '@' . (string)($db['settings']['domain'] ?? 'unlimited313.site'),
                'full_name' => $fullName !== '' ? $fullName : $username,
                'password_hash' => password_hash($pw, PASSWORD_DEFAULT),
                'role' => $role,
                'permissions' => $perms,
                'is_active' => 1,
                'last_login_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $db['admin_users'][] = $rec;
            abrin_audit_add($db, $admin, 'admin.create', 'admin', (string)$rec['id'], $username . ' (' . $role . ')');
            return $rec;
        });
        abrin_json(['admin' => abrin_sanitize_admin($created)], 201);
    }

    if ($method === 'PUT' && preg_match('#^/admin/admins/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'admins');
        $id = (int)$m[1];
        $b = abrin_body();
        abrin_tx(static function (array &$db) use ($id, $b, $admin, $now): void {
            $ai = abrin_index_by_id($db['admin_users'], $id);
            if ($ai < 0) {
                abrin_fail('NOT_FOUND', 'مدیر یافت نشد.', 404);
            }
            $cur = $db['admin_users'][$ai];
            $nextRole = isset($b['role']) ? (string)$b['role'] : (string)$cur['role'];
            if (!in_array($nextRole, ['superadmin', 'finance', 'support', 'kyc_reviewer', 'custom'], true)) {
                $nextRole = (string)$cur['role'];
            }
            $nextActive = array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : (int)$cur['is_active'];

            // Guard: keep at least one active superadmin
            $otherSuper = count(array_filter($db['admin_users'], static fn(array $a): bool => (int)$a['id'] !== $id && (string)$a['role'] === 'superadmin' && !empty($a['is_active'])));
            if ((string)$cur['role'] === 'superadmin' && ($nextRole !== 'superadmin' || $nextActive === 0) && $otherSuper === 0) {
                abrin_fail('LAST_SUPERADMIN', 'حداقل یک مدیر کل فعال باید در سیستم باقی بماند.', 400);
            }
            if ((int)$admin['id'] === $id && $nextActive === 0) {
                abrin_fail('SELF_DISABLE', 'نمی‌توانید حساب فعال خودتان را غیرفعال کنید.', 400);
            }

            if (isset($b['full_name'])) {
                $db['admin_users'][$ai]['full_name'] = trim((string)$b['full_name']);
            }
            if (isset($b['email'])) {
                $db['admin_users'][$ai]['email'] = strtolower(trim((string)$b['email']));
            }
            $db['admin_users'][$ai]['role'] = $nextRole;
            $db['admin_users'][$ai]['is_active'] = $nextActive;
            if ($nextRole === 'superadmin') {
                $db['admin_users'][$ai]['permissions'] = abrin_all_permissions();
            } elseif (isset($b['permissions']) && is_array($b['permissions'])) {
                $db['admin_users'][$ai]['permissions'] = array_values(array_intersect(abrin_all_permissions(), array_map('strval', $b['permissions'])));
            }
            if (!empty($b['password'])) {
                $npw = (string)$b['password'];
                if (strlen($npw) < 8) {
                    abrin_fail('WEAK_PASSWORD', 'رمز عبور جدید حداقل ۸ کاراکتر باشد.', 400);
                }
                $db['admin_users'][$ai]['password_hash'] = password_hash($npw, PASSWORD_DEFAULT);
            }
            $db['admin_users'][$ai]['updated_at'] = $now;
            if ($nextActive === 0) {
                $db['admin_sessions'] = array_values(array_filter($db['admin_sessions'], static fn(array $s): bool => (int)$s['admin_id'] !== $id));
            }
            abrin_audit_add($db, $admin, 'admin.update', 'admin', (string)$id, (string)$cur['username'] . ' -> ' . $nextRole);
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/admins/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'admins');
        $id = (int)$m[1];
        if ((int)$admin['id'] === $id) {
            abrin_fail('SELF_DELETE', 'نمی‌توانید حساب خودتان را حذف کنید.', 400);
        }
        abrin_tx(static function (array &$db) use ($id, $admin): void {
            $ai = abrin_index_by_id($db['admin_users'], $id);
            if ($ai < 0) {
                abrin_fail('NOT_FOUND', 'مدیر یافت نشد.', 404);
            }
            $cur = $db['admin_users'][$ai];
            $otherSuper = count(array_filter($db['admin_users'], static fn(array $a): bool => (int)$a['id'] !== $id && (string)$a['role'] === 'superadmin' && !empty($a['is_active'])));
            if ((string)$cur['role'] === 'superadmin' && $otherSuper === 0) {
                abrin_fail('LAST_SUPERADMIN', 'نمی‌توانید آخرین مدیر کل را حذف کنید.', 400);
            }
            array_splice($db['admin_users'], $ai, 1);
            $db['admin_sessions'] = array_values(array_filter($db['admin_sessions'], static fn(array $s): bool => (int)$s['admin_id'] !== $id));
            abrin_audit_add($db, $admin, 'admin.delete', 'admin', (string)$id, (string)$cur['username']);
        });
        abrin_json(['ok' => true]);
    }

    // ── User 360° Dossier, CRUD, Impersonate, Force Logout ────────────────
    if ($method === 'GET' && preg_match('#^/admin/users/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'users');
        $uid = (int)$m[1];
        $db = abrin_read();
        $ui = abrin_index_by_id($db['users'], $uid);
        if ($ui < 0) {
            abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
        }
        $orders = array_values(array_filter($db['vps_orders'], static fn(array $o): bool => (int)$o['user_id'] === $uid));
        $deposits = array_values(array_filter($db['wallet_deposits'], static fn(array $d): bool => (int)$d['user_id'] === $uid));
        $kycs = array_values(array_filter($db['kyc_submissions'], static fn(array $k): bool => (int)$k['user_id'] === $uid));
        $tickets = array_values(array_filter($db['tickets'], static fn(array $t): bool => (int)$t['user_id'] === $uid));
        $txs = array_values(array_filter($db['wallet_transactions'], static fn(array $t): bool => (int)$t['user_id'] === $uid));
        $sessCount = count(array_filter($db['user_sessions'], static fn(array $s): bool => (int)$s['user_id'] === $uid && strcmp((string)$s['expires_at'], $now) > 0));
        usort($orders, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
        usort($deposits, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
        usort($kycs, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
        usort($txs, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
        abrin_json([
            'user' => abrin_sanitize_user($db['users'][$ui]),
            'orders' => $orders,
            'deposits' => $deposits,
            'kyc_submissions' => $kycs,
            'tickets' => $tickets,
            'transactions' => array_slice($txs, 0, 50),
            'active_sessions' => $sessCount,
        ]);
    }

    if ($method === 'POST' && $path === '/admin/users') {
        abrin_require_perm($admin, 'users');
        $b = abrin_body();
        $email = strtolower(trim((string)($b['email'] ?? '')));
        $name = trim((string)($b['display_name'] ?? ''));
        $pw = (string)($b['password'] ?? '');
        $balance = max(0, (int)round((float)($b['wallet_balance'] ?? 0)));
        $kycStatus = (string)($b['kyc_status'] ?? 'not_submitted');
        if (!in_array($kycStatus, ['not_submitted', 'pending', 'approved', 'rejected'], true)) {
            $kycStatus = 'not_submitted';
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            abrin_fail('INVALID_EMAIL', 'ایمیل معتبر نیست.', 400);
        }
        if (strlen($pw) < 6) {
            abrin_fail('WEAK_PASSWORD', 'رمز عبور حداقل ۶ کاراکتر باشد.', 400);
        }
        $user = abrin_tx(static function (array &$db) use ($email, $name, $pw, $balance, $kycStatus, $admin, $now): array {
            foreach ($db['users'] as $u) {
                if (strtolower((string)$u['email']) === $email) {
                    abrin_fail('EMAIL_EXISTS', 'این ایمیل قبلاً ثبت شده است.', 409);
                }
            }
            $rec = [
                'id' => abrin_next_id($db, 'users'),
                'email' => $email,
                'google_id' => null,
                'display_name' => $name !== '' ? $name : explode('@', $email)[0],
                'avatar_url' => '',
                'password_hash' => password_hash($pw, PASSWORD_DEFAULT),
                'profile_completed' => 1,
                'wallet_balance' => $balance,
                'kyc_status' => $kycStatus,
                'is_banned' => 0,
                'ban_reason' => '',
                'last_login_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $db['users'][] = $rec;
            if ($balance > 0) {
                $db['wallet_transactions'][] = [
                    'id' => abrin_next_id($db, 'wallet_transactions'),
                    'user_id' => (int)$rec['id'],
                    'type' => 'adjustment',
                    'amount_toman' => $balance,
                    'balance_after' => $balance,
                    'reference_type' => 'admin',
                    'reference_id' => (string)$admin['id'],
                    'description' => 'موجودی اولیه هنگام ایجاد کاربر توسط مدیر',
                    'created_at' => $now,
                ];
            }
            abrin_audit_add($db, $admin, 'user.create', 'user', (string)$rec['id'], $email);
            return $rec;
        });
        abrin_json(['user' => abrin_sanitize_user($user)], 201);
    }

    if ($method === 'PUT' && preg_match('#^/admin/users/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'users');
        $uid = (int)$m[1];
        $b = abrin_body();
        abrin_tx(static function (array &$db) use ($uid, $b, $admin, $now): void {
            $ui = abrin_index_by_id($db['users'], $uid);
            if ($ui < 0) {
                abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
            }
            if (isset($b['display_name'])) {
                $db['users'][$ui]['display_name'] = trim((string)$b['display_name']);
                $db['users'][$ui]['profile_completed'] = 1;
            }
            if (isset($b['email'])) {
                $em = strtolower(trim((string)$b['email']));
                if (!filter_var($em, FILTER_VALIDATE_EMAIL)) {
                    abrin_fail('INVALID_EMAIL', 'ایمیل معتبر نیست.', 400);
                }
                foreach ($db['users'] as $u) {
                    if ((int)$u['id'] !== $uid && strtolower((string)$u['email']) === $em) {
                        abrin_fail('EMAIL_EXISTS', 'این ایمیل برای کاربر دیگری ثبت شده است.', 409);
                    }
                }
                $db['users'][$ui]['email'] = $em;
            }
            if (isset($b['kyc_status'])) {
                $ks = (string)$b['kyc_status'];
                if (in_array($ks, ['not_submitted', 'pending', 'approved', 'rejected'], true)) {
                    $db['users'][$ui]['kyc_status'] = $ks;
                }
            }
            if (array_key_exists('is_banned', $b)) {
                $db['users'][$ui]['is_banned'] = !empty($b['is_banned']) ? 1 : 0;
                $db['users'][$ui]['ban_reason'] = trim((string)($b['ban_reason'] ?? ''));
            }
            if (!empty($b['password'])) {
                $pw = (string)$b['password'];
                if (strlen($pw) < 6) {
                    abrin_fail('WEAK_PASSWORD', 'رمز عبور حداقل ۶ کاراکتر باشد.', 400);
                }
                $db['users'][$ui]['password_hash'] = password_hash($pw, PASSWORD_DEFAULT);
                $db['users'][$ui]['profile_completed'] = 1;
            }
            $db['users'][$ui]['updated_at'] = $now;
            abrin_audit_add($db, $admin, 'user.update', 'user', (string)$uid, (string)$db['users'][$ui]['email']);
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/users/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'users');
        $uid = (int)$m[1];
        abrin_tx(static function (array &$db) use ($uid, $admin): void {
            $ui = abrin_index_by_id($db['users'], $uid);
            if ($ui < 0) {
                abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
            }
            $email = (string)$db['users'][$ui]['email'];
            array_splice($db['users'], $ui, 1);
            $db['user_sessions'] = array_values(array_filter($db['user_sessions'], static fn(array $s): bool => (int)$s['user_id'] !== $uid));
            abrin_audit_add($db, $admin, 'user.delete', 'user', (string)$uid, $email);
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/logout-all$#', $path, $m)) {
        abrin_require_perm($admin, 'users');
        $uid = (int)$m[1];
        abrin_tx(static function (array &$db) use ($uid, $admin): void {
            $db['user_sessions'] = array_values(array_filter($db['user_sessions'], static fn(array $s): bool => (int)$s['user_id'] !== $uid));
            abrin_audit_add($db, $admin, 'user.logout_all', 'user', (string)$uid, 'خروج اجباری از همه دستگاه‌ها');
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/impersonate$#', $path, $m)) {
        abrin_require_perm($admin, 'users');
        $uid = (int)$m[1];
        $token = abrin_tx(static function (array &$db) use ($uid, $admin, $now): string {
            $ui = abrin_index_by_id($db['users'], $uid);
            if ($ui < 0) {
                abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
            }
            $tok = bin2hex(random_bytes(32));
            $csrf = bin2hex(random_bytes(24));
            $exp = gmdate('Y-m-d H:i:s', time() + 6 * 3600);
            $db['user_sessions'][] = [
                'id' => abrin_next_id($db, 'user_sessions'),
                'user_id' => $uid,
                'token_hash' => hash('sha256', $tok),
                'csrf_token' => $csrf,
                'ip_address' => abrin_ip(),
                'user_agent' => 'Admin Impersonate (' . (string)$admin['username'] . ')',
                'expires_at' => $exp,
                'created_at' => $now,
            ];
            abrin_audit_add($db, $admin, 'user.impersonate', 'user', (string)$uid, 'ورود به‌جای ' . (string)$db['users'][$ui]['email']);
            return $tok;
        });
        abrin_set_cookie('abrin_user_sid', $token, 6 * 3600);
        abrin_json(['ok' => true, 'redirect' => '/dashboard']);
    }

    // ── Manual Order Creation & Deletes ───────────────────────────────────
    if ($method === 'POST' && $path === '/admin/orders') {
        abrin_require_perm($admin, 'orders');
        $b = abrin_body();
        $uid = (int)($b['user_id'] ?? 0);
        $planId = (int)($b['plan_id'] ?? 0);
        $osId = (int)($b['os_id'] ?? 0);
        $months = max(1, min(36, (int)($b['billing_months'] ?? 1)));
        $host = trim((string)($b['hostname'] ?? 'vps.unlimited313.site'));
        $deduct = !empty($b['deduct_wallet']);
        $customAmount = isset($b['amount_toman']) && $b['amount_toman'] !== '' ? max(0, (int)$b['amount_toman']) : null;
        $status = (string)($b['status'] ?? 'active');
        if (!in_array($status, ['pending', 'active', 'suspended', 'cancelled'], true)) {
            $status = 'active';
        }
        $order = abrin_tx(static function (array &$db) use ($uid, $planId, $osId, $months, $host, $deduct, $customAmount, $status, $b, $admin, $now): array {
            $ui = abrin_index_by_id($db['users'], $uid);
            $pi = abrin_index_by_id($db['vps_plans'], $planId);
            $oi = abrin_index_by_id($db['os_images'], $osId);
            if ($ui < 0) {
                abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
            }
            if ($pi < 0 || $oi < 0) {
                abrin_fail('NOT_FOUND', 'پلن یا سیستم‌عامل یافت نشد.', 404);
            }
            $plan = $db['vps_plans'][$pi];
            $osImg = $db['os_images'][$oi];
            $amount = $customAmount !== null ? $customAmount : ((int)$plan['price_toman'] * $months);
            if ($deduct && $amount > 0) {
                $bal = (int)$db['users'][$ui]['wallet_balance'];
                if ($bal < $amount) {
                    abrin_fail('INSUFFICIENT_BALANCE', 'موجودی کیف پول کاربر برای کسر کافی نیست.', 400);
                }
                $db['users'][$ui]['wallet_balance'] = $bal - $amount;
                $db['users'][$ui]['updated_at'] = $now;
            }
            $code = abrin_code('ABR');
            $exp = $status === 'active' ? gmdate('Y-m-d H:i:s', time() + $months * 30 * 86400) : null;
            $ord = [
                'id' => abrin_next_id($db, 'vps_orders'),
                'order_code' => $code,
                'user_id' => $uid,
                'plan_id' => (int)$plan['id'],
                'plan_name_snapshot' => (string)$plan['name'],
                'ram_mb' => (int)$plan['ram_mb'],
                'vcpu' => (int)$plan['vcpu'],
                'ssd_gb' => (int)$plan['ssd_gb'],
                'transfer_tb' => (int)$plan['transfer_tb'],
                'os_id' => (int)$osImg['id'],
                'os_name_snapshot' => (string)$osImg['name'],
                'os_family' => (string)$osImg['family'],
                'billing_months' => $months,
                'hostname' => $host !== '' ? $host : 'vps.unlimited313.site',
                'amount_toman' => $amount,
                'status' => $status,
                'ip_address' => trim((string)($b['ip_address'] ?? '')),
                'ipv6_address' => trim((string)($b['ipv6_address'] ?? '')),
                'username' => trim((string)($b['username'] ?? ($osImg['family'] === 'windows' ? 'Administrator' : 'ubuntu'))),
                'server_password' => (string)($b['server_password'] ?? ''),
                'console_url' => trim((string)($b['console_url'] ?? '')),
                'admin_notes' => trim((string)($b['admin_notes'] ?? 'ثبت دستی توسط مدیریت')),
                'expires_at' => $exp,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $db['vps_orders'][] = $ord;
            if ($deduct && $amount > 0) {
                $db['wallet_transactions'][] = [
                    'id' => abrin_next_id($db, 'wallet_transactions'),
                    'user_id' => $uid,
                    'type' => 'purchase',
                    'amount_toman' => -$amount,
                    'balance_after' => (int)$db['users'][$ui]['wallet_balance'],
                    'reference_type' => 'order',
                    'reference_id' => $code,
                    'description' => 'سفارش دستی ' . $code . ' توسط مدیر',
                    'created_at' => $now,
                ];
            }
            abrin_audit_add($db, $admin, 'order.create_manual', 'order', $code, 'user #' . (string)$uid . ' — ' . (string)$amount . ' ت');
            return $ord;
        });
        abrin_json(['order' => $order], 201);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/orders/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'orders');
        $id = (int)$m[1];
        abrin_tx(static function (array &$db) use ($id, $admin): void {
            $oi = abrin_index_by_id($db['vps_orders'], $id);
            if ($oi < 0) {
                abrin_fail('NOT_FOUND', 'سفارش یافت نشد.', 404);
            }
            $code = (string)$db['vps_orders'][$oi]['order_code'];
            array_splice($db['vps_orders'], $oi, 1);
            abrin_audit_add($db, $admin, 'order.delete', 'order', $code, 'حذف رکورد سفارش');
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/deposits/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'deposits');
        $id = (int)$m[1];
        abrin_tx(static function (array &$db) use ($id, $admin): void {
            $db['wallet_deposits'] = array_values(array_filter($db['wallet_deposits'], static fn(array $d): bool => (int)$d['id'] !== $id));
            abrin_audit_add($db, $admin, 'deposit.delete', 'deposit', (string)$id, 'حذف رکورد رسید');
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/kyc/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'kyc');
        $id = (int)$m[1];
        abrin_tx(static function (array &$db) use ($id, $admin, $now): void {
            $ki = abrin_index_by_id($db['kyc_submissions'], $id);
            if ($ki < 0) {
                abrin_fail('NOT_FOUND', 'درخواست یافت نشد.', 404);
            }
            $uid = (int)$db['kyc_submissions'][$ki]['user_id'];
            array_splice($db['kyc_submissions'], $ki, 1);
            $rest = array_values(array_filter($db['kyc_submissions'], static fn(array $k): bool => (int)$k['user_id'] === $uid));
            if (empty($rest)) {
                $ui = abrin_index_by_id($db['users'], $uid);
                if ($ui >= 0 && (string)$db['users'][$ui]['kyc_status'] !== 'approved') {
                    $db['users'][$ui]['kyc_status'] = 'not_submitted';
                    $db['users'][$ui]['updated_at'] = $now;
                }
            }
            abrin_audit_add($db, $admin, 'kyc.delete', 'kyc', (string)$id, 'حذف درخواست احراز هویت');
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/tickets/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'tickets');
        $id = (int)$m[1];
        abrin_tx(static function (array &$db) use ($id, $admin): void {
            $db['tickets'] = array_values(array_filter($db['tickets'], static fn(array $t): bool => (int)$t['id'] !== $id));
            $db['ticket_messages'] = array_values(array_filter($db['ticket_messages'], static fn(array $tm): bool => (int)$tm['ticket_id'] !== $id));
            abrin_audit_add($db, $admin, 'ticket.delete', 'ticket', (string)$id, 'حذف تیکت');
        });
        abrin_json(['ok' => true]);
    }

    // ── Coupons / Discount Codes ──────────────────────────────────────────
    if ($method === 'GET' && $path === '/admin/coupons') {
        abrin_require_perm($admin, 'coupons');
        $db = abrin_read();
        $rows = $db['coupons'];
        usort($rows, static fn(array $a, array $b): int => (int)$b['id'] <=> (int)$a['id']);
        abrin_json(['coupons' => $rows]);
    }

    if ($method === 'POST' && $path === '/admin/coupons') {
        abrin_require_perm($admin, 'coupons');
        $b = abrin_body();
        $code = strtoupper((string)preg_replace('/[^A-Za-z0-9_\-]/', '', trim((string)($b['code'] ?? ''))));
        $type = ((string)($b['type'] ?? 'percent')) === 'fixed' ? 'fixed' : 'percent';
        $value = max(1, (int)round((float)($b['value'] ?? 10)));
        if ($type === 'percent' && $value > 100) {
            $value = 100;
        }
        if (strlen($code) < 2) {
            abrin_fail('INVALID_CODE', 'کد تخفیف معتبر وارد کنید (حداقل ۲ حرف/عدد انگلیسی).', 400);
        }
        $rec = abrin_tx(static function (array &$db) use ($code, $type, $value, $b, $admin, $now): array {
            foreach ($db['coupons'] as $c) {
                if (strtoupper((string)$c['code']) === $code) {
                    abrin_fail('EXISTS', 'این کد تخفیف قبلاً ثبت شده است.', 409);
                }
            }
            $row = [
                'id' => abrin_next_id($db, 'coupons'),
                'code' => $code,
                'type' => $type,
                'value' => $value,
                'min_order_toman' => max(0, (int)($b['min_order_toman'] ?? 0)),
                'max_discount_toman' => max(0, (int)($b['max_discount_toman'] ?? 0)),
                'max_uses' => max(0, (int)($b['max_uses'] ?? 0)),
                'used_count' => 0,
                'expires_at' => trim((string)($b['expires_at'] ?? '')) !== '' ? trim((string)$b['expires_at']) : null,
                'note' => trim((string)($b['note'] ?? '')),
                'is_active' => array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : 1,
                'created_at' => $now,
            ];
            $db['coupons'][] = $row;
            abrin_audit_add($db, $admin, 'coupon.create', 'coupon', $code, $type . ':' . (string)$value);
            return $row;
        });
        abrin_json(['coupon' => $rec], 201);
    }

    if ($method === 'PUT' && preg_match('#^/admin/coupons/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'coupons');
        $id = (int)$m[1];
        $b = abrin_body();
        abrin_tx(static function (array &$db) use ($id, $b, $admin): void {
            $ci = abrin_index_by_id($db['coupons'], $id);
            if ($ci < 0) {
                abrin_fail('NOT_FOUND', 'کد تخفیف یافت نشد.', 404);
            }
            foreach (['type', 'note'] as $f) {
                if (isset($b[$f])) {
                    $db['coupons'][$ci][$f] = (string)$b[$f];
                }
            }
            foreach (['value', 'min_order_toman', 'max_discount_toman', 'max_uses'] as $f) {
                if (isset($b[$f])) {
                    $db['coupons'][$ci][$f] = max(0, (int)$b[$f]);
                }
            }
            if (array_key_exists('expires_at', $b)) {
                $db['coupons'][$ci]['expires_at'] = trim((string)($b['expires_at'] ?? '')) !== '' ? trim((string)$b['expires_at']) : null;
            }
            if (array_key_exists('is_active', $b)) {
                $db['coupons'][$ci]['is_active'] = !empty($b['is_active']) ? 1 : 0;
            }
            abrin_audit_add($db, $admin, 'coupon.update', 'coupon', (string)$db['coupons'][$ci]['code'], '');
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/coupons/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'coupons');
        $id = (int)$m[1];
        abrin_tx(static function (array &$db) use ($id, $admin): void {
            $db['coupons'] = array_values(array_filter($db['coupons'], static fn(array $c): bool => (int)$c['id'] !== $id));
            abrin_audit_add($db, $admin, 'coupon.delete', 'coupon', (string)$id, '');
        });
        abrin_json(['ok' => true]);
    }

    // ── Broadcast & Targeted Notifications ────────────────────────────────
    if ($method === 'GET' && $path === '/admin/notifications') {
        abrin_require_perm($admin, 'notifications');
        $db = abrin_read();
        $uMap = abrin_map_by_id($db['users']);
        $rows = array_map(static function (array $n) use ($uMap): array {
            $uid = $n['user_id'] ?? null;
            $u = $uid !== null ? ($uMap[(string)$uid] ?? null) : null;
            return array_merge($n, [
                'target_label' => $uid === null ? 'همه کاربران' : (string)($u['display_name'] ?? $u['email'] ?? ('#' . (string)$uid)),
                'read_count' => count(is_array($n['read_by'] ?? null) ? $n['read_by'] : []),
            ]);
        }, $db['notifications']);
        usort($rows, static fn(array $a, array $b): int => (int)$b['id'] <=> (int)$a['id']);
        abrin_json(['notifications' => $rows]);
    }

    if ($method === 'POST' && $path === '/admin/notifications') {
        abrin_require_perm($admin, 'notifications');
        $b = abrin_body();
        $title = trim((string)($b['title'] ?? ''));
        $body = trim((string)($b['body'] ?? ''));
        $level = (string)($b['level'] ?? 'info');
        if (!in_array($level, ['info', 'success', 'warning', 'promo'], true)) {
            $level = 'info';
        }
        $rawUid = $b['user_id'] ?? null;
        $userId = ($rawUid !== null && $rawUid !== '' && (int)$rawUid > 0) ? (int)$rawUid : null;
        if (abrin_str_len($title) < 2 || abrin_str_len($body) < 2) {
            abrin_fail('INVALID', 'عنوان و متن اعلان را وارد کنید.', 400);
        }
        $rec = abrin_tx(static function (array &$db) use ($title, $body, $level, $userId, $admin, $now): array {
            $row = [
                'id' => abrin_next_id($db, 'notifications'),
                'user_id' => $userId,
                'title' => $title,
                'body' => $body,
                'level' => $level,
                'read_by' => [],
                'created_by' => (string)$admin['username'],
                'created_at' => $now,
            ];
            $db['notifications'][] = $row;
            abrin_audit_add($db, $admin, 'notification.send', 'notification', (string)$row['id'], $title);
            return $row;
        });
        abrin_json(['notification' => $rec], 201);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/notifications/(\d+)$#', $path, $m)) {
        abrin_require_perm($admin, 'notifications');
        $id = (int)$m[1];
        abrin_tx(static function (array &$db) use ($id, $admin): void {
            $db['notifications'] = array_values(array_filter($db['notifications'], static fn(array $n): bool => (int)$n['id'] !== $id));
            abrin_audit_add($db, $admin, 'notification.delete', 'notification', (string)$id, '');
        });
        abrin_json(['ok' => true]);
    }

    // ── CSV Export (Excel-ready UTF-8 BOM) ────────────────────────────────
    if ($method === 'GET' && preg_match('#^/admin/export/(users|orders|deposits|transactions|kyc)$#', $path, $m)) {
        $entity = $m[1];
        abrin_require_perm($admin, $entity);
        $db = abrin_read();
        $uMap = abrin_map_by_id($db['users']);
        $lines = [];
        if ($entity === 'users') {
            $lines[] = ['ID', 'Email', 'Display Name', 'Wallet Balance (Toman)', 'KYC Status', 'Banned', 'Created At'];
            foreach ($db['users'] as $u) {
                $lines[] = [$u['id'], $u['email'], $u['display_name'], $u['wallet_balance'], $u['kyc_status'], $u['is_banned'], $u['created_at']];
            }
        } elseif ($entity === 'orders') {
            $lines[] = ['Code', 'Email', 'Plan', 'OS', 'Months', 'Amount (Toman)', 'Status', 'IP', 'Username', 'Expires At', 'Created At'];
            foreach ($db['vps_orders'] as $o) {
                $u = $uMap[(string)$o['user_id']] ?? null;
                $lines[] = [$o['order_code'], $u['email'] ?? '', $o['plan_name_snapshot'], $o['os_name_snapshot'], $o['billing_months'], $o['amount_toman'], $o['status'], $o['ip_address'], $o['username'], $o['expires_at'], $o['created_at']];
            }
        } elseif ($entity === 'deposits') {
            $lines[] = ['ID', 'Email', 'Amount (Toman)', 'Card', 'Tracking', 'Status', 'Note', 'Created At'];
            foreach ($db['wallet_deposits'] as $d) {
                $u = $uMap[(string)$d['user_id']] ?? null;
                $lines[] = [$d['id'], $u['email'] ?? '', $d['amount_toman'], $d['card_number_snapshot'], $d['tracking_code'], $d['status'], $d['admin_note'], $d['created_at']];
            }
        } elseif ($entity === 'transactions') {
            $lines[] = ['ID', 'Email', 'Type', 'Amount (Toman)', 'Balance After', 'Description', 'Created At'];
            foreach ($db['wallet_transactions'] as $t) {
                $u = $uMap[(string)$t['user_id']] ?? null;
                $lines[] = [$t['id'], $u['email'] ?? '', $t['type'], $t['amount_toman'], $t['balance_after'], $t['description'], $t['created_at']];
            }
        } elseif ($entity === 'kyc') {
            $lines[] = ['ID', 'Email', 'First Name', 'Last Name', 'Mobile', 'National Code', 'Birth Date', 'Doc Type', 'Status', 'Created At'];
            foreach ($db['kyc_submissions'] as $k) {
                $u = $uMap[(string)$k['user_id']] ?? null;
                $lines[] = [$k['id'], $u['email'] ?? '', $k['first_name'], $k['last_name'], $k['mobile'], $k['national_code'], $k['birth_date'], $k['doc_type'], $k['status'], $k['created_at']];
            }
        }
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="abrin-' . $entity . '-' . gmdate('Y-m-d') . '.csv"');
        header('X-Content-Type-Options: nosniff');
        echo "\xEF\xBB\xBF";
        foreach ($lines as $row) {
            echo implode(',', array_map('abrin_csv_cell', $row)) . "\r\n";
        }
        exit;
    }
}
