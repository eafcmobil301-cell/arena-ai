<?php
declare(strict_types=1);

/**
 * Full Backup & Restore routes (Zero-DB Pure PHP JSON + embedded uploads):
 *  - GET    /admin/backup                     (data-only JSON or ?full=1 with embedded base64 _uploads)
 *  - GET    /admin/backup/info                (live counts incl. unique phones, upload size, PHP limits, server snapshots)
 *  - POST   /admin/backup/restore             (multipart 'backup' file or JSON body; auto pre-restore safety snapshot)
 *  - POST   /admin/backup/snapshot            (create manual snapshot on server inside _storage/)
 *  - GET    /admin/backup/snapshots/:name     (download a server snapshot)
 *  - POST   /admin/backup/snapshots/:name/restore (one-click rollback to a server snapshot)
 *  - DELETE /admin/backup/snapshots/:name     (delete a server snapshot)
 *  - GET    /admin/export/phones              (UTF-8 BOM Excel CSV of all mobile/phone numbers + users)
 */

function abrin_safe_upload_filename(string $name): ?string {
    $base = basename($name);
    if ($base !== $name || $base === '' || $base === 'index.html' || str_starts_with($base, '.')) {
        return null;
    }
    if (!preg_match('/^[a-zA-Z0-9._\-]{1,140}$/', $base)) {
        return null;
    }
    $lower = strtolower($base);
    foreach (['.php', '.phtml', '.phar', '.php3', '.php4', '.php5', '.php7', '.php8', '.cgi', '.pl', '.sh', '.htaccess', '.htpasswd'] as $bad) {
        if (str_contains($lower, $bad)) {
            return null;
        }
    }
    return $base;
}

function abrin_list_backup_snapshots(): array {
    $out = [];
    if (!is_dir(ABRIN_STORAGE)) {
        return $out;
    }
    $items = @scandir(ABRIN_STORAGE);
    if (!is_array($items)) {
        return $out;
    }
    foreach ($items as $f) {
        if (!preg_match('/^abrin-(pre-restore|snapshot)-\d{8}-\d{6}\.json$/', $f, $m)) {
            continue;
        }
        $fp = ABRIN_STORAGE . '/' . $f;
        if (!is_file($fp)) {
            continue;
        }
        $out[] = [
            'name' => $f,
            'kind' => $m[1] === 'pre-restore' ? 'auto_pre_restore' : 'manual',
            'bytes' => (int)@filesize($fp),
            'created_at' => gmdate('Y-m-d H:i:s', (int)@filemtime($fp)),
        ];
    }
    usort($out, static fn(array $a, array $b): int => strcmp((string)$b['name'], (string)$a['name']));
    return $out;
}

function abrin_count_unique_phones(array $db): int {
    $set = [];
    foreach ($db['kyc_submissions'] ?? [] as $k) {
        $m = abrin_normalize_iran_mobile((string)($k['mobile'] ?? ''));
        if ($m !== '') {
            $set[$m] = true;
        }
    }
    return count($set);
}

function abrin_rebuild_sequences(array $db): array {
    $lists = [
        'users', 'user_sessions', 'admin_users', 'admin_sessions',
        'kyc_submissions', 'vps_plans', 'os_images',
        'wallet_deposits', 'wallet_transactions', 'vps_orders',
        'tickets', 'ticket_messages', 'faqs', 'blog_posts', 'audit_logs',
        'coupons', 'notifications', 'visit_events',
    ];
    $seq = is_array($db['_seq'] ?? null) ? $db['_seq'] : [];
    foreach ($lists as $t) {
        $max = (int)($seq[$t] ?? 0);
        foreach ($db[$t] ?? [] as $row) {
            if (is_array($row) && isset($row['id']) && is_numeric($row['id'])) {
                $v = (int)$row['id'];
                if ($v > $max) {
                    $max = $v;
                }
            }
        }
        $seq[$t] = $max;
    }
    $db['_seq'] = $seq;
    return $db;
}

