<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$rawPath = (string)(parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/');
$path = (string)preg_replace('#^/api#', '', $rawPath);
$path = $path === '' ? '/' : rtrim($path, '/');
if ($path === '') {
    $path = '/';
}

$now = abrin_now();

try {
    // --- PUBLIC ---
    if ($method === 'GET' && $path === '/health') {
        abrin_json(['ok' => true, 'storage' => 'json']);
    }

    // --- PUBLIC VISITOR TRACKING (self-hosted analytics; bots filtered) ---
    if ($method === 'POST' && $path === '/track/visit') {
        $b = abrin_body();
        abrin_json(abrin_visit_track(is_array($b) ? $b : []));
    }

    if ($method === 'GET' && $path === '/bootstrap') {
        $db = abrin_read();
        $plans = array_values(array_filter($db['vps_plans'], static fn(array $p): bool => !empty($p['is_active'])));
        usort($plans, static fn(array $a, array $b): int => (((int)($a['sort_order'] ?? 0)) <=> ((int)($b['sort_order'] ?? 0))) ?: (((int)$a['id']) <=> ((int)$b['id'])));

        $osList = array_values(array_filter($db['os_images'], static fn(array $o): bool => !empty($o['is_active'])));
        usort($osList, static fn(array $a, array $b): int => (((int)($a['sort_order'] ?? 0)) <=> ((int)($b['sort_order'] ?? 0))) ?: (((int)$a['id']) <=> ((int)$b['id'])));

        $faqs = array_values(array_filter($db['faqs'], static fn(array $f): bool => !empty($f['is_active'])));
        usort($faqs, static fn(array $a, array $b): int => (((int)($a['sort_order'] ?? 0)) <=> ((int)($b['sort_order'] ?? 0))) ?: (((int)$a['id']) <=> ((int)$b['id'])));

        $pubPosts = array_values(array_filter($db['blog_posts'], static fn(array $b): bool => !empty($b['is_published'])));
        usort($pubPosts, static fn(array $a, array $b): int => strcmp((string)($b['published_at'] ?? ''), (string)($a['published_at'] ?? '')));
        $posts = array_map(static fn(array $p): array => [
            'id' => (int)$p['id'],
            'slug' => (string)$p['slug'],
            'title' => (string)$p['title'],
            'excerpt' => (string)($p['excerpt'] ?? ''),
            'reading_minutes' => (int)($p['reading_minutes'] ?? 4),
            'published_at' => (string)($p['published_at'] ?? ''),
            'keywords' => (string)($p['keywords'] ?? ''),
        ], $pubPosts);

        abrin_json([
            'settings' => abrin_public_settings($db['settings']),
            'plans' => $plans,
            'os_images' => $osList,
            'faqs' => $faqs,
            'posts' => $posts,
        ]);
    }

    if ($method === 'GET' && preg_match('#^/blog/([^/]+)$#', $path, $m)) {
        $slug = urldecode($m[1]);
        $db = abrin_read();
        foreach ($db['blog_posts'] as $post) {
            if ((string)($post['slug'] ?? '') === $slug && !empty($post['is_published'])) {
                abrin_json(['post' => $post]);
            }
        }
        abrin_fail('NOT_FOUND', 'مقاله یافت نشد.', 404);
    }

    // --- USER AUTH ---
    if ($method === 'GET' && $path === '/auth/me') {
        $db = abrin_read();
        $u = abrin_find_user_session($db);
        $s = $db['settings'];
        abrin_json([
            'user' => abrin_sanitize_user($u),
            'csrfToken' => $u !== null ? (string)$u['csrf_token'] : null,
            'google' => [
                'configured' => !empty($s['google_client_id']) && !empty($s['google_client_secret']),
                'demoEnabled' => ((string)($s['google_demo_enabled'] ?? '0')) !== '0',
            ],
        ]);
    }

    if ($method === 'GET' && $path === '/auth/google/start') {
        $s = abrin_read()['settings'];
        if (empty($s['google_client_id']) || empty($s['google_client_secret'])) {
            header('Location: /register?google=not_configured');
            exit;
        }
        $state = bin2hex(random_bytes(20));
        abrin_set_cookie('abrin_oauth_state', $state, 600);
        $params = http_build_query([
            'client_id' => (string)$s['google_client_id'],
            'redirect_uri' => abrin_origin() . '/api/auth/google/callback',
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'prompt' => 'select_account',
            'state' => $state,
        ]);
        header('Location: https://accounts.google.com/o/oauth2/v2/auth?' . $params);
        exit;
    }

    if ($method === 'GET' && $path === '/auth/google/callback') {
        $s = abrin_read()['settings'];
        $code = (string)($_GET['code'] ?? '');
        $state = (string)($_GET['state'] ?? '');
        if ($code === '' || $state === '' || !hash_equals((string)($_COOKIE['abrin_oauth_state'] ?? ''), $state)) {
            header('Location: /login?error=oauth_state');
            exit;
        }
        abrin_set_cookie('abrin_oauth_state', '', -1);

        $tokens = abrin_http_request(
            'https://oauth2.googleapis.com/token',
            'POST',
            http_build_query([
                'code' => $code,
                'client_id' => (string)($s['google_client_id'] ?? ''),
                'client_secret' => (string)($s['google_client_secret'] ?? ''),
                'redirect_uri' => abrin_origin() . '/api/auth/google/callback',
                'grant_type' => 'authorization_code',
            ]),
            ['Content-Type: application/x-www-form-urlencoded']
        );
        if (empty($tokens['access_token'])) {
            header('Location: /login?error=oauth_token');
            exit;
        }
        $info = abrin_http_request(
            'https://www.googleapis.com/oauth2/v3/userinfo',
            'GET',
            null,
            ['Authorization: Bearer ' . (string)$tokens['access_token']]
        );
        if (empty($info['email'])) {
            header('Location: /login?error=oauth_email');
            exit;
        }
        $email = strtolower((string)$info['email']);
        $sub = (string)($info['sub'] ?? '');
        $res = abrin_tx(static function (array &$db) use ($email, $sub, $info, $now): array {
            $userIdx = -1;
            foreach ($db['users'] as $i => $u) {
                if (($sub !== '' && (string)($u['google_id'] ?? '') === $sub) || strtolower((string)$u['email']) === $email) {
                    $userIdx = (int)$i;
                    break;
                }
            }
            if ($userIdx < 0) {
                $uid = abrin_next_id($db, 'users');
                $db['users'][] = [
                    'id' => $uid,
                    'email' => $email,
                    'google_id' => $sub !== '' ? $sub : null,
                    'display_name' => (string)($info['name'] ?? ''),
                    'avatar_url' => (string)($info['picture'] ?? ''),
                    'password_hash' => null,
                    'profile_completed' => 0,
                    'wallet_balance' => 0,
                    'kyc_status' => 'not_submitted',
                    'is_banned' => 0,
                    'ban_reason' => '',
                    'last_login_at' => $now,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $userIdx = count($db['users']) - 1;
            }
            $user = $db['users'][$userIdx];
            if (!empty($user['is_banned'])) {
                return ['banned' => true];
            }
            $sess = abrin_create_user_session_in($db, (int)$user['id'], $now);
            return ['banned' => false, 'token' => $sess['token'], 'completed' => !empty($user['profile_completed'])];
        });
        if (!empty($res['banned'])) {
            header('Location: /login?error=banned');
            exit;
        }
        abrin_set_cookie('abrin_user_sid', (string)$res['token'], 14 * 86400);
        header('Location: ' . (!empty($res['completed']) ? '/dashboard' : '/register?step=onboarding'));
        exit;
    }

    if ($method === 'POST' && $path === '/auth/google/demo') {
        $b = abrin_body();
        $email = strtolower(trim((string)($b['email'] ?? '')));
        $name = abrin_str_sub(trim((string)($b['name'] ?? '')), 0, 80);
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            abrin_fail('INVALID_EMAIL', 'ایمیل معتبر نیست.', 400);
        }
        $res = abrin_tx(static function (array &$db) use ($email, $name, $now): array {
            if (((string)($db['settings']['google_demo_enabled'] ?? '0')) === '0') {
                abrin_fail('DEMO_DISABLED', 'ورود آزمایشی غیرفعال است.', 403);
            }
            $idx = -1;
            foreach ($db['users'] as $i => $u) {
                if (strtolower((string)$u['email']) === $email) {
                    $idx = (int)$i;
                    break;
                }
            }
            if ($idx < 0) {
                if (((string)($db['settings']['registration_enabled'] ?? '1')) === '0') {
                    abrin_fail('REG_DISABLED', 'ثبت‌نام کاربر جدید موقتاً غیرفعال است.', 403);
                }
                $uid = abrin_next_id($db, 'users');
                $db['users'][] = [
                    'id' => $uid,
                    'email' => $email,
                    'google_id' => 'demo-google-' . substr(hash('sha256', $email), 0, 20),
                    'display_name' => $name,
                    'avatar_url' => '',
                    'password_hash' => null,
                    'profile_completed' => 0,
                    'wallet_balance' => 0,
                    'kyc_status' => 'not_submitted',
                    'is_banned' => 0,
                    'ban_reason' => '',
                    'last_login_at' => $now,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $idx = count($db['users']) - 1;
            }
            $user = $db['users'][$idx];
            if (!empty($user['is_banned'])) {
                abrin_fail('BANNED', (string)($user['ban_reason'] ?: 'مسدود شده است.'), 403);
            }
            $sess = abrin_create_user_session_in($db, (int)$user['id'], $now);
            return ['user' => $db['users'][$idx], 'sess' => $sess];
        });
        abrin_set_cookie('abrin_user_sid', (string)$res['sess']['token'], 14 * 86400);
        abrin_json([
            'user' => abrin_sanitize_user($res['user']),
            'csrfToken' => (string)$res['sess']['csrf'],
            'needsOnboarding' => empty($res['user']['profile_completed']),
        ]);
    }

    if ($method === 'POST' && $path === '/auth/complete-profile') {
        $u = abrin_require_user();
        $b = abrin_body();
        $name = trim((string)($b['display_name'] ?? ''));
        $pw = (string)($b['password'] ?? '');
        if (abrin_str_len($name) < 2) {
            abrin_fail('INVALID_NAME', 'نام حداقل ۲ کاراکتر باشد.', 400);
        }
        if (strlen($pw) < 6) {
            abrin_fail('WEAK_PASSWORD', 'رمز عبور حداقل ۶ کاراکتر باشد.', 400);
        }
        $uid = (int)$u['id'];
        $updated = abrin_tx(static function (array &$db) use ($uid, $name, $pw, $now): array {
            $i = abrin_index_by_id($db['users'], $uid);
            if ($i < 0) {
                abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
            }
            $db['users'][$i]['display_name'] = $name;
            $db['users'][$i]['password_hash'] = password_hash($pw, PASSWORD_DEFAULT);
            $db['users'][$i]['profile_completed'] = 1;
            $db['users'][$i]['updated_at'] = $now;
            return $db['users'][$i];
        });
        abrin_json(['user' => abrin_sanitize_user($updated)]);
    }

    if ($method === 'POST' && $path === '/auth/register') {
        $b = abrin_body();
        $email = strtolower(trim((string)($b['email'] ?? '')));
        $name = trim((string)($b['display_name'] ?? ''));
        $pw = (string)($b['password'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            abrin_fail('INVALID_EMAIL', 'ایمیل معتبر نیست.', 400);
        }
        if (abrin_str_len($name) < 2) {
            abrin_fail('INVALID_NAME', 'نام معتبر وارد کنید.', 400);
        }
        if (strlen($pw) < 6) {
            abrin_fail('WEAK_PASSWORD', 'رمز عبور حداقل ۶ کاراکتر باشد.', 400);
        }
        $res = abrin_tx(static function (array &$db) use ($email, $name, $pw, $now): array {
            if (((string)($db['settings']['registration_enabled'] ?? '1')) === '0') {
                abrin_fail('REG_DISABLED', 'ثبت‌نام کاربر جدید موقتاً توسط مدیریت غیرفعال شده است.', 403);
            }
            foreach ($db['users'] as $u) {
                if (strtolower((string)$u['email']) === $email) {
                    abrin_fail('EMAIL_EXISTS', 'این ایمیل قبلاً ثبت شده است.', 409);
                }
            }
            $uid = abrin_next_id($db, 'users');
            $user = [
                'id' => $uid,
                'email' => $email,
                'google_id' => null,
                'display_name' => $name,
                'avatar_url' => '',
                'password_hash' => password_hash($pw, PASSWORD_DEFAULT),
                'profile_completed' => 1,
                'wallet_balance' => 0,
                'kyc_status' => 'not_submitted',
                'is_banned' => 0,
                'ban_reason' => '',
                'last_login_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $db['users'][] = $user;
            $sess = abrin_create_user_session_in($db, $uid, $now);
            return ['user' => $user, 'sess' => $sess];
        });
        abrin_set_cookie('abrin_user_sid', (string)$res['sess']['token'], 14 * 86400);
        abrin_json(['user' => abrin_sanitize_user($res['user']), 'csrfToken' => (string)$res['sess']['csrf']], 201);
    }

    if ($method === 'POST' && $path === '/auth/login') {
        $b = abrin_body();
        $email = strtolower(trim((string)($b['email'] ?? '')));
        $pw = (string)($b['password'] ?? '');
        $res = abrin_tx(static function (array &$db) use ($email, $pw, $now): array {
            $idx = -1;
            foreach ($db['users'] as $i => $u) {
                if (strtolower((string)$u['email']) === $email) {
                    $idx = (int)$i;
                    break;
                }
            }
            if ($idx < 0 || empty($db['users'][$idx]['password_hash']) || !password_verify($pw, (string)$db['users'][$idx]['password_hash'])) {
                abrin_fail('INVALID_CREDENTIALS', 'ایمیل یا رمز عبور اشتباه است.', 401);
            }
            if (!empty($db['users'][$idx]['is_banned'])) {
                abrin_fail('BANNED', (string)($db['users'][$idx]['ban_reason'] ?: 'مسدود است.'), 403);
            }
            $sess = abrin_create_user_session_in($db, (int)$db['users'][$idx]['id'], $now);
            return ['user' => $db['users'][$idx], 'sess' => $sess];
        });
        abrin_set_cookie('abrin_user_sid', (string)$res['sess']['token'], 14 * 86400);
        abrin_json([
            'user' => abrin_sanitize_user($res['user']),
            'csrfToken' => (string)$res['sess']['csrf'],
            'needsOnboarding' => empty($res['user']['profile_completed']),
        ]);
    }

    if ($method === 'POST' && $path === '/auth/logout') {
        $token = (string)($_COOKIE['abrin_user_sid'] ?? '');
        if ($token !== '') {
            $hash = hash('sha256', $token);
            abrin_tx(static function (array &$db) use ($hash): void {
                $db['user_sessions'] = array_values(array_filter(
                    $db['user_sessions'],
                    static fn(array $s): bool => (string)($s['token_hash'] ?? '') !== $hash
                ));
            });
        }
        abrin_set_cookie('abrin_user_sid', '', -1);
        abrin_json(['ok' => true]);
    }

    if ($method === 'PATCH' && $path === '/auth/profile') {
        $u = abrin_require_user();
        $name = trim((string)(abrin_body()['display_name'] ?? ''));
        if (abrin_str_len($name) < 2) {
            abrin_fail('INVALID_NAME', 'نام معتبر وارد کنید.', 400);
        }
        $uid = (int)$u['id'];
        $updated = abrin_tx(static function (array &$db) use ($uid, $name, $now): array {
            $i = abrin_index_by_id($db['users'], $uid);
            if ($i < 0) {
                abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
            }
            $db['users'][$i]['display_name'] = $name;
            $db['users'][$i]['updated_at'] = $now;
            return $db['users'][$i];
        });
        abrin_json(['user' => abrin_sanitize_user($updated)]);
    }

    if ($method === 'POST' && $path === '/auth/change-password') {
        $u = abrin_require_user();
        $b = abrin_body();
        $cur = (string)($b['current_password'] ?? '');
        $nxt = (string)($b['new_password'] ?? '');
        if (strlen($nxt) < 6) {
            abrin_fail('WEAK_PASSWORD', 'رمز جدید حداقل ۶ کاراکتر باشد.', 400);
        }
        $uid = (int)$u['id'];
        abrin_tx(static function (array &$db) use ($uid, $cur, $nxt, $now): void {
            $i = abrin_index_by_id($db['users'], $uid);
            if ($i < 0) {
                abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
            }
            if (!empty($db['users'][$i]['password_hash']) && !password_verify($cur, (string)$db['users'][$i]['password_hash'])) {
                abrin_fail('WRONG_PASSWORD', 'رمز فعلی اشتباه است.', 400);
            }
            $db['users'][$i]['password_hash'] = password_hash($nxt, PASSWORD_DEFAULT);
            $db['users'][$i]['updated_at'] = $now;
        });
        abrin_json(['ok' => true]);
    }

    // --- USER DASHBOARD ---
    if ($method === 'GET' && $path === '/dashboard/summary') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $db = abrin_read();

        $myOrders = array_values(array_filter($db['vps_orders'], static fn(array $o): bool => (int)$o['user_id'] === $uid));
        usort($myOrders, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));

        $myTx = array_values(array_filter($db['wallet_transactions'], static fn(array $t): bool => (int)$t['user_id'] === $uid));
        usort($myTx, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));

        $myKyc = array_values(array_filter($db['kyc_submissions'], static fn(array $k): bool => (int)$k['user_id'] === $uid));
        usort($myKyc, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
        $latestKyc = null;
        if ($myKyc !== []) {
            $lk = $myKyc[0];
            $latestKyc = [
                'id' => (int)$lk['id'],
                'status' => (string)$lk['status'],
                'admin_note' => (string)($lk['admin_note'] ?? ''),
                'created_at' => (string)$lk['created_at'],
                'reviewed_at' => $lk['reviewed_at'] ?? null,
            ];
        }

        $activeOrders = count(array_filter($myOrders, static fn(array $o): bool => $o['status'] === 'active'));
        $pendingOrders = count(array_filter($myOrders, static fn(array $o): bool => $o['status'] === 'pending'));
        $openTickets = count(array_filter($db['tickets'], static fn(array $t): bool => (int)$t['user_id'] === $uid && $t['status'] !== 'closed'));
        $pendingDeposits = count(array_filter($db['wallet_deposits'], static fn(array $d): bool => (int)$d['user_id'] === $uid && $d['status'] === 'pending'));

        abrin_json([
            'user' => abrin_sanitize_user($u),
            'stats' => [
                'activeOrders' => $activeOrders,
                'pendingOrders' => $pendingOrders,
                'openTickets' => $openTickets,
                'pendingDeposits' => $pendingDeposits,
            ],
            'recentOrders' => array_slice($myOrders, 0, 4),
            'recentTx' => array_slice($myTx, 0, 5),
            'latestKyc' => $latestKyc,
        ]);
    }

    if ($method === 'GET' && $path === '/kyc') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $db = abrin_read();
        $files = abrin_map_by_id($db['stored_files']);
        $subs = array_values(array_filter($db['kyc_submissions'], static fn(array $k): bool => (int)$k['user_id'] === $uid));
        usort($subs, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
        foreach ($subs as &$row) {
            $f = $files[(string)($row['document_file_id'] ?? '')] ?? null;
            $row['original_name'] = $f !== null ? (string)$f['original_name'] : null;
            $row['mime_type'] = $f !== null ? (string)$f['mime_type'] : null;
        }
        unset($row);
        abrin_json(['kyc_status' => (string)$u['kyc_status'], 'submissions' => $subs]);
    }

    if ($method === 'POST' && $path === '/kyc') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $fn = trim((string)($_POST['first_name'] ?? ''));
        $ln = trim((string)($_POST['last_name'] ?? ''));
        $mob = abrin_normalize_iran_mobile((string)($_POST['mobile'] ?? ''));
        $nc = abrin_only_digits((string)($_POST['national_code'] ?? ''));
        $bd = str_replace(['-', '.'], '/', trim(abrin_ascii_digits((string)($_POST['birth_date'] ?? ''))));
        $dt = ((string)($_POST['doc_type'] ?? '')) === 'shenasnameh' ? 'shenasnameh' : 'national_card';
        $dbRead = abrin_read();
        $strictNc = ((string)($dbRead['settings']['national_code_strict'] ?? '0')) === '1';

        if (abrin_str_len($fn) < 2 || abrin_str_len($ln) < 2) {
            abrin_fail('INVALID_NAME', 'نام و نام خانوادگی را کامل وارد کنید.', 400);
        }
        if (!abrin_valid_iran_mobile($mob)) {
            abrin_fail('INVALID_MOBILE', 'شماره موبایل معتبر وارد کنید (مثال: 09123456789).', 400);
        }
        if (!abrin_valid_iran_national_code($nc, $strictNc)) {
            abrin_fail('INVALID_NC', $strictNc ? 'کد ملی ۱۰ رقمی معتبر نیست (بررسی رقم کنترل فعال است).' : 'کد ملی باید دقیقاً ۱۰ رقم باشد.', 400);
        }
        if (!preg_match('/^\d{4}\/\d{1,2}\/\d{1,2}$/', $bd)) {
            abrin_fail('INVALID_BD', 'تاریخ تولد را به فرمت شمسی وارد کنید (مثال: 1375/06/15).', 400);
        }

        $fileRec = abrin_receive_upload('document', $uid, 'kyc');
        if ($fileRec === null) {
            abrin_fail('MISSING_DOC', 'تصویر کارت ملی یا شناسنامه را بارگذاری کنید.', 400);
        }
        try {
            abrin_tx(static function (array &$db) use ($uid, $fn, $ln, $mob, $nc, $bd, $dt, $fileRec, $now): void {
                $ui = abrin_index_by_id($db['users'], $uid);
                if ($ui < 0) {
                    abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
                }
                if ($db['users'][$ui]['kyc_status'] === 'approved') {
                    abrin_fail('ALREADY_APPROVED', 'احراز هویت شما قبلاً تأیید شده است.', 400);
                }
                if ($db['users'][$ui]['kyc_status'] === 'pending') {
                    abrin_fail('ALREADY_PENDING', 'درخواست احراز هویت شما در حال بررسی توسط مدیریت است.', 400);
                }
                $db['stored_files'][] = $fileRec;
                $db['kyc_submissions'][] = [
                    'id' => abrin_next_id($db, 'kyc_submissions'),
                    'user_id' => $uid,
                    'first_name' => $fn,
                    'last_name' => $ln,
                    'mobile' => $mob,
                    'national_code' => $nc,
                    'birth_date' => $bd,
                    'doc_type' => $dt,
                    'document_file_id' => $fileRec['id'],
                    'status' => 'pending',
                    'admin_note' => '',
                    'reviewed_by' => null,
                    'reviewed_at' => null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $db['users'][$ui]['kyc_status'] = 'pending';
                $db['users'][$ui]['updated_at'] = $now;
            });
        } catch (Throwable $e) {
            @unlink(ABRIN_UPLOADS . '/' . $fileRec['stored_name']);
            throw $e;
        }
        abrin_json(['ok' => true, 'kyc_status' => 'pending', 'message' => 'مدارک احراز هویت با موفقیت ارسال شد و در انتظار تأیید مدیریت است.'], 201);
    }

    if ($method === 'GET' && $path === '/wallet') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $db = abrin_read();
        $s = $db['settings'];
        $files = abrin_map_by_id($db['stored_files']);

        $deps = array_values(array_filter($db['wallet_deposits'], static fn(array $d): bool => (int)$d['user_id'] === $uid));
        usort($deps, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
        foreach ($deps as &$row) {
            $f = $files[(string)($row['receipt_file_id'] ?? '')] ?? null;
            $row['original_name'] = $f !== null ? (string)$f['original_name'] : null;
            $row['mime_type'] = $f !== null ? (string)$f['mime_type'] : null;
        }
        unset($row);

        $tx = array_values(array_filter($db['wallet_transactions'], static fn(array $t): bool => (int)$t['user_id'] === $uid));
        usort($tx, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));

        abrin_json([
            'balance' => (int)$u['wallet_balance'],
            'payment' => [
                'card_number' => (string)($s['card_number'] ?? ''),
                'card_holder' => (string)($s['card_holder'] ?? ''),
                'card_bank' => (string)($s['card_bank'] ?? ''),
                'card_sheba' => (string)($s['card_sheba'] ?? ''),
                'min_deposit' => (int)($s['min_deposit'] ?? 200000),
                'max_deposit' => (int)($s['max_deposit'] ?? 200000000),
                'instructions' => (string)($s['payment_instructions'] ?? ''),
            ],
            'deposits' => $deps,
            'transactions' => array_slice($tx, 0, 100),
        ]);
    }

    if ($method === 'POST' && $path === '/wallet/deposits') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $amt = (int)abrin_only_digits((string)($_POST['amount_toman'] ?? '0'));
        $trk = substr(trim(abrin_ascii_digits((string)($_POST['tracking_code'] ?? ''))), 0, 60);

        $sCheck = abrin_read()['settings'];
        $min = (int)($sCheck['min_deposit'] ?? 200000);
        $max = (int)($sCheck['max_deposit'] ?? 200000000);
        if ($amt < $min || $amt > $max) {
            abrin_fail('INVALID_AMOUNT', "مبلغ باید بین {$min} تا {$max} تومان باشد.", 400);
        }
        $fileRec = abrin_receive_upload('receipt', $uid, 'receipt');
        if ($fileRec === null) {
            abrin_fail('MISSING_RECEIPT', 'تصویر رسید پرداخت الزامی است.', 400);
        }
        try {
            $deposit = abrin_tx(static function (array &$db) use ($uid, $amt, $trk, $fileRec, $now): array {
                $db['stored_files'][] = $fileRec;
                $row = [
                    'id' => abrin_next_id($db, 'wallet_deposits'),
                    'user_id' => $uid,
                    'amount_toman' => $amt,
                    'card_number_snapshot' => (string)($db['settings']['card_number'] ?? ''),
                    'tracking_code' => $trk,
                    'receipt_file_id' => $fileRec['id'],
                    'paid_at' => $now,
                    'status' => 'pending',
                    'admin_note' => '',
                    'reviewed_by' => null,
                    'reviewed_at' => null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $db['wallet_deposits'][] = $row;
                return $row;
            });
        } catch (Throwable $e) {
            @unlink(ABRIN_UPLOADS . '/' . $fileRec['stored_name']);
            throw $e;
        }
        abrin_json(['deposit' => $deposit, 'message' => 'رسید پرداخت شما با موفقیت ثبت شد و پس از تأیید مدیریت، کیف پولتان شارژ می‌شود.'], 201);
    }

    if ($method === 'GET' && $path === '/orders') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $db = abrin_read();
        $orders = array_values(array_filter($db['vps_orders'], static fn(array $o): bool => (int)$o['user_id'] === $uid));
        usort($orders, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
        abrin_json(['orders' => $orders]);
    }

    if ($method === 'POST' && $path === '/coupons/validate') {
        $u = abrin_require_user();
        $b = abrin_body();
        $code = strtoupper(trim((string)($b['code'] ?? '')));
        $subtotal = max(0, (int)($b['subtotal_toman'] ?? 0));
        if ($code === '') {
            abrin_fail('INVALID_COUPON', 'کد تخفیف را وارد کنید.', 400);
        }
        $db = abrin_read();
        $found = null;
        foreach ($db['coupons'] as $c) {
            if (strtoupper((string)$c['code']) === $code) {
                $found = $c;
                break;
            }
        }
        if ($found === null || empty($found['is_active'])) {
            abrin_fail('INVALID_COUPON', 'کد تخفیف نامعتبر یا غیرفعال است.', 404);
        }
        if (!empty($found['expires_at']) && strcmp((string)$found['expires_at'], $now) < 0) {
            abrin_fail('COUPON_EXPIRED', 'مهلت استفاده از این کد تخفیف به پایان رسیده است.', 400);
        }
        if ((int)($found['max_uses'] ?? 0) > 0 && (int)($found['used_count'] ?? 0) >= (int)$found['max_uses']) {
            abrin_fail('COUPON_EXHAUSTED', 'ظرفیت استفاده از این کد تخفیف تکمیل شده است.', 400);
        }
        if ((int)($found['min_order_toman'] ?? 0) > 0 && $subtotal < (int)$found['min_order_toman']) {
            abrin_fail('MIN_ORDER', 'حداقل مبلغ سفارش برای این کد ' . number_format((int)$found['min_order_toman']) . ' تومان است.', 400);
        }
        $discAmt = (string)$found['type'] === 'fixed'
            ? min($subtotal, (int)$found['value'])
            : (int)round($subtotal * min(100, (int)$found['value']) / 100);
        if ((int)($found['max_discount_toman'] ?? 0) > 0) {
            $discAmt = min($discAmt, (int)$found['max_discount_toman']);
        }
        abrin_json([
            'coupon' => ['code' => $found['code'], 'type' => $found['type'], 'value' => (int)$found['value']],
            'discount_toman' => $discAmt,
            'final_toman' => max(0, $subtotal - $discAmt),
        ]);
    }

    if ($method === 'GET' && $path === '/notifications') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $db = abrin_read();
        $rows = [];
        foreach ($db['notifications'] as $n) {
            if ($n['user_id'] !== null && (int)$n['user_id'] !== $uid) {
                continue;
            }
            $readBy = is_array($n['read_by'] ?? null) ? array_map('intval', $n['read_by']) : [];
            $rows[] = [
                'id' => (int)$n['id'],
                'title' => (string)$n['title'],
                'body' => (string)$n['body'],
                'level' => (string)($n['level'] ?? 'info'),
                'is_read' => in_array($uid, $readBy, true),
                'created_at' => (string)$n['created_at'],
            ];
        }
        usort($rows, static fn(array $a, array $b): int => (int)$b['id'] <=> (int)$a['id']);
        abrin_json(['notifications' => array_slice($rows, 0, 40)]);
    }

    if ($method === 'POST' && preg_match('#^/notifications/(\d+)/read$#', $path, $m)) {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $nid = (int)$m[1];
        abrin_tx(static function (array &$db) use ($uid, $nid): void {
            $ni = abrin_index_by_id($db['notifications'], $nid);
            if ($ni >= 0) {
                $rb = is_array($db['notifications'][$ni]['read_by'] ?? null) ? array_map('intval', $db['notifications'][$ni]['read_by']) : [];
                if (!in_array($uid, $rb, true)) {
                    $rb[] = $uid;
                    $db['notifications'][$ni]['read_by'] = $rb;
                }
            }
        });
        abrin_json(['ok' => true]);
    }

    if ($method === 'POST' && $path === '/orders') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $b = abrin_body();
        $planId = (int)($b['plan_id'] ?? 0);
        $osId = (int)($b['os_id'] ?? 0);
        $rawMonths = (int)($b['billing_months'] ?? 1);
        $months = in_array($rawMonths, [1, 3, 6, 12], true) ? $rawMonths : 1;
        $hostClean = substr((string)preg_replace('/[^a-zA-Z0-9.\-]/', '', (string)($b['hostname'] ?? '')), 0, 120);
        $host = $hostClean !== '' ? $hostClean : 'vps.unlimited313.site';
        $couponCode = strtoupper(trim((string)($b['coupon_code'] ?? '')));

        $res = abrin_tx(static function (array &$db) use ($uid, $planId, $osId, $months, $host, $couponCode, $now): array {
            $ui = abrin_index_by_id($db['users'], $uid);
            $kycRequired = ((string)($db['settings']['kyc_required_for_purchase'] ?? '1')) !== '0';
            if ($ui < 0 || ($kycRequired && $db['users'][$ui]['kyc_status'] !== 'approved')) {
                abrin_fail('KYC_REQUIRED', 'تا زمانی که احراز هویت شما تأیید نشود، امکان خرید VPS وجود ندارد.', 403);
            }
            $pi = abrin_index_by_id($db['vps_plans'], $planId);
            if ($pi < 0 || empty($db['vps_plans'][$pi]['is_active'])) {
                abrin_fail('PLAN_NOT_FOUND', 'پلن یافت نشد.', 404);
            }
            $plan = $db['vps_plans'][$pi];

            $oi = abrin_index_by_id($db['os_images'], $osId);
            if ($oi < 0 || empty($db['os_images'][$oi]['is_active'])) {
                abrin_fail('OS_NOT_FOUND', 'سیستم‌عامل معتبر نیست.', 404);
            }
            $osImg = $db['os_images'][$oi];

            if ($osImg['family'] === 'windows' && empty($plan['windows_supported'])) {
                abrin_fail('WIN_UNSUPPORTED', 'این پلن فقط لینوکس دارد.', 400);
            }
            if ((int)$plan['ram_mb'] < (int)$osImg['min_ram_mb']) {
                abrin_fail('LOW_RAM', 'رم این پلن برای سیستم‌عامل انتخابی کافی نیست.', 400);
            }

            $s = $db['settings'];
            $disc = 0;
            if ($months === 3) {
                $disc = (int)($s['discount_3m'] ?? 0);
            } elseif ($months === 6) {
                $disc = (int)($s['discount_6m'] ?? 0);
            } elseif ($months === 12) {
                $disc = (int)($s['discount_12m'] ?? 0);
            }
            $monthly = (int)$plan['price_toman'] + ($osImg['family'] === 'windows' ? (int)($plan['windows_extra_toman'] ?? 0) : 0);
            $total = (int)round($monthly * $months * (100 - $disc) / 100);
            $couponDisc = 0;
            $appliedCoupon = '';
            if ($couponCode !== '') {
                $ci = -1;
                foreach ($db['coupons'] as $idxC => $c) {
                    if (strtoupper((string)$c['code']) === $couponCode) {
                        $ci = (int)$idxC;
                        break;
                    }
                }
                if ($ci < 0 || empty($db['coupons'][$ci]['is_active'])) {
                    abrin_fail('INVALID_COUPON', 'کد تخفیف نامعتبر یا غیرفعال است.', 400);
                }
                $cp = $db['coupons'][$ci];
                if (!empty($cp['expires_at']) && strcmp((string)$cp['expires_at'], $now) < 0) {
                    abrin_fail('COUPON_EXPIRED', 'کد تخفیف منقضی شده است.', 400);
                }
                if ((int)($cp['max_uses'] ?? 0) > 0 && (int)($cp['used_count'] ?? 0) >= (int)$cp['max_uses']) {
                    abrin_fail('COUPON_EXHAUSTED', 'ظرفیت کد تخفیف تکمیل شده است.', 400);
                }
                if ((int)($cp['min_order_toman'] ?? 0) > 0 && $total < (int)$cp['min_order_toman']) {
                    abrin_fail('MIN_ORDER', 'مبلغ سفارش به حداقل مجاز کد تخفیف نرسیده است.', 400);
                }
                $couponDisc = (string)$cp['type'] === 'fixed'
                    ? min($total, (int)$cp['value'])
                    : (int)round($total * min(100, (int)$cp['value']) / 100);
                if ((int)($cp['max_discount_toman'] ?? 0) > 0) {
                    $couponDisc = min($couponDisc, (int)$cp['max_discount_toman']);
                }
                $total = max(0, $total - $couponDisc);
                $db['coupons'][$ci]['used_count'] = (int)($cp['used_count'] ?? 0) + 1;
                $appliedCoupon = (string)$cp['code'];
            }
            $bal = (int)$db['users'][$ui]['wallet_balance'];
            if ($bal < $total) {
                abrin_fail('INSUFFICIENT_BALANCE', 'موجودی کیف پول کافی نیست.', 402, ['required' => $total, 'balance' => $bal]);
            }

            $newBal = $bal - $total;
            $db['users'][$ui]['wallet_balance'] = $newBal;
            $db['users'][$ui]['updated_at'] = $now;

            $code = abrin_code('ABR');
            $order = [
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
                'hostname' => $host,
                'amount_toman' => $total,
                'coupon_code' => $appliedCoupon,
                'discount_toman' => $couponDisc,
                'status' => 'pending',
                'ip_address' => '',
                'ipv6_address' => '',
                'username' => '',
                'server_password' => '',
                'console_url' => '',
                'admin_notes' => '',
                'expires_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $db['vps_orders'][] = $order;
            $db['wallet_transactions'][] = [
                'id' => abrin_next_id($db, 'wallet_transactions'),
                'user_id' => $uid,
                'type' => 'purchase',
                'amount_toman' => -$total,
                'balance_after' => $newBal,
                'reference_type' => 'order',
                'reference_id' => $code,
                'description' => "خرید {$plan['name']} ({$osImg['name']}) — {$months} ماهه",
                'created_at' => $now,
            ];
            return ['order' => $order, 'balance' => $newBal];
        });
        abrin_json(['order' => $res['order'], 'balance' => $res['balance'], 'message' => 'سفارش VPS شما با موفقیت ثبت شد! سرور در صف راه‌اندازی است.'], 201);
    }

    // --- TICKETS (USER) ---
    if ($method === 'GET' && $path === '/tickets') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $db = abrin_read();
        $tickets = array_values(array_filter($db['tickets'], static fn(array $t): bool => (int)$t['user_id'] === $uid));
        usort($tickets, static fn(array $a, array $b): int => strcmp((string)$b['updated_at'], (string)$a['updated_at']));
        abrin_json(['tickets' => $tickets]);
    }

    if ($method === 'POST' && $path === '/tickets') {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $subj = trim((string)($_POST['subject'] ?? ''));
        $rawDept = (string)($_POST['department'] ?? 'support');
        $dept = in_array($rawDept, ['support', 'sales', 'billing', 'kyc'], true) ? $rawDept : 'support';
        $rawPrio = (string)($_POST['priority'] ?? 'normal');
        $prio = in_array($rawPrio, ['low', 'normal', 'high'], true) ? $rawPrio : 'normal';
        $body = trim((string)($_POST['body'] ?? ''));
        if (abrin_str_len($subj) < 3) {
            abrin_fail('INVALID_SUBJECT', 'موضوع تیکت الزامی است.', 400);
        }
        if (abrin_str_len($body) < 3) {
            abrin_fail('INVALID_BODY', 'متن پیام تیکت را بنویسید.', 400);
        }
        $fileRec = abrin_receive_upload('attachment', $uid, 'ticket');
        $senderName = (string)(($u['display_name'] ?? '') !== '' ? $u['display_name'] : $u['email']);
        try {
            $ticket = abrin_tx(static function (array &$db) use ($uid, $subj, $dept, $prio, $body, $senderName, $fileRec, $now): array {
                if ($fileRec !== null) {
                    $db['stored_files'][] = $fileRec;
                }
                $tid = abrin_next_id($db, 'tickets');
                $t = [
                    'id' => $tid,
                    'ticket_code' => abrin_code('TKT'),
                    'user_id' => $uid,
                    'subject' => $subj,
                    'department' => $dept,
                    'priority' => $prio,
                    'status' => 'open',
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $db['tickets'][] = $t;
                $db['ticket_messages'][] = [
                    'id' => abrin_next_id($db, 'ticket_messages'),
                    'ticket_id' => $tid,
                    'sender_type' => 'user',
                    'sender_id' => $uid,
                    'sender_name' => $senderName,
                    'body' => $body,
                    'attachment_file_id' => $fileRec !== null ? $fileRec['id'] : null,
                    'created_at' => $now,
                ];
                return $t;
            });
        } catch (Throwable $e) {
            if ($fileRec !== null) {
                @unlink(ABRIN_UPLOADS . '/' . $fileRec['stored_name']);
            }
            throw $e;
        }
        abrin_json(['ticket' => $ticket], 201);
    }

    if ($method === 'GET' && preg_match('#^/tickets/(\d+)$#', $path, $m)) {
        $u = abrin_require_user();
        $tid = (int)$m[1];
        $db = abrin_read();
        $ti = abrin_index_by_id($db['tickets'], $tid);
        if ($ti < 0 || (int)$db['tickets'][$ti]['user_id'] !== (int)$u['id']) {
            abrin_fail('NOT_FOUND', 'تیکت یافت نشد.', 404);
        }
        $files = abrin_map_by_id($db['stored_files']);
        $msgs = array_values(array_filter($db['ticket_messages'], static fn(array $msg): bool => (int)$msg['ticket_id'] === $tid));
        usort($msgs, static fn(array $a, array $b): int => strcmp((string)$a['created_at'], (string)$b['created_at']));
        foreach ($msgs as &$msg) {
            $f = $files[(string)($msg['attachment_file_id'] ?? '')] ?? null;
            $msg['original_name'] = $f !== null ? (string)$f['original_name'] : null;
            $msg['mime_type'] = $f !== null ? (string)$f['mime_type'] : null;
        }
        unset($msg);
        abrin_json(['ticket' => $db['tickets'][$ti], 'messages' => $msgs]);
    }

    if ($method === 'POST' && preg_match('#^/tickets/(\d+)/messages$#', $path, $m)) {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $tid = (int)$m[1];
        $body = trim((string)($_POST['body'] ?? ''));
        if ($body === '') {
            $jsonBody = abrin_body();
            $body = trim((string)($jsonBody['body'] ?? ''));
        }
        if ($body === '') {
            abrin_fail('EMPTY', 'متن پاسخ را وارد کنید.', 400);
        }
        $fileRec = abrin_receive_upload('attachment', $uid, 'ticket');
        $senderName = (string)(($u['display_name'] ?? '') !== '' ? $u['display_name'] : $u['email']);
        try {
            abrin_tx(static function (array &$db) use ($uid, $tid, $body, $senderName, $fileRec, $now): void {
                $ti = abrin_index_by_id($db['tickets'], $tid);
                if ($ti < 0 || (int)$db['tickets'][$ti]['user_id'] !== $uid) {
                    abrin_fail('NOT_FOUND', 'تیکت یافت نشد.', 404);
                }
                if ($fileRec !== null) {
                    $db['stored_files'][] = $fileRec;
                }
                $db['ticket_messages'][] = [
                    'id' => abrin_next_id($db, 'ticket_messages'),
                    'ticket_id' => $tid,
                    'sender_type' => 'user',
                    'sender_id' => $uid,
                    'sender_name' => $senderName,
                    'body' => $body,
                    'attachment_file_id' => $fileRec !== null ? $fileRec['id'] : null,
                    'created_at' => $now,
                ];
                $db['tickets'][$ti]['status'] = 'customer_reply';
                $db['tickets'][$ti]['updated_at'] = $now;
            });
        } catch (Throwable $e) {
            if ($fileRec !== null) {
                @unlink(ABRIN_UPLOADS . '/' . $fileRec['stored_name']);
            }
            throw $e;
        }
        abrin_json(['ok' => true], 201);
    }

    if ($method === 'POST' && preg_match('#^/tickets/(\d+)/close$#', $path, $m)) {
        $u = abrin_require_user();
        $uid = (int)$u['id'];
        $tid = (int)$m[1];
        abrin_tx(static function (array &$db) use ($uid, $tid, $now): void {
            $ti = abrin_index_by_id($db['tickets'], $tid);
            if ($ti >= 0 && (int)$db['tickets'][$ti]['user_id'] === $uid) {
                $db['tickets'][$ti]['status'] = 'closed';
                $db['tickets'][$ti]['updated_at'] = $now;
            }
        });
        abrin_json(['ok' => true]);
    }

    // --- SECURE PRIVATE FILE SERVING ---
    if ($method === 'GET' && preg_match('#^/(admin/)?files/([a-zA-Z0-9\-]+)$#', $path, $m)) {
        $adminOnly = $m[1] === 'admin/';
        $db = abrin_read();
        $admin = abrin_find_admin_session($db);
        $user = $adminOnly ? null : abrin_find_user_session($db);
        if ($admin === null && $user === null) {
            http_response_code(401);
            exit;
        }
        $fi = abrin_index_by_id($db['stored_files'], $m[2]);
        if ($fi < 0) {
            http_response_code(404);
            exit;
        }
        $f = $db['stored_files'][$fi];
        if ($admin === null && (int)$f['owner_user_id'] !== (int)$user['id']) {
            http_response_code(403);
            exit;
        }
        $full = ABRIN_UPLOADS . '/' . basename((string)$f['stored_name']);
        if (!is_file($full)) {
            http_response_code(404);
            exit;
        }
        header('Content-Type: ' . (string)$f['mime_type']);
        header('X-Content-Type-Options: nosniff');
        header('Content-Disposition: inline; filename="' . rawurlencode((string)$f['original_name']) . '"');
        header('Cache-Control: private, max-age=300');
        readfile($full);
        exit;
    }

    // --- ADMIN AUTH & ONE-TIME FIRST SETUP ---
    if ($method === 'GET' && $path === '/admin/auth/me') {
        $db = abrin_read();
        $a = abrin_find_admin_session($db);
        abrin_json([
            'admin' => $a !== null ? abrin_sanitize_admin($a) : null,
            'csrfToken' => $a !== null ? (string)$a['csrf_token'] : null,
            'needsSetup' => count($db['admin_users']) === 0,
        ]);
    }

    if ($method === 'POST' && $path === '/admin/auth/setup') {
        $b = abrin_body();
        $un = trim((string)($b['username'] ?? 'admin'));
        $email = strtolower(trim((string)($b['email'] ?? '')));
        $pw = (string)($b['password'] ?? '');
        if (strlen($un) < 3) {
            abrin_fail('INVALID_USERNAME', 'نام کاربری مدیر حداقل باید ۳ کاراکتر باشد.', 400);
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            abrin_fail('INVALID_EMAIL', 'ایمیل مدیر معتبر نیست.', 400);
        }
        if (strlen($pw) < 8) {
            abrin_fail('WEAK_PASSWORD', 'رمز عبور مدیر حداقل باید ۸ کاراکتر باشد.', 400);
        }
        $res = abrin_tx(static function (array &$db) use ($un, $email, $pw, $now): array {
            if (count($db['admin_users']) > 0) {
                abrin_fail('ALREADY_SETUP', 'حساب مدیر قبلاً ساخته شده است. لطفاً وارد شوید.', 403);
            }
            $aid = abrin_next_id($db, 'admin_users');
            $admin = [
                'id' => $aid,
                'username' => $un,
                'email' => $email,
                'full_name' => 'مدیر کل',
                'password_hash' => password_hash($pw, PASSWORD_DEFAULT),
                'role' => 'superadmin',
                'is_active' => 1,
                'last_login_at' => $now,
                'created_at' => $now,
            ];
            $db['admin_users'][] = $admin;
            $sess = abrin_create_admin_session_in($db, $aid, $now);
            abrin_audit_add($db, $admin, 'admin.setup', 'admin', (string)$aid, 'ایجاد اولین حساب مدیر کل');
            return ['admin' => $admin, 'sess' => $sess];
        });
        abrin_set_cookie('abrin_admin_sid', (string)$res['sess']['token'], 3 * 86400);
        abrin_json(['admin' => abrin_sanitize_admin($res['admin']), 'csrfToken' => (string)$res['sess']['csrf']], 201);
    }

    if ($method === 'POST' && $path === '/admin/auth/login') {
        $b = abrin_body();
        $un = trim((string)($b['username'] ?? ''));
        $pw = (string)($b['password'] ?? '');
        $unLower = strtolower($un);
        $res = abrin_tx(static function (array &$db) use ($un, $unLower, $pw, $now): array {
            $idx = -1;
            foreach ($db['admin_users'] as $i => $a) {
                if (!empty($a['is_active']) && ((string)$a['username'] === $un || strtolower((string)$a['email']) === $unLower)) {
                    $idx = (int)$i;
                    break;
                }
            }
            if ($idx < 0 || !password_verify($pw, (string)$db['admin_users'][$idx]['password_hash'])) {
                abrin_fail('INVALID', 'نام کاربری یا رمز عبور مدیر اشتباه است.', 401);
            }
            $sess = abrin_create_admin_session_in($db, (int)$db['admin_users'][$idx]['id'], $now);
            abrin_audit_add($db, $db['admin_users'][$idx], 'admin.login', 'admin', (string)$db['admin_users'][$idx]['id'], 'ورود به پنل مدیریت');
            return ['admin' => $db['admin_users'][$idx], 'sess' => $sess];
        });
        abrin_set_cookie('abrin_admin_sid', (string)$res['sess']['token'], 3 * 86400);
        abrin_json(['admin' => abrin_sanitize_admin($res['admin']), 'csrfToken' => (string)$res['sess']['csrf']]);
    }

    if ($method === 'POST' && $path === '/admin/auth/logout') {
        $token = (string)($_COOKIE['abrin_admin_sid'] ?? '');
        if ($token !== '') {
            $hash = hash('sha256', $token);
            abrin_tx(static function (array &$db) use ($hash): void {
                $db['admin_sessions'] = array_values(array_filter(
                    $db['admin_sessions'],
                    static fn(array $s): bool => (string)($s['token_hash'] ?? '') !== $hash
                ));
            });
        }
        abrin_set_cookie('abrin_admin_sid', '', -1);
        abrin_json(['ok' => true]);
    }

    // --- ADMIN PROTECTED ---
    if (str_starts_with($path, '/admin/')) {
        $admin = abrin_require_admin();

        // Central RBAC permission gate for all admin route prefixes
        $permMap = [
            '/admin/deposits' => 'deposits',
            '/admin/kyc' => 'kyc',
            '/admin/orders' => 'orders',
            '/admin/plans' => 'plans',
            '/admin/os' => 'plans',
            '/admin/users' => 'users',
            '/admin/tickets' => 'tickets',
            '/admin/transactions' => 'transactions',
            '/admin/coupons' => 'coupons',
            '/admin/notifications' => 'notifications',
            '/admin/blog' => 'seo',
            '/admin/faqs' => 'seo',
            '/admin/admins' => 'admins',
            '/admin/audit-logs' => 'logs',
            '/admin/backup' => 'backup',
            '/admin/analytics' => 'visits',
            '/admin/settings' => 'settings',
            '/admin/system' => 'settings',
            '/admin/sessions' => 'settings',
        ];
        foreach ($permMap as $prefix => $perm) {
            if ($path === $prefix || str_starts_with($path, $prefix . '/')) {
                $perms = abrin_admin_permissions($admin);
                if ($prefix === '/admin/settings' && $method === 'GET' && in_array('seo', $perms, true)) {
                    break;
                }
                if (($prefix === '/admin/users' || $prefix === '/admin/plans') && $method === 'GET' && (in_array('orders', $perms, true) || in_array('notifications', $perms, true))) {
                    break;
                }
                if ($prefix === '/admin/backup' && $path === '/admin/backup/restore') {
                    abrin_require_perm($admin, 'backup');
                    break;
                }
                abrin_require_perm($admin, $perm);
                break;
            }
        }

        // Dispatch extended admin superpower routes
        require_once __DIR__ . '/../includes/admin-extra.php';
        abrin_handle_admin_extra($method, $path, $admin, $now);

        if ($method === 'POST' && $path === '/admin/auth/change-password') {
            $b = abrin_body();
            $cur = (string)($b['current_password'] ?? '');
            $nxt = (string)($b['new_password'] ?? '');
            if (strlen($nxt) < 8) {
                abrin_fail('WEAK', 'رمز جدید حداقل باید ۸ کاراکتر باشد.', 400);
            }
            abrin_tx(static function (array &$db) use ($admin, $cur, $nxt): void {
                $ai = abrin_index_by_id($db['admin_users'], (int)$admin['id']);
                if ($ai < 0 || !password_verify($cur, (string)$db['admin_users'][$ai]['password_hash'])) {
                    abrin_fail('WRONG', 'رمز فعلی اشتباه است.', 400);
                }
                $db['admin_users'][$ai]['password_hash'] = password_hash($nxt, PASSWORD_DEFAULT);
                abrin_audit_add($db, $admin, 'admin.password_change', 'admin', (string)$admin['id']);
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/analytics') {
            $db = abrin_read();
            $events = $db['visit_events'];
            usort($events, static fn(array $a, array $b): int => ((int)($b['id'] ?? 0)) <=> ((int)($a['id'] ?? 0)));

            $nowTs = time();
            $today = gmdate('Y-m-d');
            $yday = gmdate('Y-m-d', $nowTs - 86400);

            $viewsToday = 0; $viewsYday = 0; $views7 = 0; $views30 = 0;
            $uniqToday = []; $uniqYday = []; $uniqTotal = []; $online = [];
            $daily = [];
            for ($i = 13; $i >= 0; $i--) {
                $daily[gmdate('Y-m-d', $nowTs - $i * 86400)] = ['views' => 0, 'uniq' => []];
            }
            $sources = []; $referrers = []; $utmSources = []; $pages = [];
            $devices = []; $browsers = []; $oses = []; $languages = [];
            $dwellSum = 0; $dwellCount = 0;

            foreach ($events as $e) {
                $vh = (string)($e['visitor_hash'] ?? '');
                $day = substr((string)($e['created_at'] ?? ''), 0, 10);
                $ts = strtotime((string)($e['created_at'] ?? '')) ?: 0;
                if ($day === $today) { $viewsToday++; $uniqToday[$vh] = 1; }
                if ($day === $yday) { $viewsYday++; $uniqYday[$vh] = 1; }
                if ($ts >= $nowTs - 7 * 86400) { $views7++; }
                if ($ts >= $nowTs - 30 * 86400) { $views30++; }
                if ($ts >= $nowTs - 120) { $online[$vh] = 1; }
                if (isset($daily[$day])) { $daily[$day]['views']++; $daily[$day]['uniq'][$vh] = 1; }
                $uniqTotal[$vh] = 1;
                $bump = static function (array &$map, string $key): void {
                    if ($key === '') return;
                    $map[$key] = ($map[$key] ?? 0) + 1;
                };
                $bump($sources, (string)($e['source'] ?? ''));
                $bump($referrers, (string)($e['referrer'] ?? ''));
                $bump($utmSources, (string)($e['utm_source'] ?? ''));
                $bump($pages, (string)($e['path'] ?? '/'));
                $bump($devices, (string)($e['device'] ?? ''));
                $bump($browsers, (string)($e['browser'] ?? ''));
                $bump($oses, (string)($e['os'] ?? ''));
                $bump($languages, (string)($e['language'] ?? ''));
                $dw = (int)($e['dwell_ms'] ?? 0);
                if ($dw > 0) { $dwellSum += $dw; $dwellCount++; }
            }
            arsort($sources); arsort($referrers); arsort($utmSources); arsort($pages);
            arsort($devices); arsort($browsers); arsort($oses); arsort($languages);
            $mapOut = static function (array $map, int $limit): array {
                $out = [];
                foreach ($map as $k => $v) { $out[] = ['name' => $k, 'count' => $v]; if (count($out) >= $limit) break; }
                return $out;
            };
            $distinctDepositors = [];
            foreach ($db['wallet_deposits'] as $d) { $distinctDepositors[(string)$d['user_id']] = 1; }
            $buyers = [];
            foreach ($db['vps_orders'] as $o) { $buyers[(string)$o['user_id']] = 1; }

            $latest = [];
            foreach (array_slice($events, 0, 80) as $e) {
                $latest[] = [
                    'id' => (int)($e['id'] ?? 0),
                    'path' => (string)($e['path'] ?? ''),
                    'source' => (string)($e['source'] ?? ''),
                    'referrer' => (string)($e['referrer'] ?? ''),
                    'utm_campaign' => (string)($e['utm_campaign'] ?? ''),
                    'utm_source' => (string)($e['utm_source'] ?? ''),
                    'device' => (string)($e['device'] ?? ''),
                    'browser' => (string)($e['browser'] ?? ''),
                    'os' => (string)($e['os'] ?? ''),
                    'language' => (string)($e['language'] ?? ''),
                    'country' => (string)($e['country'] ?? ''),
                    'is_new_visitor' => !empty($e['is_new_visitor']),
                    'user_id' => $e['user_id'] ?? null,
                    'dwell_sec' => (int)round((int)($e['dwell_ms'] ?? 0) / 1000),
                    'created_at' => (string)($e['created_at'] ?? ''),
                ];
            }

            abrin_json([
                'summary' => [
                    'viewsToday' => $viewsToday,
                    'uniquesToday' => count($uniqToday),
                    'viewsYday' => $viewsYday,
                    'uniquesYday' => count($uniqYday),
                    'onlineNow' => count($online),
                    'views7' => $views7,
                    'views30' => $views30,
                    'totalViews' => count($events),
                    'totalUniques' => count($uniqTotal),
                    'avgDwellSec' => $dwellCount > 0 ? (int)round($dwellSum / $dwellCount / 1000) : 0,
                ],
                'daily' => array_values(array_map(static fn(string $d, array $row): array => [
                    'date' => substr($d, 5),
                    'views' => $row['views'],
                    'uniques' => count($row['uniq']),
                ], array_keys($daily), array_values($daily))),
                'sources' => $mapOut($sources, 12),
                'referrers' => $mapOut($referrers, 12),
                'utm' => $mapOut($utmSources, 10),
                'pages' => $mapOut($pages, 14),
                'devices' => $mapOut($devices, 6),
                'browsers' => $mapOut($browsers, 8),
                'oses' => $mapOut($oses, 8),
                'languages' => $mapOut($languages, 8),
                'funnel' => [
                    'visitors' => count($uniqTotal),
                    'registered' => count($db['users']),
                    'deposited' => count($distinctDepositors),
                    'purchased' => count($buyers),
                ],
                'latest' => $latest,
            ]);
        }

        if ($method === 'GET' && $path === '/admin/overview') {
            $db = abrin_read();
            $users = abrin_map_by_id($db['users']);

            $approvedKyc = 0;
            $walletFloat = 0;
            foreach ($db['users'] as $u) {
                if (($u['kyc_status'] ?? '') === 'approved') {
                    $approvedKyc++;
                }
                $walletFloat += (int)($u['wallet_balance'] ?? 0);
            }
            $pendingKyc = count(array_filter($db['kyc_submissions'], static fn(array $k): bool => $k['status'] === 'pending'));
            $pendingDeposits = 0;
            $pendingDepositsSum = 0;
            $approvedDepositsSum = 0;
            foreach ($db['wallet_deposits'] as $d) {
                if ($d['status'] === 'pending') {
                    $pendingDeposits++;
                    $pendingDepositsSum += (int)$d['amount_toman'];
                } elseif ($d['status'] === 'approved') {
                    $approvedDepositsSum += (int)$d['amount_toman'];
                }
            }
            $totalRevenue = 0;
            $pendingOrders = 0;
            $activeOrders = 0;
            foreach ($db['vps_orders'] as $o) {
                if (in_array($o['status'], ['pending', 'active', 'suspended'], true)) {
                    $totalRevenue += (int)$o['amount_toman'];
                }
                if ($o['status'] === 'pending') {
                    $pendingOrders++;
                } elseif ($o['status'] === 'active') {
                    $activeOrders++;
                }
            }
            $openTickets = count(array_filter($db['tickets'], static fn(array $t): bool => in_array($t['status'], ['open', 'customer_reply'], true)));

            // Visitor analytics mini-KPIs (today views + live visitors)
            $visitToday = 0;
            $visitOnline = [];
            $visitTodayKey = gmdate('Y-m-d');
            foreach ($db['visit_events'] as $ve) {
                $veTs = strtotime((string)($ve['created_at'] ?? '')) ?: 0;
                if (substr((string)($ve['created_at'] ?? ''), 0, 10) === $visitTodayKey) {
                    $visitToday++;
                }
                if ($veTs >= time() - 120) {
                    $visitOnline[(string)($ve['visitor_hash'] ?? '')] = 1;
                }
            }

            $chart = [];
            for ($i = 6; $i >= 0; $i--) {
                $day = gmdate('Y-m-d', time() - ($i * 86400));
                $dSum = 0;
                foreach ($db['wallet_deposits'] as $d) {
                    if ($d['status'] === 'approved' && substr((string)$d['created_at'], 0, 10) === $day) {
                        $dSum += (int)$d['amount_toman'];
                    }
                }
                $oSum = 0;
                foreach ($db['vps_orders'] as $o) {
                    if ($o['status'] !== 'cancelled' && substr((string)$o['created_at'], 0, 10) === $day) {
                        $oSum += (int)$o['amount_toman'];
                    }
                }
                $chart[] = [
                    'date' => substr($day, 5),
                    'deposits' => round($dSum / 1000000, 2),
                    'orders' => round($oSum / 1000000, 2),
                ];
            }

            $deps = $db['wallet_deposits'];
            usort($deps, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
            $recentDeposits = [];
            foreach (array_slice($deps, 0, 6) as $d) {
                $u = $users[(string)$d['user_id']] ?? [];
                $d['display_name'] = (string)($u['display_name'] ?? '');
                $d['email'] = (string)($u['email'] ?? '');
                $recentDeposits[] = $d;
            }

            $kycs = $db['kyc_submissions'];
            usort($kycs, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
            $recentKyc = [];
            foreach (array_slice($kycs, 0, 6) as $k) {
                $u = $users[(string)$k['user_id']] ?? [];
                $k['display_name'] = (string)($u['display_name'] ?? '');
                $k['email'] = (string)($u['email'] ?? '');
                $recentKyc[] = $k;
            }

            $logs = $db['audit_logs'];
            usort($logs, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));

            abrin_json([
                'kpis' => [
                    'totalUsers' => count($db['users']),
                    'approvedKyc' => $approvedKyc,
                    'pendingKyc' => $pendingKyc,
                    'pendingDeposits' => $pendingDeposits,
                    'pendingDepositsSum' => $pendingDepositsSum,
                    'approvedDepositsSum' => $approvedDepositsSum,
                    'totalRevenue' => $totalRevenue,
                    'pendingOrders' => $pendingOrders,
                    'activeOrders' => $activeOrders,
                    'openTickets' => $openTickets,
                    'totalWalletFloat' => $walletFloat,
                    'visitsToday' => $visitToday,
                    'onlineNow' => count($visitOnline),
                ],
                'chart' => $chart,
                'recentDeposits' => $recentDeposits,
                'recentKyc' => $recentKyc,
                'recentLogs' => array_slice($logs, 0, 10),
            ]);
        }

        if ($method === 'GET' && $path === '/admin/deposits') {
            $st = (string)($_GET['status'] ?? '');
            $db = abrin_read();
            $users = abrin_map_by_id($db['users']);
            $files = abrin_map_by_id($db['stored_files']);
            $rows = in_array($st, ['pending', 'approved', 'rejected'], true)
                ? array_values(array_filter($db['wallet_deposits'], static fn(array $d): bool => $d['status'] === $st))
                : $db['wallet_deposits'];
            usort($rows, static function (array $a, array $b) use ($st): int {
                if ($st === '') {
                    $pa = $a['status'] === 'pending' ? 0 : 1;
                    $pb = $b['status'] === 'pending' ? 0 : 1;
                    if ($pa !== $pb) {
                        return $pa <=> $pb;
                    }
                }
                return strcmp((string)$b['created_at'], (string)$a['created_at']);
            });
            foreach ($rows as &$r) {
                $u = $users[(string)$r['user_id']] ?? [];
                $f = $files[(string)($r['receipt_file_id'] ?? '')] ?? null;
                $r['display_name'] = (string)($u['display_name'] ?? '');
                $r['email'] = (string)($u['email'] ?? '');
                $r['original_name'] = $f !== null ? (string)$f['original_name'] : null;
                $r['mime_type'] = $f !== null ? (string)$f['mime_type'] : null;
            }
            unset($r);
            abrin_json(['deposits' => $rows]);
        }

        if ($method === 'POST' && preg_match('#^/admin/deposits/(\d+)/review$#', $path, $m)) {
            abrin_require_perm($admin, 'deposits');
            $id = (int)$m[1];
            $b = abrin_body();
            $dec = (string)($b['decision'] ?? '');
            $note = trim((string)($b['admin_note'] ?? ''));
            $overrideAmt = isset($b['amount_toman']) && $b['amount_toman'] !== '' ? (int)round((float)$b['amount_toman']) : null;
            if (!in_array($dec, ['approve', 'reject'], true)) {
                abrin_fail('INVALID', 'تصمیم نامعتبر است.', 400);
            }
            abrin_tx(static function (array &$db) use ($id, $dec, $note, $overrideAmt, $admin, $now): void {
                $di = abrin_index_by_id($db['wallet_deposits'], $id);
                if ($di < 0 || $db['wallet_deposits'][$di]['status'] !== 'pending') {
                    abrin_fail('INVALID', 'رسید قبلاً بررسی شده است.', 409);
                }
                $dep = $db['wallet_deposits'][$di];
                if ($dec === 'approve') {
                    $ui = abrin_index_by_id($db['users'], (int)$dep['user_id']);
                    if ($ui < 0) {
                        abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
                    }
                    $finalAmt = ($overrideAmt !== null && $overrideAmt >= 1000) ? $overrideAmt : (int)$dep['amount_toman'];
                    $db['wallet_deposits'][$di]['amount_toman'] = $finalAmt;
                    $nb = (int)$db['users'][$ui]['wallet_balance'] + $finalAmt;
                    $db['users'][$ui]['wallet_balance'] = $nb;
                    $db['users'][$ui]['updated_at'] = $now;
                    $db['wallet_deposits'][$di]['status'] = 'approved';
                    $db['wallet_deposits'][$di]['admin_note'] = $note;
                    $db['wallet_deposits'][$di]['reviewed_by'] = (int)$admin['id'];
                    $db['wallet_deposits'][$di]['reviewed_at'] = $now;
                    $db['wallet_deposits'][$di]['updated_at'] = $now;
                    $db['wallet_transactions'][] = [
                        'id' => abrin_next_id($db, 'wallet_transactions'),
                        'user_id' => (int)$dep['user_id'],
                        'type' => 'deposit',
                        'amount_toman' => $finalAmt,
                        'balance_after' => $nb,
                        'reference_type' => 'deposit',
                        'reference_id' => (string)$id,
                        'description' => 'تأیید شارژ کیف پول کارت‌به‌کارت',
                        'created_at' => $now,
                    ];
                    abrin_audit_add($db, $admin, 'deposit.approve', 'deposit', (string)$id, (string)$finalAmt . ' تومان');
                } else {
                    $db['wallet_deposits'][$di]['status'] = 'rejected';
                    $db['wallet_deposits'][$di]['admin_note'] = $note !== '' ? $note : 'رسید رد شد.';
                    $db['wallet_deposits'][$di]['reviewed_by'] = (int)$admin['id'];
                    $db['wallet_deposits'][$di]['reviewed_at'] = $now;
                    $db['wallet_deposits'][$di]['updated_at'] = $now;
                    abrin_audit_add($db, $admin, 'deposit.reject', 'deposit', (string)$id, $note);
                }
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/kyc') {
            $st = (string)($_GET['status'] ?? '');
            $db = abrin_read();
            $users = abrin_map_by_id($db['users']);
            $files = abrin_map_by_id($db['stored_files']);
            $rows = in_array($st, ['pending', 'approved', 'rejected'], true)
                ? array_values(array_filter($db['kyc_submissions'], static fn(array $k): bool => $k['status'] === $st))
                : $db['kyc_submissions'];
            usort($rows, static function (array $a, array $b) use ($st): int {
                if ($st === '') {
                    $pa = $a['status'] === 'pending' ? 0 : 1;
                    $pb = $b['status'] === 'pending' ? 0 : 1;
                    if ($pa !== $pb) {
                        return $pa <=> $pb;
                    }
                }
                return strcmp((string)$b['created_at'], (string)$a['created_at']);
            });
            foreach ($rows as &$r) {
                $u = $users[(string)$r['user_id']] ?? [];
                $f = $files[(string)($r['document_file_id'] ?? '')] ?? null;
                $r['display_name'] = (string)($u['display_name'] ?? '');
                $r['email'] = (string)($u['email'] ?? '');
                $r['original_name'] = $f !== null ? (string)$f['original_name'] : null;
                $r['mime_type'] = $f !== null ? (string)$f['mime_type'] : null;
            }
            unset($r);
            abrin_json(['submissions' => $rows]);
        }

        if ($method === 'POST' && preg_match('#^/admin/kyc/(\d+)/review$#', $path, $m)) {
            $id = (int)$m[1];
            $b = abrin_body();
            $dec = (string)($b['decision'] ?? '');
            $note = trim((string)($b['admin_note'] ?? ''));
            if (!in_array($dec, ['approve', 'reject'], true)) {
                abrin_fail('INVALID', 'تصمیم نامعتبر است.', 400);
            }
            $next = $dec === 'approve' ? 'approved' : 'rejected';
            abrin_tx(static function (array &$db) use ($id, $dec, $next, $note, $admin, $now): void {
                $ki = abrin_index_by_id($db['kyc_submissions'], $id);
                if ($ki < 0) {
                    abrin_fail('NOT_FOUND', 'درخواست یافت نشد.', 404);
                }
                $db['kyc_submissions'][$ki]['status'] = $next;
                $db['kyc_submissions'][$ki]['admin_note'] = $note;
                $db['kyc_submissions'][$ki]['reviewed_by'] = (int)$admin['id'];
                $db['kyc_submissions'][$ki]['reviewed_at'] = $now;
                $db['kyc_submissions'][$ki]['updated_at'] = $now;
                $ui = abrin_index_by_id($db['users'], (int)$db['kyc_submissions'][$ki]['user_id']);
                if ($ui >= 0) {
                    $db['users'][$ui]['kyc_status'] = $next;
                    $db['users'][$ui]['updated_at'] = $now;
                }
                abrin_audit_add($db, $admin, 'kyc.' . $dec, 'kyc', (string)$id, (string)$db['kyc_submissions'][$ki]['first_name'] . ' ' . (string)$db['kyc_submissions'][$ki]['last_name']);
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/plans') {
            $db = abrin_read();
            $plans = $db['vps_plans'];
            usort($plans, static fn(array $a, array $b): int => (((int)($a['sort_order'] ?? 0)) <=> ((int)($b['sort_order'] ?? 0))) ?: (((int)$a['id']) <=> ((int)$b['id'])));
            $osList = $db['os_images'];
            usort($osList, static fn(array $a, array $b): int => (((int)($a['sort_order'] ?? 0)) <=> ((int)($b['sort_order'] ?? 0))) ?: (((int)$a['id']) <=> ((int)$b['id'])));
            abrin_json(['plans' => $plans, 'os_images' => $osList]);
        }

        if ($method === 'POST' && $path === '/admin/plans') {
            $b = abrin_body();
            $plan = abrin_tx(static function (array &$db) use ($b, $admin, $now): array {
                $slug = abrin_slug((string)($b['slug'] ?? ''), 'plan-' . (string)time());
                $row = [
                    'id' => abrin_next_id($db, 'vps_plans'),
                    'slug' => $slug,
                    'name' => (string)($b['name'] ?? ''),
                    'badge' => (string)($b['badge'] ?? ''),
                    'description' => (string)($b['description'] ?? ''),
                    'location' => (string)($b['location'] ?? 'آمریکا — اوهایو'),
                    'location_code' => 'US',
                    'network_stack' => 'Dual-stack IPv4 + IPv6',
                    'ram_mb' => (int)($b['ram_mb'] ?? 1024),
                    'vcpu' => (int)($b['vcpu'] ?? 2),
                    'ssd_gb' => (int)($b['ssd_gb'] ?? 40),
                    'transfer_tb' => (int)($b['transfer_tb'] ?? 2),
                    'price_toman' => (int)($b['price_toman'] ?? 0),
                    'competitor_price_toman' => (int)($b['competitor_price_toman'] ?? 0),
                    'competitor_note' => (string)($b['competitor_note'] ?? ''),
                    'windows_supported' => !empty($b['windows_supported']) ? 1 : 0,
                    'windows_extra_toman' => (int)($b['windows_extra_toman'] ?? 0),
                    'is_popular' => !empty($b['is_popular']) ? 1 : 0,
                    'is_active' => array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : 1,
                    'sort_order' => (int)($b['sort_order'] ?? 10),
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                $db['vps_plans'][] = $row;
                abrin_audit_add($db, $admin, 'plan.create', 'plan', $slug);
                return $row;
            });
            abrin_json(['plan' => $plan], 201);
        }

        if ($method === 'POST' && $path === '/admin/plans/bulk-adjust') {
            $pct = (float)(abrin_body()['percent'] ?? 0);
            if ($pct < -80 || $pct > 300) {
                abrin_fail('INVALID', 'درصد نامعتبر است.', 400);
            }
            $factor = 1 + ($pct / 100);
            abrin_tx(static function (array &$db) use ($factor, $pct, $admin, $now): void {
                foreach ($db['vps_plans'] as &$p) {
                    $p['price_toman'] = max(100000, (int)(round((((int)$p['price_toman']) * $factor) / 10000) * 10000));
                    $p['updated_at'] = $now;
                }
                unset($p);
                abrin_audit_add($db, $admin, 'plan.bulk_adjust', 'plan', 'all', (string)$pct . '%');
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'PUT' && preg_match('#^/admin/plans/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            $b = abrin_body();
            abrin_tx(static function (array &$db) use ($id, $b, $admin, $now): void {
                $i = abrin_index_by_id($db['vps_plans'], $id);
                if ($i < 0) {
                    abrin_fail('NOT_FOUND', 'پلن یافت نشد.', 404);
                }
                $db['vps_plans'][$i]['name'] = (string)($b['name'] ?? '');
                $db['vps_plans'][$i]['badge'] = (string)($b['badge'] ?? '');
                $db['vps_plans'][$i]['description'] = (string)($b['description'] ?? '');
                $db['vps_plans'][$i]['location'] = (string)($b['location'] ?? '');
                $db['vps_plans'][$i]['ram_mb'] = (int)($b['ram_mb'] ?? 0);
                $db['vps_plans'][$i]['vcpu'] = (int)($b['vcpu'] ?? 0);
                $db['vps_plans'][$i]['ssd_gb'] = (int)($b['ssd_gb'] ?? 0);
                $db['vps_plans'][$i]['transfer_tb'] = (int)($b['transfer_tb'] ?? 0);
                $db['vps_plans'][$i]['price_toman'] = (int)($b['price_toman'] ?? 0);
                $db['vps_plans'][$i]['competitor_price_toman'] = (int)($b['competitor_price_toman'] ?? 0);
                $db['vps_plans'][$i]['competitor_note'] = (string)($b['competitor_note'] ?? '');
                $db['vps_plans'][$i]['windows_supported'] = !empty($b['windows_supported']) ? 1 : 0;
                $db['vps_plans'][$i]['windows_extra_toman'] = (int)($b['windows_extra_toman'] ?? 0);
                $db['vps_plans'][$i]['is_popular'] = !empty($b['is_popular']) ? 1 : 0;
                $db['vps_plans'][$i]['is_active'] = !empty($b['is_active']) ? 1 : 0;
                $db['vps_plans'][$i]['sort_order'] = (int)($b['sort_order'] ?? 0);
                $db['vps_plans'][$i]['updated_at'] = $now;
                abrin_audit_add($db, $admin, 'plan.update', 'plan', (string)$id);
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'DELETE' && preg_match('#^/admin/plans/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            abrin_tx(static function (array &$db) use ($id, $admin): void {
                $db['vps_plans'] = array_values(array_filter($db['vps_plans'], static fn(array $p): bool => (int)$p['id'] !== $id));
                abrin_audit_add($db, $admin, 'plan.delete', 'plan', (string)$id);
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'POST' && $path === '/admin/os') {
            $b = abrin_body();
            $osRow = abrin_tx(static function (array &$db) use ($b): array {
                $row = [
                    'id' => abrin_next_id($db, 'os_images'),
                    'slug' => abrin_slug((string)($b['name'] ?? ''), 'os-' . (string)time()),
                    'name' => (string)($b['name'] ?? ''),
                    'family' => ((string)($b['family'] ?? '')) === 'windows' ? 'windows' : 'linux',
                    'version' => (string)($b['version'] ?? ''),
                    'min_ram_mb' => (int)($b['min_ram_mb'] ?? 512),
                    'is_active' => 1,
                    'sort_order' => (int)($b['sort_order'] ?? 20),
                ];
                $db['os_images'][] = $row;
                return $row;
            });
            abrin_json(['os' => $osRow], 201);
        }

        if ($method === 'PUT' && preg_match('#^/admin/os/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            $b = abrin_body();
            abrin_tx(static function (array &$db) use ($id, $b): void {
                $i = abrin_index_by_id($db['os_images'], $id);
                if ($i < 0) {
                    abrin_fail('NOT_FOUND', 'سیستم‌عامل یافت نشد.', 404);
                }
                $db['os_images'][$i]['name'] = (string)($b['name'] ?? '');
                $db['os_images'][$i]['family'] = ((string)($b['family'] ?? '')) === 'windows' ? 'windows' : 'linux';
                $db['os_images'][$i]['version'] = (string)($b['version'] ?? '');
                $db['os_images'][$i]['min_ram_mb'] = (int)($b['min_ram_mb'] ?? 512);
                $db['os_images'][$i]['is_active'] = !empty($b['is_active']) ? 1 : 0;
                $db['os_images'][$i]['sort_order'] = (int)($b['sort_order'] ?? 0);
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'DELETE' && preg_match('#^/admin/os/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            abrin_tx(static function (array &$db) use ($id): void {
                $db['os_images'] = array_values(array_filter($db['os_images'], static fn(array $o): bool => (int)$o['id'] !== $id));
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/orders') {
            $st = (string)($_GET['status'] ?? '');
            $db = abrin_read();
            $users = abrin_map_by_id($db['users']);
            $rows = in_array($st, ['pending', 'active', 'suspended', 'cancelled'], true)
                ? array_values(array_filter($db['vps_orders'], static fn(array $o): bool => $o['status'] === $st))
                : $db['vps_orders'];
            usort($rows, static function (array $a, array $b) use ($st): int {
                if ($st === '') {
                    $pa = $a['status'] === 'pending' ? 0 : 1;
                    $pb = $b['status'] === 'pending' ? 0 : 1;
                    if ($pa !== $pb) {
                        return $pa <=> $pb;
                    }
                }
                return strcmp((string)$b['created_at'], (string)$a['created_at']);
            });
            foreach ($rows as &$r) {
                $u = $users[(string)$r['user_id']] ?? [];
                $r['display_name'] = (string)($u['display_name'] ?? '');
                $r['email'] = (string)($u['email'] ?? '');
            }
            unset($r);
            abrin_json(['orders' => $rows]);
        }

        if ($method === 'PUT' && preg_match('#^/admin/orders/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            $b = abrin_body();
            abrin_tx(static function (array &$db) use ($id, $b, $admin, $now): void {
                $oi = abrin_index_by_id($db['vps_orders'], $id);
                if ($oi < 0) {
                    abrin_fail('NOT_FOUND', 'سفارش یافت نشد.', 404);
                }
                $ord = $db['vps_orders'][$oi];
                $rawNext = (string)($b['status'] ?? '');
                $next = in_array($rawNext, ['pending', 'active', 'suspended', 'cancelled'], true) ? $rawNext : (string)$ord['status'];
                $exp = !empty($b['expires_at'])
                    ? (string)$b['expires_at']
                    : (($next === 'active' && empty($ord['expires_at'])) ? abrin_add_days(((int)$ord['billing_months']) * 30) : ($ord['expires_at'] ?? null));

                $db['vps_orders'][$oi]['status'] = $next;
                $db['vps_orders'][$oi]['ip_address'] = trim((string)($b['ip_address'] ?? ''));
                $db['vps_orders'][$oi]['ipv6_address'] = trim((string)($b['ipv6_address'] ?? ''));
                $db['vps_orders'][$oi]['username'] = trim((string)($b['username'] ?? ''));
                $db['vps_orders'][$oi]['server_password'] = trim((string)($b['server_password'] ?? ''));
                $db['vps_orders'][$oi]['console_url'] = trim((string)($b['console_url'] ?? ''));
                if (isset($b['hostname'])) {
                    $db['vps_orders'][$oi]['hostname'] = trim((string)$b['hostname']);
                }
                $db['vps_orders'][$oi]['admin_notes'] = trim((string)($b['admin_notes'] ?? ''));
                $db['vps_orders'][$oi]['expires_at'] = $exp;
                $db['vps_orders'][$oi]['updated_at'] = $now;

                if (!empty($b['refund']) && $next === 'cancelled' && $ord['status'] !== 'cancelled') {
                    $ui = abrin_index_by_id($db['users'], (int)$ord['user_id']);
                    if ($ui >= 0) {
                        $nb = (int)$db['users'][$ui]['wallet_balance'] + (int)$ord['amount_toman'];
                        $db['users'][$ui]['wallet_balance'] = $nb;
                        $db['users'][$ui]['updated_at'] = $now;
                        $db['wallet_transactions'][] = [
                            'id' => abrin_next_id($db, 'wallet_transactions'),
                            'user_id' => (int)$ord['user_id'],
                            'type' => 'refund',
                            'amount_toman' => (int)$ord['amount_toman'],
                            'balance_after' => $nb,
                            'reference_type' => 'order',
                            'reference_id' => (string)$ord['order_code'],
                            'description' => 'بازگشت وجه لغو ' . (string)$ord['order_code'],
                            'created_at' => $now,
                        ];
                    }
                }
                abrin_audit_add($db, $admin, 'order.update', 'order', (string)$ord['order_code'], $next);
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/users') {
            $qStr = abrin_str_lower(trim((string)($_GET['q'] ?? '')));
            $db = abrin_read();
            $orderCounts = [];
            foreach ($db['vps_orders'] as $o) {
                $k = (string)$o['user_id'];
                $orderCounts[$k] = ($orderCounts[$k] ?? 0) + 1;
            }
            $rows = [];
            foreach ($db['users'] as $u) {
                if ($qStr !== '') {
                    $em = abrin_str_lower((string)$u['email']);
                    $dn = abrin_str_lower((string)($u['display_name'] ?? ''));
                    if (!str_contains($em, $qStr) && !str_contains($dn, $qStr)) {
                        continue;
                    }
                }
                $rows[] = [
                    'id' => (int)$u['id'],
                    'email' => (string)$u['email'],
                    'display_name' => (string)($u['display_name'] ?? ''),
                    'wallet_balance' => (int)($u['wallet_balance'] ?? 0),
                    'kyc_status' => (string)($u['kyc_status'] ?? 'not_submitted'),
                    'is_banned' => !empty($u['is_banned']) ? 1 : 0,
                    'ban_reason' => (string)($u['ban_reason'] ?? ''),
                    'created_at' => (string)($u['created_at'] ?? ''),
                    'orders_count' => (int)($orderCounts[(string)$u['id']] ?? 0),
                ];
            }
            usort($rows, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
            abrin_json(['users' => $rows]);
        }

        if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/wallet$#', $path, $m)) {
            $uid = (int)$m[1];
            $b = abrin_body();
            $amt = (int)abrin_only_digits((string)($b['amount_toman'] ?? '0'));
            $kind = ((string)($b['kind'] ?? '')) === 'debit' ? 'debit' : 'credit';
            $reason = trim((string)($b['reason'] ?? ''));
            if ($reason === '') {
                $reason = 'تعدیل دستی مدیریت';
            }
            if ($amt <= 0) {
                abrin_fail('INVALID', 'مبلغ معتبر وارد کنید.', 400);
            }
            abrin_tx(static function (array &$db) use ($uid, $amt, $kind, $reason, $admin, $now): void {
                $ui = abrin_index_by_id($db['users'], $uid);
                if ($ui < 0) {
                    abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
                }
                $cur = (int)$db['users'][$ui]['wallet_balance'];
                $nb = max(0, $cur + ($kind === 'debit' ? -$amt : $amt));
                $delta = $nb - $cur;
                $db['users'][$ui]['wallet_balance'] = $nb;
                $db['users'][$ui]['updated_at'] = $now;
                $db['wallet_transactions'][] = [
                    'id' => abrin_next_id($db, 'wallet_transactions'),
                    'user_id' => $uid,
                    'type' => $kind === 'debit' ? 'admin_debit' : 'admin_credit',
                    'amount_toman' => $delta,
                    'balance_after' => $nb,
                    'reference_type' => 'admin',
                    'reference_id' => (string)$admin['id'],
                    'description' => $reason,
                    'created_at' => $now,
                ];
                abrin_audit_add($db, $admin, 'user.wallet_' . $kind, 'user', (string)$uid, (string)$delta . ' — ' . $reason);
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/status$#', $path, $m)) {
            $uid = (int)$m[1];
            $b = abrin_body();
            abrin_tx(static function (array &$db) use ($uid, $b, $admin, $now): void {
                $ui = abrin_index_by_id($db['users'], $uid);
                if ($ui < 0) {
                    abrin_fail('NOT_FOUND', 'کاربر یافت نشد.', 404);
                }
                if (array_key_exists('is_banned', $b)) {
                    $db['users'][$ui]['is_banned'] = !empty($b['is_banned']) ? 1 : 0;
                    $db['users'][$ui]['ban_reason'] = (string)($b['ban_reason'] ?? '');
                }
                $ks = (string)($b['kyc_status'] ?? '');
                if (in_array($ks, ['not_submitted', 'pending', 'approved', 'rejected'], true)) {
                    $db['users'][$ui]['kyc_status'] = $ks;
                }
                $db['users'][$ui]['updated_at'] = $now;
                abrin_audit_add($db, $admin, 'user.status', 'user', (string)$uid);
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/tickets') {
            $db = abrin_read();
            $users = abrin_map_by_id($db['users']);
            $rows = $db['tickets'];
            usort($rows, static function (array $a, array $b): int {
                $pa = in_array($a['status'], ['open', 'customer_reply'], true) ? 0 : 1;
                $pb = in_array($b['status'], ['open', 'customer_reply'], true) ? 0 : 1;
                if ($pa !== $pb) {
                    return $pa <=> $pb;
                }
                return strcmp((string)$b['updated_at'], (string)$a['updated_at']);
            });
            foreach ($rows as &$r) {
                $u = $users[(string)$r['user_id']] ?? [];
                $r['display_name'] = (string)($u['display_name'] ?? '');
                $r['email'] = (string)($u['email'] ?? '');
            }
            unset($r);
            abrin_json(['tickets' => $rows]);
        }

        if ($method === 'GET' && preg_match('#^/admin/tickets/(\d+)$#', $path, $m)) {
            $tid = (int)$m[1];
            $db = abrin_read();
            $ti = abrin_index_by_id($db['tickets'], $tid);
            if ($ti < 0) {
                abrin_fail('NOT_FOUND', 'تیکت یافت نشد.', 404);
            }
            $t = $db['tickets'][$ti];
            $users = abrin_map_by_id($db['users']);
            $u = $users[(string)$t['user_id']] ?? [];
            $t['display_name'] = (string)($u['display_name'] ?? '');
            $t['email'] = (string)($u['email'] ?? '');
            $files = abrin_map_by_id($db['stored_files']);
            $msgs = array_values(array_map(static function (array $msg) use ($files): array {
                $fid = (string)($msg['attachment_file_id'] ?? '');
                if ($fid !== '' && isset($files[$fid])) {
                    $msg['original_name'] = (string)($files[$fid]['original_name'] ?? '');
                    $msg['mime_type'] = (string)($files[$fid]['mime_type'] ?? '');
                }
                return $msg;
            }, array_filter($db['ticket_messages'], static fn(array $msg): bool => (int)$msg['ticket_id'] === $tid)));
            usort($msgs, static fn(array $a, array $b): int => strcmp((string)$a['created_at'], (string)$b['created_at']));
            abrin_json(['ticket' => $t, 'messages' => $msgs]);
        }

        if ($method === 'POST' && preg_match('#^/admin/tickets/(\d+)/reply$#', $path, $m)) {
            $tid = (int)$m[1];
            $body = trim((string)(abrin_body()['body'] ?? ''));
            if ($body === '') {
                abrin_fail('EMPTY', 'متن پاسخ را وارد کنید.', 400);
            }
            abrin_tx(static function (array &$db) use ($tid, $body, $admin, $now): void {
                $ti = abrin_index_by_id($db['tickets'], $tid);
                if ($ti < 0) {
                    abrin_fail('NOT_FOUND', 'تیکت یافت نشد.', 404);
                }
                $db['ticket_messages'][] = [
                    'id' => abrin_next_id($db, 'ticket_messages'),
                    'ticket_id' => $tid,
                    'sender_type' => 'admin',
                    'sender_id' => (int)$admin['id'],
                    'sender_name' => (string)(($admin['full_name'] ?? '') !== '' ? $admin['full_name'] : 'پشتیبانی ابرین'),
                    'body' => $body,
                    'attachment_file_id' => null,
                    'created_at' => $now,
                ];
                $db['tickets'][$ti]['status'] = 'answered';
                $db['tickets'][$ti]['updated_at'] = $now;
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'PATCH' && preg_match('#^/admin/tickets/(\d+)$#', $path, $m)) {
            $tid = (int)$m[1];
            $st = (string)(abrin_body()['status'] ?? '');
            if (!in_array($st, ['open', 'answered', 'customer_reply', 'closed'], true)) {
                abrin_fail('INVALID', 'وضعیت نامعتبر است.', 400);
            }
            abrin_tx(static function (array &$db) use ($tid, $st, $now): void {
                $ti = abrin_index_by_id($db['tickets'], $tid);
                if ($ti >= 0) {
                    $db['tickets'][$ti]['status'] = $st;
                    $db['tickets'][$ti]['updated_at'] = $now;
                }
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/transactions') {
            $db = abrin_read();
            $users = abrin_map_by_id($db['users']);
            $rows = $db['wallet_transactions'];
            usort($rows, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
            $out = [];
            foreach (array_slice($rows, 0, 200) as $r) {
                $u = $users[(string)$r['user_id']] ?? [];
                $r['display_name'] = (string)($u['display_name'] ?? '');
                $r['email'] = (string)($u['email'] ?? '');
                $out[] = $r;
            }
            abrin_json(['transactions' => $out]);
        }

        if ($method === 'GET' && $path === '/admin/audit-logs') {
            $db = abrin_read();
            $logs = $db['audit_logs'];
            usort($logs, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
            abrin_json(['logs' => array_slice($logs, 0, 150)]);
        }

        if ($method === 'GET' && $path === '/admin/faqs') {
            $faqs = abrin_read()['faqs'];
            usort($faqs, static fn(array $a, array $b): int => (((int)($a['sort_order'] ?? 0)) <=> ((int)($b['sort_order'] ?? 0))) ?: (((int)$a['id']) <=> ((int)$b['id'])));
            abrin_json(['faqs' => $faqs]);
        }

        if ($method === 'POST' && $path === '/admin/faqs') {
            $b = abrin_body();
            $id = abrin_tx(static function (array &$db) use ($b, $now): int {
                $fid = abrin_next_id($db, 'faqs');
                $db['faqs'][] = [
                    'id' => $fid,
                    'question' => (string)($b['question'] ?? ''),
                    'answer' => (string)($b['answer'] ?? ''),
                    'category' => (string)($b['category'] ?? 'general'),
                    'is_active' => 1,
                    'sort_order' => (int)($b['sort_order'] ?? 10),
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                return $fid;
            });
            abrin_json(['id' => $id], 201);
        }

        if ($method === 'PUT' && preg_match('#^/admin/faqs/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            $b = abrin_body();
            abrin_tx(static function (array &$db) use ($id, $b, $now): void {
                $i = abrin_index_by_id($db['faqs'], $id);
                if ($i >= 0) {
                    $db['faqs'][$i]['question'] = (string)($b['question'] ?? '');
                    $db['faqs'][$i]['answer'] = (string)($b['answer'] ?? '');
                    $db['faqs'][$i]['category'] = (string)($b['category'] ?? 'general');
                    $db['faqs'][$i]['is_active'] = !empty($b['is_active']) ? 1 : 0;
                    $db['faqs'][$i]['sort_order'] = (int)($b['sort_order'] ?? 0);
                    $db['faqs'][$i]['updated_at'] = $now;
                }
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'DELETE' && preg_match('#^/admin/faqs/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            abrin_tx(static function (array &$db) use ($id): void {
                $db['faqs'] = array_values(array_filter($db['faqs'], static fn(array $f): bool => (int)$f['id'] !== $id));
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/blog') {
            $posts = abrin_read()['blog_posts'];
            usort($posts, static fn(array $a, array $b): int => strcmp((string)($b['created_at'] ?? ''), (string)($a['created_at'] ?? '')));
            abrin_json(['posts' => $posts]);
        }

        if ($method === 'POST' && $path === '/admin/blog') {
            $b = abrin_body();
            $id = abrin_tx(static function (array &$db) use ($b, $now): int {
                $pid = abrin_next_id($db, 'blog_posts');
                $db['blog_posts'][] = [
                    'id' => $pid,
                    'slug' => abrin_slug((string)($b['slug'] ?? ''), 'post-' . (string)time()),
                    'title' => (string)($b['title'] ?? ''),
                    'excerpt' => (string)($b['excerpt'] ?? ''),
                    'content_html' => (string)($b['content_html'] ?? ''),
                    'meta_title' => (string)($b['meta_title'] ?? ''),
                    'meta_description' => (string)($b['meta_description'] ?? ''),
                    'keywords' => (string)($b['keywords'] ?? ''),
                    'reading_minutes' => (int)($b['reading_minutes'] ?? 4),
                    'is_published' => !empty($b['is_published']) ? 1 : 0,
                    'published_at' => $now,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
                return $pid;
            });
            abrin_json(['id' => $id], 201);
        }

        if ($method === 'PUT' && preg_match('#^/admin/blog/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            $b = abrin_body();
            abrin_tx(static function (array &$db) use ($id, $b, $now): void {
                $i = abrin_index_by_id($db['blog_posts'], $id);
                if ($i >= 0) {
                    $db['blog_posts'][$i]['slug'] = abrin_slug((string)($b['slug'] ?? ''), (string)$db['blog_posts'][$i]['slug']);
                    $db['blog_posts'][$i]['title'] = (string)($b['title'] ?? '');
                    $db['blog_posts'][$i]['excerpt'] = (string)($b['excerpt'] ?? '');
                    $db['blog_posts'][$i]['content_html'] = (string)($b['content_html'] ?? '');
                    $db['blog_posts'][$i]['meta_title'] = (string)($b['meta_title'] ?? '');
                    $db['blog_posts'][$i]['meta_description'] = (string)($b['meta_description'] ?? '');
                    $db['blog_posts'][$i]['keywords'] = (string)($b['keywords'] ?? '');
                    $db['blog_posts'][$i]['reading_minutes'] = (int)($b['reading_minutes'] ?? 4);
                    $db['blog_posts'][$i]['is_published'] = !empty($b['is_published']) ? 1 : 0;
                    $db['blog_posts'][$i]['updated_at'] = $now;
                }
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'DELETE' && preg_match('#^/admin/blog/(\d+)$#', $path, $m)) {
            $id = (int)$m[1];
            abrin_tx(static function (array &$db) use ($id): void {
                $db['blog_posts'] = array_values(array_filter($db['blog_posts'], static fn(array $p): bool => (int)$p['id'] !== $id));
            });
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/settings') {
            abrin_json(['settings' => abrin_read()['settings']]);
        }

        if ($method === 'PUT' && $path === '/admin/settings') {
            $incoming = abrin_body()['settings'] ?? [];
            if (!is_array($incoming)) {
                $incoming = [];
            }
            $saved = abrin_tx(static function (array &$db) use ($incoming, $admin): array {
                foreach ($incoming as $k => $v) {
                    $ks = (string)$k;
                    if (preg_match('/^[a-z0-9_]+$/', $ks)) {
                        $db['settings'][$ks] = (string)$v;
                    }
                }
                abrin_audit_add($db, $admin, 'settings.update', 'settings', 'global', implode(', ', array_keys($incoming)));
                return $db['settings'];
            });
            abrin_json(['ok' => true, 'settings' => $saved]);
        }

        // /admin/backup* routes are handled by includes/backup-routes.php
    }

    abrin_fail('NOT_FOUND', 'مسیر API یافت نشد.', 404);
} catch (AbrinHttpError $e) {
    abrin_json($e->payload, $e->statusCode);
} catch (Throwable $e) {
    abrin_json(['error' => 'SERVER_ERROR', 'message' => 'خطای داخلی سرور.'], 500);
}
