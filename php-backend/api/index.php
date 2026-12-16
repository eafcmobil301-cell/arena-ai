<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$rawPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$path = preg_replace('#^/api#', '', $rawPath);
$path = $path === '' ? '/' : rtrim($path, '/');
if ($path === '') $path = '/';

$db = abrin_db();
$now = abrin_now();

try {
    // --- PUBLIC ---
    if ($method === 'GET' && $path === '/health') {
        abrin_json(['ok' => true]);
    }
    if ($method === 'GET' && $path === '/bootstrap') {
        abrin_json([
            'settings' => abrin_public_settings(),
            'plans' => $db->query('SELECT * FROM vps_plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll(),
            'os_images' => $db->query('SELECT * FROM os_images WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll(),
            'faqs' => $db->query('SELECT * FROM faqs WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll(),
            'posts' => $db->query('SELECT id, slug, title, excerpt, reading_minutes, published_at, keywords FROM blog_posts WHERE is_published = 1 ORDER BY published_at DESC')->fetchAll(),
        ]);
    }
    if ($method === 'GET' && preg_match('#^/blog/([^/]+)$#', $path, $m)) {
        $st = $db->prepare('SELECT * FROM blog_posts WHERE slug = ? AND is_published = 1');
        $st->execute([urldecode($m[1])]);
        $post = $st->fetch();
        if (!$post) abrin_json(['error' => 'NOT_FOUND', 'message' => 'مقاله یافت نشد.'], 404);
        abrin_json(['post' => $post]);
    }

    // --- USER AUTH ---
    if ($method === 'GET' && $path === '/auth/me') {
        $u = abrin_current_user();
        $s = abrin_settings();
        abrin_json([
            'user' => abrin_sanitize_user($u),
            'csrfToken' => $u['csrf_token'] ?? null,
            'google' => [
                'configured' => !empty($s['google_client_id']) && !empty($s['google_client_secret']),
                'demoEnabled' => ($s['google_demo_enabled'] ?? '0') !== '0',
            ],
        ]);
    }

    if ($method === 'GET' && $path === '/auth/google/start') {
        $s = abrin_settings();
        if (empty($s['google_client_id']) || empty($s['google_client_secret'])) {
            header('Location: /register?google=not_configured');
            exit;
        }
        $state = bin2hex(random_bytes(20));
        abrin_set_cookie('abrin_oauth_state', $state, 600);
        $params = http_build_query([
            'client_id' => $s['google_client_id'],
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
        $s = abrin_settings();
        $code = (string)($_GET['code'] ?? '');
        $state = (string)($_GET['state'] ?? '');
        if (!$code || !$state || !hash_equals((string)($_COOKIE['abrin_oauth_state'] ?? ''), $state)) {
            header('Location: /login?error=oauth_state');
            exit;
        }
        abrin_set_cookie('abrin_oauth_state', '', -1);

        $ch = curl_init('https://oauth2.googleapis.com/token');
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_POSTFIELDS => http_build_query([
                'code' => $code,
                'client_id' => $s['google_client_id'] ?? '',
                'client_secret' => $s['google_client_secret'] ?? '',
                'redirect_uri' => abrin_origin() . '/api/auth/google/callback',
                'grant_type' => 'authorization_code',
            ]),
        ]);
        $tokens = json_decode((string)curl_exec($ch), true) ?: [];
        curl_close($ch);
        if (empty($tokens['access_token'])) { header('Location: /login?error=oauth_token'); exit; }

        $ch2 = curl_init('https://www.googleapis.com/oauth2/v3/userinfo');
        curl_setopt_array($ch2, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $tokens['access_token']],
        ]);
        $info = json_decode((string)curl_exec($ch2), true) ?: [];
        curl_close($ch2);
        if (empty($info['email'])) { header('Location: /login?error=oauth_email'); exit; }

        $email = strtolower((string)$info['email']);
        $sub = (string)($info['sub'] ?? '');
        $st = $db->prepare('SELECT * FROM users WHERE google_id = ? OR email = ?');
        $st->execute([$sub, $email]);
        $user = $st->fetch();
        if (!$user) {
            $db->prepare('INSERT INTO users (email, google_id, display_name, avatar_url, profile_completed, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
                ->execute([$email, $sub, (string)($info['name'] ?? ''), (string)($info['picture'] ?? ''), $now, $now]);
            $uid = (int)$db->lastInsertId();
            $st2 = $db->prepare('SELECT * FROM users WHERE id = ?'); $st2->execute([$uid]); $user = $st2->fetch();
        }
        if (!empty($user['is_banned'])) { header('Location: /login?error=banned'); exit; }
        abrin_create_user_session((int)$user['id']);
        header('Location: ' . (!empty($user['profile_completed']) ? '/dashboard' : '/register?step=onboarding'));
        exit;
    }

    if ($method === 'POST' && $path === '/auth/google/demo') {
        $s = abrin_settings();
        if (($s['google_demo_enabled'] ?? '0') === '0') abrin_json(['error' => 'DEMO_DISABLED', 'message' => 'ورود آزمایشی غیرفعال است.'], 403);
        $b = abrin_body();
        $email = strtolower(trim((string)($b['email'] ?? '')));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) abrin_json(['error' => 'INVALID_EMAIL', 'message' => 'ایمیل معتبر نیست.'], 400);
        $st = $db->prepare('SELECT * FROM users WHERE email = ?'); $st->execute([$email]); $user = $st->fetch();
        if (!$user) {
            $gid = 'demo-google-' . substr(hash('sha256', $email), 0, 20);
            $db->prepare('INSERT INTO users (email, google_id, display_name, profile_completed, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)')
                ->execute([$email, $gid, mb_substr(trim((string)($b['name'] ?? '')), 0, 80), $now, $now]);
            $uid = (int)$db->lastInsertId();
            $st2 = $db->prepare('SELECT * FROM users WHERE id = ?'); $st2->execute([$uid]); $user = $st2->fetch();
        }
        if (!empty($user['is_banned'])) abrin_json(['error' => 'BANNED', 'message' => $user['ban_reason'] ?: 'مسدود شده است.'], 403);
        $csrf = abrin_create_user_session((int)$user['id']);
        abrin_json(['user' => abrin_sanitize_user($user), 'csrfToken' => $csrf, 'needsOnboarding' => empty($user['profile_completed'])]);
    }

    if ($method === 'POST' && $path === '/auth/complete-profile') {
        $u = abrin_require_user();
        $b = abrin_body();
        $name = trim((string)($b['display_name'] ?? ''));
        $pw = (string)($b['password'] ?? '');
        if (mb_strlen($name) < 2) abrin_json(['error' => 'INVALID_NAME', 'message' => 'نام حداقل ۲ کاراکتر باشد.'], 400);
        if (strlen($pw) < 6) abrin_json(['error' => 'WEAK_PASSWORD', 'message' => 'رمز عبور حداقل ۶ کاراکتر باشد.'], 400);
        $db->prepare('UPDATE users SET display_name = ?, password_hash = ?, profile_completed = 1, updated_at = ? WHERE id = ?')
            ->execute([$name, password_hash($pw, PASSWORD_DEFAULT), $now, $u['id']]);
        $st = $db->prepare('SELECT * FROM users WHERE id = ?'); $st->execute([$u['id']]);
        abrin_json(['user' => abrin_sanitize_user($st->fetch())]);
    }

    if ($method === 'POST' && $path === '/auth/register') {
        $b = abrin_body();
        $email = strtolower(trim((string)($b['email'] ?? '')));
        $name = trim((string)($b['display_name'] ?? ''));
        $pw = (string)($b['password'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) abrin_json(['error' => 'INVALID_EMAIL', 'message' => 'ایمیل معتبر نیست.'], 400);
        if (mb_strlen($name) < 2) abrin_json(['error' => 'INVALID_NAME', 'message' => 'نام معتبر وارد کنید.'], 400);
        if (strlen($pw) < 6) abrin_json(['error' => 'WEAK_PASSWORD', 'message' => 'رمز عبور حداقل ۶ کاراکتر باشد.'], 400);
        $ex = $db->prepare('SELECT id FROM users WHERE email = ?'); $ex->execute([$email]);
        if ($ex->fetch()) abrin_json(['error' => 'EMAIL_EXISTS', 'message' => 'این ایمیل قبلاً ثبت شده است.'], 409);
        $db->prepare('INSERT INTO users (email, display_name, password_hash, profile_completed, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
            ->execute([$email, $name, password_hash($pw, PASSWORD_DEFAULT), $now, $now]);
        $uid = (int)$db->lastInsertId();
        $csrf = abrin_create_user_session($uid);
        $st = $db->prepare('SELECT * FROM users WHERE id = ?'); $st->execute([$uid]);
        abrin_json(['user' => abrin_sanitize_user($st->fetch()), 'csrfToken' => $csrf], 201);
    }

    if ($method === 'POST' && $path === '/auth/login') {
        $b = abrin_body();
        $email = strtolower(trim((string)($b['email'] ?? '')));
        $pw = (string)($b['password'] ?? '');
        $st = $db->prepare('SELECT * FROM users WHERE email = ?'); $st->execute([$email]);
        $u = $st->fetch();
        if (!$u || empty($u['password_hash']) || !password_verify($pw, (string)$u['password_hash'])) {
            abrin_json(['error' => 'INVALID_CREDENTIALS', 'message' => 'ایمیل یا رمز عبور اشتباه است.'], 401);
        }
        if (!empty($u['is_banned'])) abrin_json(['error' => 'BANNED', 'message' => $u['ban_reason'] ?: 'مسدود است.'], 403);
        $csrf = abrin_create_user_session((int)$u['id']);
        abrin_json(['user' => abrin_sanitize_user($u), 'csrfToken' => $csrf, 'needsOnboarding' => empty($u['profile_completed'])]);
    }

    if ($method === 'POST' && $path === '/auth/logout') {
        if (!empty($_COOKIE['abrin_user_sid'])) {
            $db->prepare('DELETE FROM user_sessions WHERE token_hash = ?')->execute([hash('sha256', $_COOKIE['abrin_user_sid'])]);
        }
        abrin_set_cookie('abrin_user_sid', '', -1);
        abrin_json(['ok' => true]);
    }

    if ($method === 'PATCH' && $path === '/auth/profile') {
        $u = abrin_require_user();
        $name = trim((string)(abrin_body()['display_name'] ?? ''));
        if (mb_strlen($name) < 2) abrin_json(['error' => 'INVALID_NAME', 'message' => 'نام معتبر وارد کنید.'], 400);
        $db->prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?')->execute([$name, $now, $u['id']]);
        $st = $db->prepare('SELECT * FROM users WHERE id = ?'); $st->execute([$u['id']]);
        abrin_json(['user' => abrin_sanitize_user($st->fetch())]);
    }

    if ($method === 'POST' && $path === '/auth/change-password') {
        $u = abrin_require_user();
        $b = abrin_body();
        $cur = (string)($b['current_password'] ?? '');
        $nxt = (string)($b['new_password'] ?? '');
        if (strlen($nxt) < 6) abrin_json(['error' => 'WEAK_PASSWORD', 'message' => 'رمز جدید حداقل ۶ کاراکتر باشد.'], 400);
        if (!empty($u['password_hash']) && !password_verify($cur, (string)$u['password_hash'])) {
            abrin_json(['error' => 'WRONG_PASSWORD', 'message' => 'رمز فعلی اشتباه است.'], 400);
        }
        $db->prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')->execute([password_hash($nxt, PASSWORD_DEFAULT), $now, $u['id']]);
        abrin_json(['ok' => true]);
    }

    // --- USER DASHBOARD ---
    if ($method === 'GET' && $path === '/dashboard/summary') {
        $u = abrin_require_user(); $uid = (int)$u['id'];
        $cnt = function(string $sql) use ($db, $uid): int { $s = $db->prepare($sql); $s->execute([$uid]); return (int)$s->fetchColumn(); };
        $ro = $db->prepare('SELECT * FROM vps_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 4'); $ro->execute([$uid]);
        $rt = $db->prepare('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 5'); $rt->execute([$uid]);
        $rk = $db->prepare('SELECT id, status, admin_note, created_at, reviewed_at FROM kyc_submissions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1'); $rk->execute([$uid]);
        abrin_json([
            'user' => abrin_sanitize_user($u),
            'stats' => [
                'activeOrders' => $cnt("SELECT COUNT(*) FROM vps_orders WHERE user_id=? AND status='active'"),
                'pendingOrders' => $cnt("SELECT COUNT(*) FROM vps_orders WHERE user_id=? AND status='pending'"),
                'openTickets' => $cnt("SELECT COUNT(*) FROM tickets WHERE user_id=? AND status!='closed'"),
                'pendingDeposits' => $cnt("SELECT COUNT(*) FROM wallet_deposits WHERE user_id=? AND status='pending'"),
            ],
            'recentOrders' => $ro->fetchAll(),
            'recentTx' => $rt->fetchAll(),
            'latestKyc' => $rk->fetch() ?: null,
        ]);
    }

    if ($method === 'GET' && $path === '/kyc') {
        $u = abrin_require_user();
        $st = $db->prepare('SELECT k.*, f.original_name, f.mime_type FROM kyc_submissions k LEFT JOIN stored_files f ON f.id=k.document_file_id WHERE k.user_id=? ORDER BY k.created_at DESC');
        $st->execute([$u['id']]);
        abrin_json(['kyc_status' => $u['kyc_status'], 'submissions' => $st->fetchAll()]);
    }

    if ($method === 'POST' && $path === '/kyc') {
        $u = abrin_require_user();
        if ($u['kyc_status'] === 'approved') abrin_json(['error' => 'ALREADY_APPROVED', 'message' => 'احراز هویت شما قبلاً تأیید شده است.'], 400);
        if ($u['kyc_status'] === 'pending') abrin_json(['error' => 'ALREADY_PENDING', 'message' => 'درخواست شما در حال بررسی است.'], 400);
        $fn = trim((string)($_POST['first_name'] ?? ''));
        $ln = trim((string)($_POST['last_name'] ?? ''));
        $mob = preg_replace('/\D/', '', abrin_ascii_digits((string)($_POST['mobile'] ?? '')));
        $nc = preg_replace('/\D/', '', abrin_ascii_digits((string)($_POST['national_code'] ?? '')));
        $bd = trim(abrin_ascii_digits((string)($_POST['birth_date'] ?? '')));
        $dt = ($_POST['doc_type'] ?? '') === 'shenasnameh' ? 'shenasnameh' : 'national_card';
        if (mb_strlen($fn) < 2 || mb_strlen($ln) < 2) abrin_json(['error' => 'INVALID_NAME', 'message' => 'نام و نام خانوادگی را کامل وارد کنید.'], 400);
        if (!abrin_valid_iran_mobile($mob)) abrin_json(['error' => 'INVALID_MOBILE', 'message' => 'شماره موبایل معتبر نیست.'], 400);
        if (!abrin_valid_iran_national_code($nc)) abrin_json(['error' => 'INVALID_NC', 'message' => 'کد ملی ۱۰ رقمی معتبر نیست.'], 400);
        if (!preg_match('/^\d{4}\/\d{1,2}\/\d{1,2}$/', $bd)) abrin_json(['error' => 'INVALID_BD', 'message' => 'تاریخ تولد را به فرمت شمسی وارد کنید.'], 400);
        $fid = abrin_save_upload('document', (int)$u['id'], 'kyc');
        if (!$fid) abrin_json(['error' => 'MISSING_DOC', 'message' => 'تصویر کارت ملی یا شناسنامه را بارگذاری کنید.'], 400);
        $db->beginTransaction();
        $db->prepare("INSERT INTO kyc_submissions (user_id, first_name, last_name, mobile, national_code, birth_date, doc_type, document_file_id, status, admin_note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?, 'pending', '', ?,?)")
            ->execute([$u['id'], $fn, $ln, $mob, $nc, $bd, $dt, $fid, $now, $now]);
        $db->prepare("UPDATE users SET kyc_status='pending', updated_at=? WHERE id=?")->execute([$now, $u['id']]);
        $db->commit();
        abrin_json(['ok' => true, 'kyc_status' => 'pending'], 201);
    }

    if ($method === 'GET' && $path === '/wallet') {
        $u = abrin_require_user(); $s = abrin_settings();
        $deps = $db->prepare('SELECT d.*, f.original_name, f.mime_type FROM wallet_deposits d LEFT JOIN stored_files f ON f.id=d.receipt_file_id WHERE d.user_id=? ORDER BY d.created_at DESC');
        $deps->execute([$u['id']]);
        $tx = $db->prepare('SELECT * FROM wallet_transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 100');
        $tx->execute([$u['id']]);
        abrin_json([
            'balance' => (int)$u['wallet_balance'],
            'payment' => [
                'card_number' => $s['card_number'] ?? '',
                'card_holder' => $s['card_holder'] ?? '',
                'card_bank' => $s['card_bank'] ?? '',
                'card_sheba' => $s['card_sheba'] ?? '',
                'min_deposit' => (int)($s['min_deposit'] ?? 200000),
                'max_deposit' => (int)($s['max_deposit'] ?? 200000000),
                'instructions' => $s['payment_instructions'] ?? '',
            ],
            'deposits' => $deps->fetchAll(),
            'transactions' => $tx->fetchAll(),
        ]);
    }

    if ($method === 'POST' && $path === '/wallet/deposits') {
        $u = abrin_require_user(); $s = abrin_settings();
        $min = (int)($s['min_deposit'] ?? 200000); $max = (int)($s['max_deposit'] ?? 200000000);
        $amt = (int)preg_replace('/\D/', '', abrin_ascii_digits((string)($_POST['amount_toman'] ?? '0')));
        $trk = substr(trim(abrin_ascii_digits((string)($_POST['tracking_code'] ?? ''))), 0, 60);
        if ($amt < $min || $amt > $max) abrin_json(['error' => 'INVALID_AMOUNT', 'message' => "مبلغ باید بین {$min} تا {$max} تومان باشد."], 400);
        $fid = abrin_save_upload('receipt', (int)$u['id'], 'receipt');
        if (!$fid) abrin_json(['error' => 'MISSING_RECEIPT', 'message' => 'تصویر رسید پرداخت الزامی است.'], 400);
        $db->prepare("INSERT INTO wallet_deposits (user_id, amount_toman, card_number_snapshot, tracking_code, receipt_file_id, paid_at, status, admin_note, created_at, updated_at) VALUES (?,?,?,?,?,?, 'pending', '', ?,?)")
            ->execute([$u['id'], $amt, $s['card_number'] ?? '', $trk, $fid, $now, $now, $now]);
        $did = (int)$db->lastInsertId();
        $ds = $db->prepare('SELECT * FROM wallet_deposits WHERE id=?'); $ds->execute([$did]);
        abrin_json(['deposit' => $ds->fetch(), 'message' => 'رسید پرداخت شما با موفقیت ثبت شد.'], 201);
    }

    if ($method === 'GET' && $path === '/orders') {
        $u = abrin_require_user();
        $st = $db->prepare('SELECT * FROM vps_orders WHERE user_id=? ORDER BY created_at DESC'); $st->execute([$u['id']]);
        abrin_json(['orders' => $st->fetchAll()]);
    }

    if ($method === 'POST' && $path === '/orders') {
        $u = abrin_require_user(); $b = abrin_body();
        $planId = (int)($b['plan_id'] ?? 0);
        $osId = (int)($b['os_id'] ?? 0);
        $months = in_array((int)($b['billing_months'] ?? 1), [1,3,6,12], true) ? (int)$b['billing_months'] : 1;
        $host = substr(preg_replace('/[^a-zA-Z0-9.\-]/', '', (string)($b['hostname'] ?? '')), 0, 120) ?: 'vps.unlimited313.site';

        $db->beginTransaction();
        $lock = abrin_is_mysql() ? ' FOR UPDATE' : '';
        $us = $db->prepare('SELECT * FROM users WHERE id = ?' . $lock); $us->execute([$u['id']]); $user = $us->fetch();
        if (!$user || $user['kyc_status'] !== 'approved') {
            $db->rollBack();
            abrin_json(['error' => 'KYC_REQUIRED', 'message' => 'تا زمانی که احراز هویت شما تأیید نشود، امکان خرید VPS وجود ندارد.'], 403);
        }
        $ps = $db->prepare('SELECT * FROM vps_plans WHERE id=? AND is_active=1'); $ps->execute([$planId]); $plan = $ps->fetch();
        if (!$plan) { $db->rollBack(); abrin_json(['error' => 'PLAN_NOT_FOUND', 'message' => 'پلن یافت نشد.'], 404); }
        $os = $db->prepare('SELECT * FROM os_images WHERE id=? AND is_active=1'); $os->execute([$osId]); $osImg = $os->fetch();
        if (!$osImg) { $db->rollBack(); abrin_json(['error' => 'OS_NOT_FOUND', 'message' => 'سیستم‌عامل معتبر نیست.'], 404); }
        if ($osImg['family'] === 'windows' && empty($plan['windows_supported'])) {
            $db->rollBack(); abrin_json(['error' => 'WIN_UNSUPPORTED', 'message' => 'این پلن فقط لینوکس دارد.'], 400);
        }
        if ((int)$plan['ram_mb'] < (int)$osImg['min_ram_mb']) {
            $db->rollBack(); abrin_json(['error' => 'LOW_RAM', 'message' => 'رم این پلن برای سیستم‌عامل انتخابی کافی نیست.'], 400);
        }
        $s = abrin_settings();
        $disc = $months === 3 ? (int)($s['discount_3m'] ?? 0) : ($months === 6 ? (int)($s['discount_6m'] ?? 0) : ($months === 12 ? (int)($s['discount_12m'] ?? 0) : 0));
        $monthly = (int)$plan['price_toman'] + ($osImg['family'] === 'windows' ? (int)($plan['windows_extra_toman'] ?? 0) : 0);
        $total = (int)round($monthly * $months * (100 - $disc) / 100);
        if ((int)$user['wallet_balance'] < $total) {
            $db->rollBack(); abrin_json(['error' => 'INSUFFICIENT_BALANCE', 'message' => 'موجودی کیف پول کافی نیست.'], 402);
        }
        $newBal = (int)$user['wallet_balance'] - $total;
        $db->prepare('UPDATE users SET wallet_balance=?, updated_at=? WHERE id=?')->execute([$newBal, $now, $user['id']]);
        $code = abrin_code('ABR');
        $db->prepare("INSERT INTO vps_orders (order_code,user_id,plan_id,plan_name_snapshot,ram_mb,vcpu,ssd_gb,transfer_tb,os_id,os_name_snapshot,os_family,billing_months,hostname,amount_toman,status,admin_notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending','',?,?)")
            ->execute([$code,$user['id'],$plan['id'],$plan['name'],$plan['ram_mb'],$plan['vcpu'],$plan['ssd_gb'],$plan['transfer_tb'],$osImg['id'],$osImg['name'],$osImg['family'],$months,$host,$total,$now,$now]);
        $ordId = (int)$db->lastInsertId();
        $db->prepare("INSERT INTO wallet_transactions (user_id,type,amount_toman,balance_after,reference_type,reference_id,description,created_at) VALUES (?,'purchase',?,?,'order',?,?,?)")
            ->execute([$user['id'], -$total, $newBal, $code, "خرید {$plan['name']} ({$osImg['name']}) — {$months} ماهه", $now]);
        $db->commit();
        $osOut = $db->prepare('SELECT * FROM vps_orders WHERE id=?'); $osOut->execute([$ordId]);
        abrin_json(['order' => $osOut->fetch(), 'balance' => $newBal, 'message' => 'سفارش VPS شما با موفقیت ثبت شد!'], 201);
    }

    // Tickets (User)
    if ($method === 'GET' && $path === '/tickets') {
        $u = abrin_require_user();
        $st = $db->prepare('SELECT * FROM tickets WHERE user_id=? ORDER BY updated_at DESC'); $st->execute([$u['id']]);
        abrin_json(['tickets' => $st->fetchAll()]);
    }
    if ($method === 'POST' && $path === '/tickets') {
        $u = abrin_require_user();
        $subj = trim((string)($_POST['subject'] ?? ''));
        $dept = in_array($_POST['department'] ?? 'support', ['support','sales','billing','kyc'], true) ? $_POST['department'] : 'support';
        $prio = in_array($_POST['priority'] ?? 'normal', ['low','normal','high'], true) ? $_POST['priority'] : 'normal';
        $body = trim((string)($_POST['body'] ?? ''));
        if (mb_strlen($subj) < 3 || mb_strlen($body) < 3) abrin_json(['error' => 'INVALID', 'message' => 'موضوع و متن تیکت الزامی است.'], 400);
        $fid = abrin_save_upload('attachment', (int)$u['id'], 'ticket');
        $db->beginTransaction();
        $db->prepare("INSERT INTO tickets (ticket_code,user_id,subject,department,priority,status,created_at,updated_at) VALUES (?,?,?,?,?,'open',?,?)")
            ->execute([abrin_code('TKT'), $u['id'], $subj, $dept, $prio, $now, $now]);
        $tid = (int)$db->lastInsertId();
        $db->prepare("INSERT INTO ticket_messages (ticket_id,sender_type,sender_id,sender_name,body,attachment_file_id,created_at) VALUES (?,'user',?,?,?,?,?)")
            ->execute([$tid, $u['id'], $u['display_name'] ?: $u['email'], $body, $fid, $now]);
        $db->commit();
        $st = $db->prepare('SELECT * FROM tickets WHERE id=?'); $st->execute([$tid]);
        abrin_json(['ticket' => $st->fetch()], 201);
    }
    if ($method === 'GET' && preg_match('#^/tickets/(\d+)$#', $path, $m)) {
        $u = abrin_require_user();
        $st = $db->prepare('SELECT * FROM tickets WHERE id=? AND user_id=?'); $st->execute([(int)$m[1], $u['id']]);
        $t = $st->fetch(); if (!$t) abrin_json(['error' => 'NOT_FOUND'], 404);
        $ms = $db->prepare('SELECT m.*, f.original_name, f.mime_type FROM ticket_messages m LEFT JOIN stored_files f ON f.id=m.attachment_file_id WHERE m.ticket_id=? ORDER BY m.created_at ASC');
        $ms->execute([$t['id']]);
        abrin_json(['ticket' => $t, 'messages' => $ms->fetchAll()]);
    }
    if ($method === 'POST' && preg_match('#^/tickets/(\d+)/messages$#', $path, $m)) {
        $u = abrin_require_user();
        $st = $db->prepare('SELECT * FROM tickets WHERE id=? AND user_id=?'); $st->execute([(int)$m[1], $u['id']]);
        $t = $st->fetch(); if (!$t) abrin_json(['error' => 'NOT_FOUND'], 404);
        $body = trim((string)($_POST['body'] ?? '')); if ($body === '') abrin_json(['error' => 'EMPTY'], 400);
        $fid = abrin_save_upload('attachment', (int)$u['id'], 'ticket');
        $db->beginTransaction();
        $db->prepare("INSERT INTO ticket_messages (ticket_id,sender_type,sender_id,sender_name,body,attachment_file_id,created_at) VALUES (?,'user',?,?,?,?,?)")
            ->execute([$t['id'], $u['id'], $u['display_name'] ?: $u['email'], $body, $fid, $now]);
        $db->prepare("UPDATE tickets SET status='customer_reply', updated_at=? WHERE id=?")->execute([$now, $t['id']]);
        $db->commit();
        abrin_json(['ok' => true], 201);
    }
    if ($method === 'POST' && preg_match('#^/tickets/(\d+)/close$#', $path, $m)) {
        $u = abrin_require_user();
        $db->prepare("UPDATE tickets SET status='closed', updated_at=? WHERE id=? AND user_id=?")->execute([$now, (int)$m[1], $u['id']]);
        abrin_json(['ok' => true]);
    }

    // Secure private file serving
    if ($method === 'GET' && preg_match('#^/(admin/)?files/([a-zA-Z0-9\-]+)$#', $path, $m)) {
        $adminOnly = $m[1] === 'admin/';
        $admin = abrin_current_admin();
        $user = $adminOnly ? null : abrin_current_user();
        if (!$admin && !$user) { http_response_code(401); exit; }
        $st = $db->prepare('SELECT * FROM stored_files WHERE id=?'); $st->execute([$m[2]]);
        $f = $st->fetch(); if (!$f) { http_response_code(404); exit; }
        if (!$admin && (int)$f['owner_user_id'] !== (int)$user['id']) { http_response_code(403); exit; }
        $full = ABRIN_UPLOADS . '/' . basename((string)$f['stored_name']);
        if (!is_file($full)) { http_response_code(404); exit; }
        header('Content-Type: ' . $f['mime_type']);
        header('X-Content-Type-Options: nosniff');
        header('Content-Disposition: inline; filename="' . rawurlencode((string)$f['original_name']) . '"');
        header('Cache-Control: private, max-age=300');
        readfile($full);
        exit;
    }

    // --- ADMIN AUTH ---
    if ($method === 'GET' && $path === '/admin/auth/me') {
        $a = abrin_current_admin();
        abrin_json([
            'admin' => $a ? ['id'=>(int)$a['id'],'username'=>$a['username'],'email'=>$a['email'],'full_name'=>$a['full_name'],'role'=>$a['role']] : null,
            'csrfToken' => $a['csrf_token'] ?? null,
        ]);
    }
    if ($method === 'POST' && $path === '/admin/auth/login') {
        $b = abrin_body();
        $un = trim((string)($b['username'] ?? '')); $pw = (string)($b['password'] ?? '');
        $st = $db->prepare('SELECT * FROM admin_users WHERE (username=? OR email=?) AND is_active=1');
        $st->execute([$un, strtolower($un)]); $a = $st->fetch();
        if (!$a || !password_verify($pw, (string)$a['password_hash'])) {
            abrin_json(['error' => 'INVALID', 'message' => 'نام کاربری یا رمز عبور مدیر اشتباه است.'], 401);
        }
        $csrf = abrin_create_admin_session((int)$a['id']);
        abrin_audit($a, 'admin.login', 'admin', (string)$a['id'], 'ورود به پنل مدیریت');
        abrin_json(['admin' => ['id'=>(int)$a['id'],'username'=>$a['username'],'email'=>$a['email'],'full_name'=>$a['full_name'],'role'=>$a['role']], 'csrfToken' => $csrf]);
    }
    if ($method === 'POST' && $path === '/admin/auth/logout') {
        if (!empty($_COOKIE['abrin_admin_sid'])) {
            $db->prepare('DELETE FROM admin_sessions WHERE token_hash=?')->execute([hash('sha256', $_COOKIE['abrin_admin_sid'])]);
        }
        abrin_set_cookie('abrin_admin_sid', '', -1);
        abrin_json(['ok' => true]);
    }

    // --- ADMIN PROTECTED ---
    if (str_starts_with($path, '/admin/')) {
        $admin = abrin_require_admin();

        if ($method === 'POST' && $path === '/admin/auth/change-password') {
            $b = abrin_body();
            $st = $db->prepare('SELECT * FROM admin_users WHERE id=?'); $st->execute([$admin['id']]); $row = $st->fetch();
            if (strlen((string)($b['new_password'] ?? '')) < 8) abrin_json(['error' => 'WEAK', 'message' => 'حداقل ۸ کاراکتر.'], 400);
            if (!password_verify((string)($b['current_password'] ?? ''), (string)$row['password_hash'])) abrin_json(['error' => 'WRONG', 'message' => 'رمز فعلی اشتباه است.'], 400);
            $db->prepare('UPDATE admin_users SET password_hash=? WHERE id=?')->execute([password_hash((string)$b['new_password'], PASSWORD_DEFAULT), $admin['id']]);
            abrin_audit($admin, 'admin.password_change', 'admin', (string)$admin['id']);
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/overview') {
            $val = fn(string $sql) => (int)$db->query($sql)->fetchColumn();
            $kpis = [
                'totalUsers' => $val('SELECT COUNT(*) FROM users'),
                'approvedKyc' => $val("SELECT COUNT(*) FROM users WHERE kyc_status='approved'"),
                'pendingKyc' => $val("SELECT COUNT(*) FROM kyc_submissions WHERE status='pending'"),
                'pendingDeposits' => $val("SELECT COUNT(*) FROM wallet_deposits WHERE status='pending'"),
                'pendingDepositsSum' => $val("SELECT COALESCE(SUM(amount_toman),0) FROM wallet_deposits WHERE status='pending'"),
                'approvedDepositsSum' => $val("SELECT COALESCE(SUM(amount_toman),0) FROM wallet_deposits WHERE status='approved'"),
                'totalRevenue' => $val("SELECT COALESCE(SUM(amount_toman),0) FROM vps_orders WHERE status IN ('pending','active','suspended')"),
                'pendingOrders' => $val("SELECT COUNT(*) FROM vps_orders WHERE status='pending'"),
                'activeOrders' => $val("SELECT COUNT(*) FROM vps_orders WHERE status='active'"),
                'openTickets' => $val("SELECT COUNT(*) FROM tickets WHERE status IN ('open','customer_reply')"),
                'totalWalletFloat' => $val('SELECT COALESCE(SUM(wallet_balance),0) FROM users'),
            ];
            $chart = [];
            for ($i = 6; $i >= 0; $i--) {
                $d = gmdate('Y-m-d', time() - $i * 86400);
                $sd = $db->prepare("SELECT COALESCE(SUM(amount_toman),0) FROM wallet_deposits WHERE status='approved' AND DATE(created_at)=?"); $sd->execute([$d]);
                $so = $db->prepare("SELECT COALESCE(SUM(amount_toman),0) FROM vps_orders WHERE status!='cancelled' AND DATE(created_at)=?"); $so->execute([$d]);
                $chart[] = ['date' => substr($d, 5), 'deposits' => round((int)$sd->fetchColumn() / 1000000, 2), 'orders' => round((int)$so->fetchColumn() / 1000000, 2)];
            }
            abrin_json([
                'kpis' => $kpis,
                'chart' => $chart,
                'recentDeposits' => $db->query('SELECT d.*, u.display_name, u.email FROM wallet_deposits d JOIN users u ON u.id=d.user_id ORDER BY d.created_at DESC LIMIT 6')->fetchAll(),
                'recentKyc' => $db->query('SELECT k.*, u.email, u.display_name FROM kyc_submissions k JOIN users u ON u.id=k.user_id ORDER BY k.created_at DESC LIMIT 6')->fetchAll(),
                'recentLogs' => $db->query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 10')->fetchAll(),
            ]);
        }

        if ($method === 'GET' && $path === '/admin/deposits') {
            $st = $_GET['status'] ?? '';
            if (in_array($st, ['pending','approved','rejected'], true)) {
                $q = $db->prepare('SELECT d.*, u.display_name, u.email, f.original_name, f.mime_type FROM wallet_deposits d JOIN users u ON u.id=d.user_id LEFT JOIN stored_files f ON f.id=d.receipt_file_id WHERE d.status=? ORDER BY d.created_at DESC');
                $q->execute([$st]);
            } else {
                $q = $db->query("SELECT d.*, u.display_name, u.email, f.original_name, f.mime_type FROM wallet_deposits d JOIN users u ON u.id=d.user_id LEFT JOIN stored_files f ON f.id=d.receipt_file_id ORDER BY CASE WHEN d.status='pending' THEN 0 ELSE 1 END, d.created_at DESC");
            }
            abrin_json(['deposits' => $q->fetchAll()]);
        }

        if ($method === 'POST' && preg_match('#^/admin/deposits/(\d+)/review$#', $path, $m)) {
            $id = (int)$m[1]; $b = abrin_body();
            $dec = $b['decision'] ?? ''; $note = trim((string)($b['admin_note'] ?? ''));
            if (!in_array($dec, ['approve','reject'], true)) abrin_json(['error' => 'INVALID'], 400);
            $db->beginTransaction();
            $lock = abrin_is_mysql() ? ' FOR UPDATE' : '';
            $ds = $db->prepare('SELECT * FROM wallet_deposits WHERE id=?' . $lock); $ds->execute([$id]); $dep = $ds->fetch();
            if (!$dep || $dep['status'] !== 'pending') { $db->rollBack(); abrin_json(['error' => 'INVALID', 'message' => 'رسید قبلاً بررسی شده است.'], 409); }
            if ($dec === 'approve') {
                $us = $db->prepare('SELECT * FROM users WHERE id=?' . $lock); $us->execute([$dep['user_id']]); $usr = $us->fetch();
                $nb = (int)$usr['wallet_balance'] + (int)$dep['amount_toman'];
                $db->prepare('UPDATE users SET wallet_balance=?, updated_at=? WHERE id=?')->execute([$nb, $now, $dep['user_id']]);
                $db->prepare("UPDATE wallet_deposits SET status='approved', admin_note=?, reviewed_by=?, reviewed_at=?, updated_at=? WHERE id=?")->execute([$note, $admin['id'], $now, $now, $id]);
                $db->prepare("INSERT INTO wallet_transactions (user_id,type,amount_toman,balance_after,reference_type,reference_id,description,created_at) VALUES (?,'deposit',?,?,'deposit',?,?,?)")
                    ->execute([$dep['user_id'], $dep['amount_toman'], $nb, (string)$id, 'تأیید شارژ کیف پول کارت‌به‌کارت', $now]);
                abrin_audit($admin, 'deposit.approve', 'deposit', (string)$id, $dep['amount_toman'] . ' تومان');
            } else {
                $db->prepare("UPDATE wallet_deposits SET status='rejected', admin_note=?, reviewed_by=?, reviewed_at=?, updated_at=? WHERE id=?")->execute([$note ?: 'رسید رد شد.', $admin['id'], $now, $now, $id]);
                abrin_audit($admin, 'deposit.reject', 'deposit', (string)$id, $note);
            }
            $db->commit();
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/kyc') {
            $st = $_GET['status'] ?? '';
            if (in_array($st, ['pending','approved','rejected'], true)) {
                $q = $db->prepare('SELECT k.*, u.email, u.display_name, f.original_name, f.mime_type FROM kyc_submissions k JOIN users u ON u.id=k.user_id LEFT JOIN stored_files f ON f.id=k.document_file_id WHERE k.status=? ORDER BY k.created_at DESC');
                $q->execute([$st]);
            } else {
                $q = $db->query("SELECT k.*, u.email, u.display_name, f.original_name, f.mime_type FROM kyc_submissions k JOIN users u ON u.id=k.user_id LEFT JOIN stored_files f ON f.id=k.document_file_id ORDER BY CASE WHEN k.status='pending' THEN 0 ELSE 1 END, k.created_at DESC");
            }
            abrin_json(['submissions' => $q->fetchAll()]);
        }

        if ($method === 'POST' && preg_match('#^/admin/kyc/(\d+)/review$#', $path, $m)) {
            $id = (int)$m[1]; $b = abrin_body();
            $dec = $b['decision'] ?? ''; $note = trim((string)($b['admin_note'] ?? ''));
            if (!in_array($dec, ['approve','reject'], true)) abrin_json(['error' => 'INVALID'], 400);
            $next = $dec === 'approve' ? 'approved' : 'rejected';
            $ks = $db->prepare('SELECT * FROM kyc_submissions WHERE id=?'); $ks->execute([$id]); $kyc = $ks->fetch();
            if (!$kyc) abrin_json(['error' => 'NOT_FOUND'], 404);
            $db->beginTransaction();
            $db->prepare('UPDATE kyc_submissions SET status=?, admin_note=?, reviewed_by=?, reviewed_at=?, updated_at=? WHERE id=?')->execute([$next, $note, $admin['id'], $now, $now, $id]);
            $db->prepare('UPDATE users SET kyc_status=?, updated_at=? WHERE id=?')->execute([$next, $now, $kyc['user_id']]);
            abrin_audit($admin, 'kyc.' . $dec, 'kyc', (string)$id, $kyc['first_name'] . ' ' . $kyc['last_name']);
            $db->commit();
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/plans') {
            abrin_json([
                'plans' => $db->query('SELECT * FROM vps_plans ORDER BY sort_order ASC, id ASC')->fetchAll(),
                'os_images' => $db->query('SELECT * FROM os_images ORDER BY sort_order ASC, id ASC')->fetchAll(),
            ]);
        }
        if ($method === 'POST' && $path === '/admin/plans') {
            $b = abrin_body();
            $slug = strtolower(preg_replace('/[^a-zA-Z0-9\-]/', '-', (string)($b['slug'] ?: 'plan-' . time())));
            $db->prepare("INSERT INTO vps_plans (slug,name,badge,description,location,location_code,network_stack,ram_mb,vcpu,ssd_gb,transfer_tb,price_toman,competitor_price_toman,competitor_note,windows_supported,windows_extra_toman,is_popular,is_active,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,'US','Dual-stack IPv4 + IPv6',?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
                ->execute([$slug,$b['name']??'',$b['badge']??'',$b['description']??'',$b['location']??'آمریکا — اوهایو',(int)($b['ram_mb']??1024),(int)($b['vcpu']??2),(int)($b['ssd_gb']??40),(int)($b['transfer_tb']??2),(int)($b['price_toman']??0),(int)($b['competitor_price_toman']??0),$b['competitor_note']??'',!empty($b['windows_supported'])?1:0,(int)($b['windows_extra_toman']??0),!empty($b['is_popular'])?1:0,($b['is_active']??true)?1:0,(int)($b['sort_order']??10),$now,$now]);
            abrin_audit($admin, 'plan.create', 'plan', $slug);
            abrin_json(['ok' => true], 201);
        }
        if ($method === 'POST' && $path === '/admin/plans/bulk-adjust') {
            $pct = (float)(abrin_body()['percent'] ?? 0);
            if ($pct < -80 || $pct > 300) abrin_json(['error' => 'INVALID', 'message' => 'درصد نامعتبر'], 400);
            $factor = 1 + ($pct / 100);
            $rows = $db->query('SELECT id, price_toman FROM vps_plans')->fetchAll();
            $up = $db->prepare('UPDATE vps_plans SET price_toman=?, updated_at=? WHERE id=?');
            foreach ($rows as $r) {
                $np = max(100000, (int)(round(((int)$r['price_toman'] * $factor) / 10000) * 10000));
                $up->execute([$np, $now, $r['id']]);
            }
            abrin_audit($admin, 'plan.bulk_adjust', 'plan', 'all', $pct . '%');
            abrin_json(['ok' => true]);
        }
        if ($method === 'PUT' && preg_match('#^/admin/plans/(\d+)$#', $path, $m)) {
            $b = abrin_body();
            $db->prepare('UPDATE vps_plans SET name=?,badge=?,description=?,location=?,ram_mb=?,vcpu=?,ssd_gb=?,transfer_tb=?,price_toman=?,competitor_price_toman=?,competitor_note=?,windows_supported=?,windows_extra_toman=?,is_popular=?,is_active=?,sort_order=?,updated_at=? WHERE id=?')
                ->execute([$b['name']??'',$b['badge']??'',$b['description']??'',$b['location']??'',(int)$b['ram_mb'],(int)$b['vcpu'],(int)$b['ssd_gb'],(int)$b['transfer_tb'],(int)$b['price_toman'],(int)$b['competitor_price_toman'],$b['competitor_note']??'',!empty($b['windows_supported'])?1:0,(int)($b['windows_extra_toman']??0),!empty($b['is_popular'])?1:0,!empty($b['is_active'])?1:0,(int)($b['sort_order']??0),$now,(int)$m[1]]);
            abrin_audit($admin, 'plan.update', 'plan', $m[1]);
            abrin_json(['ok' => true]);
        }
        if ($method === 'DELETE' && preg_match('#^/admin/plans/(\d+)$#', $path, $m)) {
            $db->prepare('DELETE FROM vps_plans WHERE id=?')->execute([(int)$m[1]]);
            abrin_json(['ok' => true]);
        }
        if ($method === 'POST' && $path === '/admin/os') {
            $b = abrin_body();
            $slug = strtolower(preg_replace('/[^a-zA-Z0-9\-]/', '-', (string)($b['name'] ?? 'os-' . time())));
            $db->prepare('INSERT INTO os_images (slug,name,family,version,min_ram_mb,is_active,sort_order) VALUES (?,?,?,?,?,1,?)')
                ->execute([$slug,$b['name']??'',($b['family']??'')==='windows'?'windows':'linux',$b['version']??'',(int)($b['min_ram_mb']??512),(int)($b['sort_order']??20)]);
            abrin_json(['ok' => true], 201);
        }
        if ($method === 'PUT' && preg_match('#^/admin/os/(\d+)$#', $path, $m)) {
            $b = abrin_body();
            $db->prepare('UPDATE os_images SET name=?,family=?,version=?,min_ram_mb=?,is_active=?,sort_order=? WHERE id=?')
                ->execute([$b['name']??'',($b['family']??'')==='windows'?'windows':'linux',$b['version']??'',(int)($b['min_ram_mb']??512),!empty($b['is_active'])?1:0,(int)($b['sort_order']??0),(int)$m[1]]);
            abrin_json(['ok' => true]);
        }
        if ($method === 'DELETE' && preg_match('#^/admin/os/(\d+)$#', $path, $m)) {
            $db->prepare('DELETE FROM os_images WHERE id=?')->execute([(int)$m[1]]);
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/orders') {
            $st = $_GET['status'] ?? '';
            if (in_array($st, ['pending','active','suspended','cancelled'], true)) {
                $q = $db->prepare('SELECT o.*, u.display_name, u.email FROM vps_orders o JOIN users u ON u.id=o.user_id WHERE o.status=? ORDER BY o.created_at DESC'); $q->execute([$st]);
            } else {
                $q = $db->query("SELECT o.*, u.display_name, u.email FROM vps_orders o JOIN users u ON u.id=o.user_id ORDER BY CASE WHEN o.status='pending' THEN 0 ELSE 1 END, o.created_at DESC");
            }
            abrin_json(['orders' => $q->fetchAll()]);
        }
        if ($method === 'PUT' && preg_match('#^/admin/orders/(\d+)$#', $path, $m)) {
            $id = (int)$m[1]; $b = abrin_body();
            $db->beginTransaction();
            $os = $db->prepare('SELECT * FROM vps_orders WHERE id=?'); $os->execute([$id]); $ord = $os->fetch();
            if (!$ord) { $db->rollBack(); abrin_json(['error' => 'NOT_FOUND'], 404); }
            $next = in_array($b['status'] ?? '', ['pending','active','suspended','cancelled'], true) ? $b['status'] : $ord['status'];
            $exp = !empty($b['expires_at']) ? $b['expires_at'] : ($next === 'active' && empty($ord['expires_at']) ? abrin_add_days((int)$ord['billing_months'] * 30) : $ord['expires_at']);
            $db->prepare('UPDATE vps_orders SET status=?,ip_address=?,ipv6_address=?,username=?,server_password=?,console_url=?,admin_notes=?,expires_at=?,updated_at=? WHERE id=?')
                ->execute([$next,trim((string)($b['ip_address']??'')),trim((string)($b['ipv6_address']??'')),trim((string)($b['username']??'')),trim((string)($b['server_password']??'')),trim((string)($b['console_url']??'')),trim((string)($b['admin_notes']??'')),$exp,$now,$id]);
            if (!empty($b['refund']) && $next === 'cancelled' && $ord['status'] !== 'cancelled') {
                $us = $db->prepare('SELECT * FROM users WHERE id=?'); $us->execute([$ord['user_id']]); $usr = $us->fetch();
                $nb = (int)$usr['wallet_balance'] + (int)$ord['amount_toman'];
                $db->prepare('UPDATE users SET wallet_balance=?, updated_at=? WHERE id=?')->execute([$nb, $now, $ord['user_id']]);
                $db->prepare("INSERT INTO wallet_transactions (user_id,type,amount_toman,balance_after,reference_type,reference_id,description,created_at) VALUES (?,'refund',?,?,'order',?,?,?)")
                    ->execute([$ord['user_id'], $ord['amount_toman'], $nb, $ord['order_code'], "بازگشت وجه لغو {$ord['order_code']}", $now]);
            }
            abrin_audit($admin, 'order.update', 'order', $ord['order_code'], $next);
            $db->commit();
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/users') {
            $qStr = trim((string)($_GET['q'] ?? ''));
            if ($qStr !== '') {
                $q = $db->prepare('SELECT u.id,u.email,u.display_name,u.wallet_balance,u.kyc_status,u.is_banned,u.ban_reason,u.created_at,(SELECT COUNT(*) FROM vps_orders o WHERE o.user_id=u.id) AS orders_count FROM users u WHERE u.email LIKE ? OR u.display_name LIKE ? ORDER BY u.created_at DESC');
                $q->execute(["%{$qStr}%", "%{$qStr}%"]);
            } else {
                $q = $db->query('SELECT u.id,u.email,u.display_name,u.wallet_balance,u.kyc_status,u.is_banned,u.ban_reason,u.created_at,(SELECT COUNT(*) FROM vps_orders o WHERE o.user_id=u.id) AS orders_count FROM users u ORDER BY u.created_at DESC');
            }
            abrin_json(['users' => $q->fetchAll()]);
        }
        if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/wallet$#', $path, $m)) {
            $uid = (int)$m[1]; $b = abrin_body();
            $amt = (int)preg_replace('/\D/', '', abrin_ascii_digits((string)($b['amount_toman'] ?? '0')));
            $kind = ($b['kind'] ?? '') === 'debit' ? 'debit' : 'credit';
            $reason = trim((string)($b['reason'] ?? '')) ?: 'تعدیل دستی مدیریت';
            if ($amt <= 0) abrin_json(['error' => 'INVALID'], 400);
            $db->beginTransaction();
            $us = $db->prepare('SELECT * FROM users WHERE id=?'); $us->execute([$uid]); $usr = $us->fetch();
            if (!$usr) { $db->rollBack(); abrin_json(['error' => 'NOT_FOUND'], 404); }
            $nb = max(0, (int)$usr['wallet_balance'] + ($kind === 'debit' ? -$amt : $amt));
            $delta = $nb - (int)$usr['wallet_balance'];
            $db->prepare('UPDATE users SET wallet_balance=?, updated_at=? WHERE id=?')->execute([$nb, $now, $uid]);
            $db->prepare("INSERT INTO wallet_transactions (user_id,type,amount_toman,balance_after,reference_type,reference_id,description,created_at) VALUES (?,?,?,?,'admin',?,?,?)")
                ->execute([$uid, $kind === 'debit' ? 'admin_debit' : 'admin_credit', $delta, $nb, (string)$admin['id'], $reason, $now]);
            abrin_audit($admin, 'user.wallet_' . $kind, 'user', (string)$uid, "{$delta} — {$reason}");
            $db->commit();
            abrin_json(['ok' => true]);
        }
        if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/status$#', $path, $m)) {
            $uid = (int)$m[1]; $b = abrin_body();
            if (array_key_exists('is_banned', $b)) {
                $db->prepare('UPDATE users SET is_banned=?, ban_reason=?, updated_at=? WHERE id=?')->execute([!empty($b['is_banned'])?1:0, (string)($b['ban_reason']??''), $now, $uid]);
            }
            if (in_array($b['kyc_status'] ?? '', ['not_submitted','pending','approved','rejected'], true)) {
                $db->prepare('UPDATE users SET kyc_status=?, updated_at=? WHERE id=?')->execute([$b['kyc_status'], $now, $uid]);
            }
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/tickets') {
            abrin_json(['tickets' => $db->query("SELECT t.*, u.display_name, u.email FROM tickets t JOIN users u ON u.id=t.user_id ORDER BY CASE WHEN t.status IN ('open','customer_reply') THEN 0 ELSE 1 END, t.updated_at DESC")->fetchAll()]);
        }
        if ($method === 'GET' && preg_match('#^/admin/tickets/(\d+)$#', $path, $m)) {
            $ts = $db->prepare('SELECT t.*, u.display_name, u.email FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.id=?'); $ts->execute([(int)$m[1]]);
            $t = $ts->fetch(); if (!$t) abrin_json(['error' => 'NOT_FOUND'], 404);
            $ms = $db->prepare('SELECT * FROM ticket_messages WHERE ticket_id=? ORDER BY created_at ASC'); $ms->execute([$t['id']]);
            abrin_json(['ticket' => $t, 'messages' => $ms->fetchAll()]);
        }
        if ($method === 'POST' && preg_match('#^/admin/tickets/(\d+)/reply$#', $path, $m)) {
            $tid = (int)$m[1]; $body = trim((string)(abrin_body()['body'] ?? ''));
            if ($body === '') abrin_json(['error' => 'EMPTY'], 400);
            $db->beginTransaction();
            $db->prepare("INSERT INTO ticket_messages (ticket_id,sender_type,sender_id,sender_name,body,created_at) VALUES (?,'admin',?,?,?,?)")
                ->execute([$tid, $admin['id'], $admin['full_name'] ?: 'پشتیبانی ابرین', $body, $now]);
            $db->prepare("UPDATE tickets SET status='answered', updated_at=? WHERE id=?")->execute([$now, $tid]);
            $db->commit();
            abrin_json(['ok' => true]);
        }
        if ($method === 'PATCH' && preg_match('#^/admin/tickets/(\d+)$#', $path, $m)) {
            $st = abrin_body()['status'] ?? '';
            if (!in_array($st, ['open','answered','customer_reply','closed'], true)) abrin_json(['error' => 'INVALID'], 400);
            $db->prepare('UPDATE tickets SET status=?, updated_at=? WHERE id=?')->execute([$st, $now, (int)$m[1]]);
            abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/transactions') {
            abrin_json(['transactions' => $db->query('SELECT t.*, u.display_name, u.email FROM wallet_transactions t JOIN users u ON u.id=t.user_id ORDER BY t.created_at DESC LIMIT 200')->fetchAll()]);
        }
        if ($method === 'GET' && $path === '/admin/audit-logs') {
            abrin_json(['logs' => $db->query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150')->fetchAll()]);
        }

        if ($method === 'GET' && $path === '/admin/faqs') abrin_json(['faqs' => $db->query('SELECT * FROM faqs ORDER BY sort_order ASC, id ASC')->fetchAll()]);
        if ($method === 'POST' && $path === '/admin/faqs') {
            $b = abrin_body();
            $db->prepare('INSERT INTO faqs (question,answer,category,is_active,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
                ->execute([$b['question']??'',$b['answer']??'',$b['category']??'general',1,(int)($b['sort_order']??10),$now,$now]);
            abrin_json(['ok' => true], 201);
        }
        if ($method === 'PUT' && preg_match('#^/admin/faqs/(\d+)$#', $path, $m)) {
            $b = abrin_body();
            $db->prepare('UPDATE faqs SET question=?,answer=?,category=?,is_active=?,sort_order=?,updated_at=? WHERE id=?')
                ->execute([$b['question']??'',$b['answer']??'',$b['category']??'general',!empty($b['is_active'])?1:0,(int)($b['sort_order']??0),$now,(int)$m[1]]);
            abrin_json(['ok' => true]);
        }
        if ($method === 'DELETE' && preg_match('#^/admin/faqs/(\d+)$#', $path, $m)) {
            $db->prepare('DELETE FROM faqs WHERE id=?')->execute([(int)$m[1]]); abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/blog') abrin_json(['posts' => $db->query('SELECT * FROM blog_posts ORDER BY created_at DESC')->fetchAll()]);
        if ($method === 'POST' && $path === '/admin/blog') {
            $b = abrin_body();
            $slug = strtolower(preg_replace('/[^a-zA-Z0-9\-]/', '-', (string)($b['slug'] ?: 'post-' . time())));
            $db->prepare('INSERT INTO blog_posts (slug,title,excerpt,content_html,meta_title,meta_description,keywords,reading_minutes,is_published,published_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
                ->execute([$slug,$b['title']??'',$b['excerpt']??'',$b['content_html']??'',$b['meta_title']??'',$b['meta_description']??'',$b['keywords']??'',(int)($b['reading_minutes']??4),!empty($b['is_published'])?1:0,$now,$now,$now]);
            abrin_json(['ok' => true], 201);
        }
        if ($method === 'PUT' && preg_match('#^/admin/blog/(\d+)$#', $path, $m)) {
            $b = abrin_body();
            $slug = strtolower(preg_replace('/[^a-zA-Z0-9\-]/', '-', (string)($b['slug'] ?? '')));
            $db->prepare('UPDATE blog_posts SET slug=?,title=?,excerpt=?,content_html=?,meta_title=?,meta_description=?,keywords=?,reading_minutes=?,is_published=?,updated_at=? WHERE id=?')
                ->execute([$slug,$b['title']??'',$b['excerpt']??'',$b['content_html']??'',$b['meta_title']??'',$b['meta_description']??'',$b['keywords']??'',(int)($b['reading_minutes']??4),!empty($b['is_published'])?1:0,$now,(int)$m[1]]);
            abrin_json(['ok' => true]);
        }
        if ($method === 'DELETE' && preg_match('#^/admin/blog/(\d+)$#', $path, $m)) {
            $db->prepare('DELETE FROM blog_posts WHERE id=?')->execute([(int)$m[1]]); abrin_json(['ok' => true]);
        }

        if ($method === 'GET' && $path === '/admin/settings') abrin_json(['settings' => abrin_settings()]);
        if ($method === 'PUT' && $path === '/admin/settings') {
            $incoming = abrin_body()['settings'] ?? [];
            $db->beginTransaction();
            $sql = abrin_is_mysql()
                ? 'INSERT INTO `settings` (`key`,`value`,updated_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`), updated_at=VALUES(updated_at)'
                : 'INSERT INTO `settings` (`key`,`value`,updated_at) VALUES (?,?,?) ON CONFLICT(`key`) DO UPDATE SET `value`=excluded.`value`, updated_at=excluded.updated_at';
            $st = $db->prepare($sql);
            foreach ($incoming as $k => $v) {
                if (preg_match('/^[a-z0-9_]+$/', (string)$k)) $st->execute([$k, (string)$v, $now]);
            }
            abrin_audit($admin, 'settings.update', 'settings', 'global', implode(', ', array_keys($incoming)));
            $db->commit();
            abrin_json(['ok' => true, 'settings' => abrin_settings()]);
        }

        if ($method === 'GET' && $path === '/admin/backup') {
            abrin_audit($admin, 'db.backup', 'system', 'backup');
            if (!abrin_is_mysql()) {
                $p = abrin_config()['sqlite_path'] ?? (ABRIN_STORAGE . '/abrin.sqlite');
                if (is_file($p)) {
                    header('Content-Type: application/octet-stream');
                    header('Content-Disposition: attachment; filename="abrincloud-backup-' . gmdate('Y-m-d') . '.sqlite"');
                    readfile($p);
                    exit;
                }
            }
            abrin_json(['message' => 'در حالت MySQL لطفاً از بخش phpMyAdmin یا Backup خود cPanel نسخه پشتیبان بگیرید.'], 400);
        }
    }

    abrin_json(['error' => 'NOT_FOUND', 'message' => 'مسیر API یافت نشد.'], 404);
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    abrin_json(['error' => 'SERVER_ERROR', 'message' => 'خطای داخلی سرور.'], 500);
}