function abrin_apply_restore_payload(array $payload, array $admin, string $now, bool $keepSession, bool $restoreUploads, string $sourceLabel): array {
    foreach (['settings', 'users', 'vps_plans', 'admin_users'] as $req) {
        if (!isset($payload[$req]) || !is_array($payload[$req])) {
            abrin_fail('INVALID_BACKUP', 'فایل بکاپ معتبر نیست (بخش ' . $req . ' یافت نشد).', 400);
        }
    }
    if (empty($payload['admin_users'])) {
        abrin_fail('INVALID_BACKUP', 'فایل بکاپ باید حداقل یک حساب مدیر داشته باشد.', 400);
    }

    $uploads = (isset($payload['_uploads']) && is_array($payload['_uploads'])) ? $payload['_uploads'] : [];
    unset($payload['_uploads'], $payload['_backup_meta']);
    $normalized = abrin_rebuild_sequences(abrin_ensure_tables($payload));

    // Identify current admin session row so the admin isn't logged out unnecessarily
    $curTok = (string)($_COOKIE['abrin_admin_sid'] ?? '');
    $curHash = $curTok !== '' ? hash('sha256', $curTok) : '';

    $restoredUploads = 0;
    if ($restoreUploads && !empty($uploads)) {
        if (!is_dir(ABRIN_UPLOADS)) {
            @mkdir(ABRIN_UPLOADS, 0750, true);
        }
        foreach ($uploads as $fname => $b64) {
            if (!is_string($fname) || !is_string($b64)) {
                continue;
            }
            $safe = abrin_safe_upload_filename($fname);
            if ($safe === null) {
                continue;
            }
            $bin = base64_decode($b64, true);
            if ($bin === false) {
                continue;
            }
            $dest = ABRIN_UPLOADS . '/' . $safe;
            if (@file_put_contents($dest, $bin) !== false) {
                @chmod($dest, 0640);
                $restoredUploads++;
            }
        }
        if (!is_file(ABRIN_UPLOADS . '/index.html')) {
            @file_put_contents(ABRIN_UPLOADS . '/index.html', '');
        }
    }

    $sessionKept = false;
    $snapshotName = '';
    abrin_tx(static function (array &$db) use ($normalized, $admin, $now, $keepSession, $curHash, $sourceLabel, &$sessionKept, &$snapshotName): void {
        if (is_file(ABRIN_DATA_FILE)) {
            $snapshotName = 'abrin-pre-restore-' . gmdate('Ymd-His') . '.json';
            @copy(ABRIN_DATA_FILE, ABRIN_STORAGE . '/' . $snapshotName);
            @chmod(ABRIN_STORAGE . '/' . $snapshotName, 0640);
        }

        $activeCurSession = null;
        if ($keepSession && $curHash !== '') {
            foreach ($db['admin_sessions'] as $s) {
                if (hash_equals((string)($s['token_hash'] ?? ''), $curHash)) {
                    $activeCurSession = $s;
                    break;
                }
            }
        }

        $db = $normalized;

        if ($keepSession && $activeCurSession !== null) {
            // Find matching admin in restored DB by id or username
            $targetAdminId = null;
            foreach ($db['admin_users'] as $a) {
                if ((int)$a['id'] === (int)$admin['id'] || strtolower((string)$a['username']) === strtolower((string)$admin['username'])) {
                    $targetAdminId = (int)$a['id'];
                    break;
                }
            }
            if ($targetAdminId !== null) {
                $activeCurSession['admin_id'] = $targetAdminId;
                $activeCurSession['id'] = abrin_next_id($db, 'admin_sessions');
                $db['admin_sessions'] = array_values(array_filter(
                    $db['admin_sessions'],
                    static fn(array $s): bool => !hash_equals((string)($s['token_hash'] ?? ''), $curHash)
                ));
                $db['admin_sessions'][] = $activeCurSession;
                $sessionKept = true;
            }
        }

        $db['settings']['_restored_at'] = $now;
        abrin_audit_add($db, $admin, 'backup.restore', 'system', '', 'بازگردانی بکاپ (' . $sourceLabel . ')');
    });

    return [
        'ok' => true,
        'snapshot_created' => $snapshotName,
        'session_kept' => $sessionKept,
        'restored' => [
            'users' => count($normalized['users']),
            'phones' => abrin_count_unique_phones($normalized),
            'kyc' => count($normalized['kyc_submissions']),
            'orders' => count($normalized['vps_orders']),
            'deposits' => count($normalized['wallet_deposits']),
            'transactions' => count($normalized['wallet_transactions']),
            'tickets' => count($normalized['tickets']),
            'plans' => count($normalized['vps_plans']),
            'os_images' => count($normalized['os_images']),
            'coupons' => count($normalized['coupons']),
            'notifications' => count($normalized['notifications']),
            'admins' => count($normalized['admin_users']),
            'uploads' => $restoredUploads,
        ],
        'message' => 'تمام اطلاعات فایل بکاپ با موفقیت روی سایت پیاده شد.',
    ];
}

function abrin_handle_backup_routes(string $method, string $path, array $admin, string $now): void {
    // ── Backup Info & Snapshots ───────────────────────────────────────────
    if ($method === 'GET' && $path === '/admin/backup/info') {
        abrin_require_perm($admin, 'backup');
        $db = abrin_read();
        $storeBytes = is_file(ABRIN_DATA_FILE) ? (int)@filesize(ABRIN_DATA_FILE) : 0;
        $uploadCount = 0;
        $uploadBytes = 0;
        if (is_dir(ABRIN_UPLOADS)) {
            $items = @scandir(ABRIN_UPLOADS);
            if (is_array($items)) {
                foreach ($items as $f) {
                    if (abrin_safe_upload_filename($f) === null) {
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
        abrin_json([
            'store_bytes' => $storeBytes,
            'uploads_count' => $uploadCount,
            'uploads_bytes' => $uploadBytes,
            'upload_max_filesize' => (string)ini_get('upload_max_filesize'),
            'post_max_size' => (string)ini_get('post_max_size'),
            'last_backup_at' => (string)($db['settings']['_last_backup_at'] ?? ''),
            'last_restore_at' => (string)($db['settings']['_restored_at'] ?? ''),
            'counts' => [
                'users' => count($db['users']),
                'phones' => abrin_count_unique_phones($db),
                'kyc' => count($db['kyc_submissions']),
                'orders' => count($db['vps_orders']),
                'deposits' => count($db['wallet_deposits']),
                'transactions' => count($db['wallet_transactions']),
                'tickets' => count($db['tickets']),
                'plans' => count($db['vps_plans']),
                'os_images' => count($db['os_images']),
                'coupons' => count($db['coupons']),
                'notifications' => count($db['notifications']),
                'blog_posts' => count($db['blog_posts']),
                'faqs' => count($db['faqs']),
                'admins' => count($db['admin_users']),
                'settings' => count($db['settings']),
            ],
            'snapshots' => abrin_list_backup_snapshots(),
        ]);
    }

    // ── Download Backup (full=1 includes embedded base64 uploads) ─────────
    if ($method === 'GET' && $path === '/admin/backup') {
        abrin_require_perm($admin, 'backup');
        $full = ((string)($_GET['full'] ?? '0')) === '1';
        $db = abrin_tx(static function (array &$d) use ($admin, $now, $full): array {
            $d['settings']['_last_backup_at'] = $now;
            abrin_audit_add($d, $admin, 'backup.download', 'system', 'backup', $full ? 'دانلود بکاپ کامل با فایل‌ها' : 'دانلود بکاپ اطلاعات');
            return $d;
        });

        $stamp = gmdate('Y-m-d-His');
        $fname = $full ? ('abrincloud-full-backup-' . $stamp . '.json') : ('abrincloud-backup-' . $stamp . '.json');
        header('Content-Type: application/json; charset=utf-8');
        header('Content-Disposition: attachment; filename="' . $fname . '"');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');

        $meta = [
            'format' => 'abrincloud-backup-v2',
            'full' => $full,
            'exported_at' => $now,
            'domain' => (string)($db['settings']['domain'] ?? 'unlimited313.site'),
            'phones_count' => abrin_count_unique_phones($db),
        ];

        $payload = array_merge(['_backup_meta' => $meta], $db);
        if (!$full) {
            echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            exit;
        }

        // Stream full backup + base64 uploads one file at a time to stay friendly to shared-host memory
        $baseJson = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($baseJson === false) {
            abrin_fail('ENCODE_ERROR', 'خطا در آماده‌سازی فایل بکاپ.', 500);
        }
        echo substr($baseJson, 0, -1) . ',"_uploads":{';
        $first = true;
        if (is_dir(ABRIN_UPLOADS)) {
            $items = @scandir(ABRIN_UPLOADS);
            if (is_array($items)) {
                foreach ($items as $f) {
                    $safe = abrin_safe_upload_filename($f);
                    if ($safe === null) {
                        continue;
                    }
                    $fp = ABRIN_UPLOADS . '/' . $safe;
                    if (!is_file($fp)) {
                        continue;
                    }
                    $bin = @file_get_contents($fp);
                    if ($bin === false) {
                        continue;
                    }
                    if (!$first) {
                        echo ',';
                    }
                    $first = false;
                    echo json_encode($safe) . ':"' . base64_encode($bin) . '"';
                    unset($bin);
                }
            }
        }
        echo '}}';
        exit;
    }

    // ── Restore Backup (multipart file upload OR JSON body) ───────────────
    if ($method === 'POST' && $path === '/admin/backup/restore') {
        abrin_require_perm($admin, 'backup');
        $raw = '';
        $keepSession = true;
        $restoreUploads = true;
        $sourceLabel = 'فایل آپلودشده';

        if (isset($_FILES['backup']) && is_array($_FILES['backup'])) {
            $err = (int)($_FILES['backup']['error'] ?? UPLOAD_ERR_NO_FILE);
            if ($err !== UPLOAD_ERR_OK) {
                $msg = ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE)
                    ? 'حجم فایل بکاپ از سقف مجاز آپلود PHP سرور بیشتر است (از بکاپ سبک بدون عکس استفاده کنید یا سقف upload_max_filesize را افزایش دهید).'
                    : 'خطا در دریافت فایل بکاپ.';
                abrin_fail('UPLOAD_ERROR', $msg, 400);
            }
            $tmp = (string)($_FILES['backup']['tmp_name'] ?? '');
            $read = $tmp !== '' ? @file_get_contents($tmp) : false;
            if ($read === false || $read === '') {
                abrin_fail('EMPTY_FILE', 'فایل بکاپ خالی است.', 400);
            }
            $raw = $read;
            $keepSession = ((string)($_POST['keep_session'] ?? '1')) !== '0';
            $restoreUploads = ((string)($_POST['restore_uploads'] ?? '1')) !== '0';
            $sourceLabel = (string)basename((string)($_FILES['backup']['name'] ?? 'backup.json'));
            $decoded = json_decode($raw, true);
            if (!is_array($decoded)) {
                abrin_fail('INVALID_JSON', 'فایل انتخاب‌شده یک فایل JSON بکاپ معتبر نیست.', 400);
            }
            $payload = isset($decoded['data']) && is_array($decoded['data']) ? $decoded['data'] : $decoded;
        } else {
            $b = abrin_body();
            if (empty($b)) {
                abrin_fail('EMPTY_BODY', 'فایل بکاپ ارسال نشد (یا حجم آن از سقف post_max_size سرور بیشتر است).', 400);
            }
            $keepSession = !array_key_exists('keep_session', $b) || !empty($b['keep_session']);
            $restoreUploads = !array_key_exists('restore_uploads', $b) || !empty($b['restore_uploads']);
            $payload = isset($b['data']) && is_array($b['data']) ? $b['data'] : $b;
        }

        $result = abrin_apply_restore_payload($payload, $admin, $now, $keepSession, $restoreUploads, $sourceLabel);
        abrin_json($result);
    }

    // ── Manual Server Snapshot & Rollback ─────────────────────────────────
    if ($method === 'POST' && $path === '/admin/backup/snapshot') {
        abrin_require_perm($admin, 'backup');
        $name = 'abrin-snapshot-' . gmdate('Ymd-His') . '.json';
        abrin_tx(static function (array &$db) use ($admin, $now, $name): void {
            if (is_file(ABRIN_DATA_FILE)) {
                @copy(ABRIN_DATA_FILE, ABRIN_STORAGE . '/' . $name);
                @chmod(ABRIN_STORAGE . '/' . $name, 0640);
            }
            $db['settings']['_last_backup_at'] = $now;
            abrin_audit_add($db, $admin, 'backup.snapshot', 'system', $name, 'ایجاد اسنپ‌شات فوری روی سرور');
        });
        abrin_json(['ok' => true, 'name' => $name, 'message' => 'یک بکاپ فوری روی سرور ذخیره شد.'], 201);
    }

    if ($method === 'GET' && preg_match('#^/admin/backup/snapshots/(abrin-(?:pre-restore|snapshot)-\d{8}-\d{6}\.json)$#', $path, $m)) {
        abrin_require_perm($admin, 'backup');
        $fp = ABRIN_STORAGE . '/' . $m[1];
        if (!is_file($fp)) {
            abrin_fail('NOT_FOUND', 'فایل اسنپ‌شات یافت نشد.', 404);
        }
        header('Content-Type: application/json; charset=utf-8');
        header('Content-Disposition: attachment; filename="' . $m[1] . '"');
        header('Cache-Control: no-store');
        readfile($fp);
        exit;
    }

    if ($method === 'POST' && preg_match('#^/admin/backup/snapshots/(abrin-(?:pre-restore|snapshot)-\d{8}-\d{6}\.json)/restore$#', $path, $m)) {
        abrin_require_perm($admin, 'backup');
        $fp = ABRIN_STORAGE . '/' . $m[1];
        if (!is_file($fp)) {
            abrin_fail('NOT_FOUND', 'فایل اسنپ‌شات یافت نشد.', 404);
        }
        $raw = @file_get_contents($fp);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($decoded)) {
            abrin_fail('INVALID_JSON', 'فایل اسنپ‌شات خراب است.', 400);
        }
        $result = abrin_apply_restore_payload($decoded, $admin, $now, true, false, 'اسنپ‌شات ' . $m[1]);
        abrin_json($result);
    }

    if ($method === 'DELETE' && preg_match('#^/admin/backup/snapshots/(abrin-(?:pre-restore|snapshot)-\d{8}-\d{6}\.json)$#', $path, $m)) {
        abrin_require_perm($admin, 'backup');
        $fp = ABRIN_STORAGE . '/' . $m[1];
        if (is_file($fp)) {
            @unlink($fp);
        }
        abrin_json(['ok' => true]);
    }

    // ── Export All Phone Numbers + User Contacts CSV ──────────────────────
    if ($method === 'GET' && $path === '/admin/export/phones') {
        abrin_require_perm($admin, 'backup');
        $db = abrin_read();
        $kycByUser = [];
        foreach ($db['kyc_submissions'] as $k) {
            $uid = (string)($k['user_id'] ?? '');
            if (!isset($kycByUser[$uid]) || strcmp((string)($k['created_at'] ?? ''), (string)($kycByUser[$uid]['created_at'] ?? '')) > 0) {
                $kycByUser[$uid] = $k;
            }
        }
        $lines = [['User ID', 'Display Name', 'Full Name (KYC)', 'Mobile', 'National Code', 'Email', 'Wallet Balance (Toman)', 'KYC Status', 'Created At']];
        foreach ($db['users'] as $u) {
            $k = $kycByUser[(string)$u['id']] ?? null;
            $full = $k ? trim((string)($k['first_name'] ?? '') . ' ' . (string)($k['last_name'] ?? '')) : '';
            $mob = $k ? abrin_normalize_iran_mobile((string)($k['mobile'] ?? '')) : '';
            $lines[] = [
                $u['id'], $u['display_name'], $full, $mob,
                $k ? (string)($k['national_code'] ?? '') : '',
                $u['email'], $u['wallet_balance'], $u['kyc_status'], $u['created_at'],
            ];
        }
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="abrin-phones-and-users-' . gmdate('Y-m-d') . '.csv"');
        header('X-Content-Type-Options: nosniff');
        echo "\xEF\xBB\xBF";
        foreach ($lines as $row) {
            echo implode(',', array_map('abrin_csv_cell', $row)) . "\r\n";
        }
        exit;
    }
}
