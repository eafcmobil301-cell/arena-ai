<?php
declare(strict_types=1);

define('ABRIN_ROOT', dirname(__DIR__));
define('ABRIN_STORAGE', ABRIN_ROOT . '/_storage');
define('ABRIN_UPLOADS', ABRIN_STORAGE . '/uploads');
define('ABRIN_DATA_FILE', ABRIN_STORAGE . '/abrin-data.json');
define('ABRIN_DATA_BAK', ABRIN_STORAGE . '/abrin-data.bak.json');
define('ABRIN_LOCK_FILE', ABRIN_STORAGE . '/abrin.lock');

require_once __DIR__ . '/store.php';

abrin_init_storage();

function abrin_fail(string $code, string $message, int $status = 400, array $extra = []): never {
    throw new AbrinHttpError(array_merge(['error' => $code, 'message' => $message], $extra), $status);
}

function abrin_str_len(string $s): int {
    return function_exists('mb_strlen') ? (int)mb_strlen($s, 'UTF-8') : strlen($s);
}

function abrin_str_sub(string $s, int $start, int $len): string {
    return function_exists('mb_substr') ? (string)mb_substr($s, $start, $len, 'UTF-8') : substr($s, $start, $len);
}

function abrin_str_lower(string $s): string {
    return function_exists('mb_strtolower') ? (string)mb_strtolower($s, 'UTF-8') : strtolower($s);
}

function abrin_now(): string {
    return gmdate('Y-m-d H:i:s');
}

function abrin_add_days(int $days): string {
    return gmdate('Y-m-d H:i:s', time() + ($days * 86400));
}

function abrin_json(mixed $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function abrin_body(): array {
    static $parsed = null;
    if ($parsed !== null) {
        return $parsed;
    }
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        $parsed = [];
        return $parsed;
    }
    $d = json_decode($raw, true);
    $parsed = is_array($d) ? $d : [];
    return $parsed;
}

function abrin_is_https(): bool {
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        return true;
    }
    if (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') {
        return true;
    }
    return (int)($_SERVER['SERVER_PORT'] ?? 80) === 443;
}

function abrin_set_cookie(string $name, string $value, int $ttl): void {
    $secure = abrin_is_https();
    setcookie($name, $value, [
        'expires' => $ttl > 0 ? time() + $ttl : time() - 3600,
        'path' => '/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function abrin_ascii_digits(string $s): string {
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
    return str_replace($fa, $en, $s);
}

function abrin_only_digits(string $s): string {
    return (string)preg_replace('/\D/', '', abrin_ascii_digits($s));
}

function abrin_valid_iran_national_code(string $raw, bool $strict = false): bool {
    $code = abrin_only_digits($raw);
    if (!preg_match('/^\d{10}$/', $code)) {
        return false;
    }
    if (!$strict) {
        return true;
    }
    if (preg_match('/^(\d)\1{9}$/', $code)) {
        return false;
    }
    $sum = 0;
    for ($i = 0; $i < 9; $i++) {
        $sum += ((int)$code[$i]) * (10 - $i);
    }
    $rem = $sum % 11;
    $check = (int)$code[9];
    return $rem < 2 ? ($check === $rem) : ($check === 11 - $rem);
}

function abrin_normalize_iran_mobile(string $raw): string {
    $d = abrin_only_digits($raw);
    if (str_starts_with($d, '0098') && strlen($d) === 14) {
        return '0' . substr($d, 4);
    }
    if (str_starts_with($d, '98') && strlen($d) === 12) {
        return '0' . substr($d, 2);
    }
    if (str_starts_with($d, '9') && strlen($d) === 10) {
        return '0' . $d;
    }
    return $d;
}

function abrin_valid_iran_mobile(string $raw): bool {
    return (bool)preg_match('/^09\d{9}$/', abrin_normalize_iran_mobile($raw));
}

function abrin_uuid(): string {
    $b = random_bytes(16);
    $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
    $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}

function abrin_code(string $prefix): string {
    return $prefix . '-' . (string)random_int(100000, 999999);
}

function abrin_slug(string $raw, string $fallback): string {
    $s = strtolower((string)preg_replace('/[^a-zA-Z0-9\-]/', '-', trim($raw)));
    $s = trim((string)preg_replace('/-+/', '-', $s), '-');
    return $s !== '' ? $s : $fallback;
}

function abrin_ip(): string {
    return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 64);
}

function abrin_header(string $name): string {
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    if (isset($_SERVER[$key])) {
        return (string)$_SERVER[$key];
    }
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strcasecmp((string)$k, $name) === 0) {
                    return (string)$v;
                }
            }
        }
    }
    return '';
}

function abrin_origin(): string {
    $proto = abrin_is_https() ? 'https' : 'http';
    return $proto . '://' . (string)($_SERVER['HTTP_HOST'] ?? 'unlimited313.site');
}

function abrin_http_request(string $url, string $method = 'GET', ?string $body = null, array $headers = []): array {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        if ($ch !== false) {
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 15);
            if ($method === 'POST') {
                curl_setopt($ch, CURLOPT_POST, true);
                if ($body !== null) {
                    curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
                }
            }
            if ($headers !== []) {
                curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
            }
            $resp = curl_exec($ch);
            curl_close($ch);
            $decoded = is_string($resp) ? json_decode($resp, true) : null;
            return is_array($decoded) ? $decoded : [];
        }
    }
    $http = [
        'method' => $method,
        'timeout' => 15,
        'ignore_errors' => true,
        'header' => implode("\r\n", $headers),
    ];
    if ($method === 'POST' && $body !== null) {
        $http['content'] = $body;
    }
    $ctx = stream_context_create(['http' => $http]);
    $resp = @file_get_contents($url, false, $ctx);
    $decoded = is_string($resp) ? json_decode($resp, true) : null;
    return is_array($decoded) ? $decoded : [];
}

function abrin_public_settings(array $all): array {
    $keys = [
        'brand_name', 'brand_name_en', 'domain', 'tagline',
        'seo_title', 'seo_description', 'seo_keywords', 'seo_ga_id',
        'announcement_enabled', 'announcement_text',
        'maintenance_mode', 'maintenance_message',
        'registration_enabled', 'kyc_required_for_purchase', 'national_code_strict',
        'support_telegram', 'support_whatsapp', 'support_instagram', 'support_phone', 'support_email', 'support_hours',
        'discount_3m', 'discount_6m', 'discount_12m', 'min_deposit', 'max_deposit', 'google_demo_enabled',
    ];
    $out = [];
    foreach ($keys as $k) {
        $out[$k] = (string)($all[$k] ?? '');
    }
    $out['google_configured'] = !empty($all['google_client_id']) && !empty($all['google_client_secret']);
    return $out;
}

function abrin_receive_upload(string $field, ?int $ownerUserId, string $category): ?array {
    if (empty($_FILES[$field]) || (int)($_FILES[$field]['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    $f = $_FILES[$field];
    if ((int)$f['error'] !== UPLOAD_ERR_OK) {
        abrin_fail('UPLOAD_ERROR', 'خطا در بارگذاری فایل.', 400);
    }
    if ((int)$f['size'] > 5 * 1024 * 1024) {
        abrin_fail('FILE_TOO_LARGE', 'حداکثر حجم فایل ۵ مگابایت است.', 400);
    }
    $head = file_get_contents((string)$f['tmp_name'], false, null, 0, 16);
    if ($head === false) {
        abrin_fail('UPLOAD_ERROR', 'خطا در خواندن فایل.', 400);
    }
    $mime = null;
    $ext = null;
    if (str_starts_with($head, "\xFF\xD8\xFF")) {
        $mime = 'image/jpeg';
        $ext = '.jpg';
    } elseif (str_starts_with($head, "\x89PNG\r\n\x1A\n")) {
        $mime = 'image/png';
        $ext = '.png';
    } elseif (substr($head, 0, 4) === 'RIFF' && substr($head, 8, 4) === 'WEBP') {
        $mime = 'image/webp';
        $ext = '.webp';
    } elseif (str_starts_with($head, '%PDF')) {
        $mime = 'application/pdf';
        $ext = '.pdf';
    }
    if ($mime === null || $ext === null) {
        abrin_fail('INVALID_FILE', 'فقط فرمت‌های JPG، PNG، WebP یا PDF مجاز هستند.', 400);
    }

    $id = abrin_uuid();
    $stored = $id . $ext;
    $dest = ABRIN_UPLOADS . '/' . $stored;
    if (!move_uploaded_file((string)$f['tmp_name'], $dest)) {
        abrin_fail('SAVE_FAILED', 'ذخیره فایل روی سرور انجام نشد.', 500);
    }
    @chmod($dest, 0640);
    $orig = (string)preg_replace('/[^a-zA-Z0-9._\-\x{0600}-\x{06FF}]/u', '_', (string)($f['name'] ?? 'file'));
    return [
        'id' => $id,
        'owner_user_id' => $ownerUserId,
        'category' => $category,
        'original_name' => abrin_str_sub($orig, 0, 180),
        'stored_name' => $stored,
        'mime_type' => $mime,
        'size_bytes' => (int)$f['size'],
        'created_at' => abrin_now(),
    ];
}

function abrin_sanitize_user(?array $u): ?array {
    if ($u === null) {
        return null;
    }
    return [
        'id' => (int)$u['id'],
        'email' => (string)$u['email'],
        'display_name' => (string)($u['display_name'] ?? ''),
        'avatar_url' => (string)($u['avatar_url'] ?? ''),
        'profile_completed' => !empty($u['profile_completed']),
        'wallet_balance' => (int)($u['wallet_balance'] ?? 0),
        'kyc_status' => (string)($u['kyc_status'] ?? 'not_submitted'),
        'is_banned' => !empty($u['is_banned']),
        'ban_reason' => (string)($u['ban_reason'] ?? ''),
        'has_google' => !empty($u['google_id']),
        'last_login_at' => $u['last_login_at'] ?? null,
        'created_at' => $u['created_at'] ?? null,
    ];
}

function abrin_all_permissions(): array {
    return [
        'overview', 'deposits', 'kyc', 'orders', 'plans', 'users',
        'tickets', 'transactions', 'coupons', 'notifications',
        'seo', 'settings', 'admins', 'logs', 'backup', 'visits',
    ];
}

function abrin_role_permissions(string $role): array {
    if ($role === 'superadmin') {
        return abrin_all_permissions();
    }
    if ($role === 'finance') {
        return ['overview', 'deposits', 'transactions', 'orders', 'coupons'];
    }
    if ($role === 'support') {
        return ['overview', 'tickets', 'users', 'orders', 'notifications'];
    }
    if ($role === 'kyc_reviewer') {
        return ['overview', 'kyc', 'users', 'tickets'];
    }
    return ['overview'];
}

function abrin_admin_permissions(array $a): array {
    if (((string)($a['role'] ?? '')) === 'superadmin') {
        return abrin_all_permissions();
    }
    if (isset($a['permissions']) && is_array($a['permissions'])) {
        return array_values(array_intersect(abrin_all_permissions(), array_map('strval', $a['permissions'])));
    }
    return abrin_role_permissions((string)($a['role'] ?? ''));
}

function abrin_require_perm(array $admin, string $perm): void {
    if (((string)($admin['role'] ?? '')) === 'superadmin') {
        return;
    }
    if (!in_array($perm, abrin_admin_permissions($admin), true)) {
        abrin_fail('FORBIDDEN', 'شما دسترسی لازم برای این بخش را ندارید.', 403);
    }
}

function abrin_sanitize_admin(array $a): array {
    return [
        'id' => (int)$a['id'],
        'username' => (string)$a['username'],
        'email' => (string)$a['email'],
        'full_name' => (string)($a['full_name'] ?? 'مدیر کل'),
        'role' => (string)($a['role'] ?? 'superadmin'),
        'is_active' => !empty($a['is_active']),
        'permissions' => abrin_admin_permissions($a),
        'last_login_at' => $a['last_login_at'] ?? null,
        'created_at' => $a['created_at'] ?? null,
    ];
}

function abrin_create_user_session_in(array &$db, int $userId, string $now): array {
    $token = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(32));
    $db['user_sessions'] = array_values(array_filter(
        $db['user_sessions'],
        static fn(array $s): bool => (string)($s['expires_at'] ?? '') > $now
    ));
    $db['user_sessions'][] = [
        'id' => abrin_next_id($db, 'user_sessions'),
        'user_id' => $userId,
        'token_hash' => hash('sha256', $token),
        'csrf_token' => $csrf,
        'ip_address' => abrin_ip(),
        'user_agent' => substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400),
        'expires_at' => abrin_add_days(14),
        'created_at' => $now,
    ];
    $ui = abrin_index_by_id($db['users'], $userId);
    if ($ui >= 0) {
        $db['users'][$ui]['last_login_at'] = $now;
    }
    return ['token' => $token, 'csrf' => $csrf];
}

function abrin_create_admin_session_in(array &$db, int $adminId, string $now): array {
    $token = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(32));
    $db['admin_sessions'] = array_values(array_filter(
        $db['admin_sessions'],
        static fn(array $s): bool => (string)($s['expires_at'] ?? '') > $now
    ));
    $db['admin_sessions'][] = [
        'id' => abrin_next_id($db, 'admin_sessions'),
        'admin_id' => $adminId,
        'token_hash' => hash('sha256', $token),
        'csrf_token' => $csrf,
        'ip_address' => abrin_ip(),
        'user_agent' => substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400),
        'expires_at' => abrin_add_days(3),
        'created_at' => $now,
    ];
    $ai = abrin_index_by_id($db['admin_users'], $adminId);
    if ($ai >= 0) {
        $db['admin_users'][$ai]['last_login_at'] = $now;
    }
    return ['token' => $token, 'csrf' => $csrf];
}

function abrin_find_user_session(array $db): ?array {
    $token = (string)($_COOKIE['abrin_user_sid'] ?? '');
    if ($token === '') {
        return null;
    }
    $hash = hash('sha256', $token);
    $now = abrin_now();
    foreach ($db['user_sessions'] as $s) {
        if ((string)($s['token_hash'] ?? '') === $hash && (string)($s['expires_at'] ?? '') > $now) {
            $ui = abrin_index_by_id($db['users'], (int)$s['user_id']);
            if ($ui >= 0) {
                $row = $db['users'][$ui];
                $row['sid'] = (int)$s['id'];
                $row['csrf_token'] = (string)$s['csrf_token'];
                return $row;
            }
        }
    }
    return null;
}

function abrin_find_admin_session(array $db): ?array {
    $token = (string)($_COOKIE['abrin_admin_sid'] ?? '');
    if ($token === '') {
        return null;
    }
    $hash = hash('sha256', $token);
    $now = abrin_now();
    foreach ($db['admin_sessions'] as $s) {
        if ((string)($s['token_hash'] ?? '') === $hash && (string)($s['expires_at'] ?? '') > $now) {
            $ai = abrin_index_by_id($db['admin_users'], (int)$s['admin_id']);
            if ($ai >= 0 && !empty($db['admin_users'][$ai]['is_active'])) {
                $row = $db['admin_users'][$ai];
                $row['sid'] = (int)$s['id'];
                $row['csrf_token'] = (string)$s['csrf_token'];
                return $row;
            }
        }
    }
    return null;
}

function abrin_current_user(): ?array {
    return abrin_find_user_session(abrin_read());
}

function abrin_current_admin(): ?array {
    return abrin_find_admin_session(abrin_read());
}

function abrin_require_user(): array {
    $u = abrin_current_user();
    if ($u === null) {
        abrin_fail('UNAUTHENTICATED', 'لطفاً ابتدا وارد حساب کاربری شوید.', 401);
    }
    if (!empty($u['is_banned'])) {
        abrin_fail('BANNED', (string)($u['ban_reason'] ?: 'حساب شما مسدود است.'), 403);
    }
    $m = (string)($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if (!in_array($m, ['GET', 'HEAD', 'OPTIONS'], true)) {
        if (!hash_equals((string)$u['csrf_token'], abrin_header('X-CSRF-Token'))) {
            abrin_fail('CSRF_INVALID', 'نشست امنیتی نامعتبر است. صفحه را رفرش کنید.', 403);
        }
    }
    return $u;
}

function abrin_require_admin(): array {
    $a = abrin_current_admin();
    if ($a === null) {
        abrin_fail('ADMIN_UNAUTHENTICATED', 'ورود مدیر الزامی است.', 401);
    }
    $m = (string)($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if (!in_array($m, ['GET', 'HEAD', 'OPTIONS'], true)) {
        if (!hash_equals((string)$a['csrf_token'], abrin_header('X-CSRF-Token'))) {
            abrin_fail('CSRF_INVALID', 'توکن امنیتی نامعتبر است.', 403);
        }
    }
    return $a;
}

function abrin_audit_add(array &$db, ?array $admin, string $action, string $targetType, string $targetId, string $details = ''): void {
    $db['audit_logs'][] = [
        'id' => abrin_next_id($db, 'audit_logs'),
        'admin_id' => $admin !== null ? (int)($admin['id'] ?? 0) : null,
        'admin_username' => $admin !== null ? (string)($admin['username'] ?? '') : '',
        'action' => $action,
        'target_type' => $targetType,
        'target_id' => $targetId,
        'details' => $details,
        'ip_address' => abrin_ip(),
        'created_at' => abrin_now(),
    ];
    if (count($db['audit_logs']) > 1000) {
        $db['audit_logs'] = array_slice($db['audit_logs'], -1000);
    }
}

// ── Website Visitor Analytics (Self-hosted, privacy-safe, no third party) ──
define('ABRIN_VISIT_MAX', 20000);

function abrin_visit_is_bot(string $ua): bool {
    if (trim($ua) === '' || abrin_str_len($ua) < 12) {
        return true;
    }
    return (bool)preg_match('/bot|crawl|spider|slurp|bingpreview|yandex|baidu|duckduck|sogou|facebookexternalhit|semrush|ahrefs|mj12|petalbot|dotbot|headless|python-requests|python-urllib|curl\/|wget|axios|node-fetch|postman|okhttp|libwww|httpclient|java\/|go-http|favicon|monitor|uptime|pingdom|gtmetrix|lighthouse|preview/i', $ua);
}

function abrin_visit_device_info(string $ua): array {
    $device = 'desktop';
    if (preg_match('/iPad|Tablet|PlayBook|Silk/i', $ua)) {
        $device = 'tablet';
    } elseif (preg_match('/Mobi|Android|iPhone|iPod|Opera Mini|IEMobile|BlackBerry|Windows Phone/i', $ua)) {
        $device = 'mobile';
    }
    $browser = 'سایر';
    if (stripos($ua, 'edg/') !== false) {
        $browser = 'Edge';
    } elseif (stripos($ua, 'opr/') !== false || stripos($ua, 'opera') !== false) {
        $browser = 'Opera';
    } elseif (stripos($ua, 'chrome') !== false) {
        $browser = 'Chrome';
    } elseif (stripos($ua, 'firefox') !== false) {
        $browser = 'Firefox';
    } elseif (stripos($ua, 'safari') !== false) {
        $browser = 'Safari';
    }
    $os = 'سایر';
    if (preg_match('/Android/i', $ua)) {
        $os = 'Android';
    } elseif (preg_match('/iPhone|iPad|iPod|iOS/i', $ua)) {
        $os = 'iOS';
    } elseif (preg_match('/Windows/i', $ua)) {
        $os = 'Windows';
    } elseif (preg_match('/Mac OS X|Macintosh/i', $ua)) {
        $os = 'macOS';
    } elseif (preg_match('/Linux|X11/i', $ua)) {
        $os = 'Linux';
    }
    return ['device' => $device, 'browser' => $browser, 'os' => $os];
}

function abrin_visit_referrer_info(string $ref): array {
    $ref = trim($ref);
    if ($ref === '') {
        return ['referrer' => '', 'source' => 'ورود مستقیم', 'medium' => 'direct'];
    }
    $parts = @parse_url($ref);
    $host = is_array($parts) && !empty($parts['host']) ? strtolower((string)$parts['host']) : strtolower((string)preg_replace('#^https?://#', '', $ref));
    $host = (string)preg_replace('/^www\./', '', trim($host, '/'));
    if ($host === '') {
        return ['referrer' => '', 'source' => 'ورود مستقیم', 'medium' => 'direct'];
    }
    $ownHost = strtolower((string)parse_url(abrin_origin(), PHP_URL_HOST));
    $ownHost = (string)preg_replace('/^www\./', '', $ownHost);
    if ($host === $ownHost || str_ends_with($host, '.' . $ownHost)) {
        return ['referrer' => $host, 'source' => 'داخل سایت', 'medium' => 'internal'];
    }
    $search = [
        'google.' => 'گوگل', 'bing.com' => 'Bing', 'duckduckgo' => 'DuckDuckGo', 'yandex' => 'یاندکس',
        'yahoo.com' => 'Yahoo', 'ecosia' => 'Ecosia', 'startpage' => 'Startpage', 'ask.com' => 'Ask',
    ];
    foreach ($search as $needle => $name) {
        if (str_contains($host, $needle)) {
            return ['referrer' => $host, 'source' => 'جستجوی ' . $name, 'medium' => 'organic_search'];
        }
    }
    $social = [
        'instagram.com' => 'اینستاگرام', 'l.instagram.com' => 'اینستاگرام', 't.me' => 'تلگرام', 'telegram.me' => 'تلگرام',
        'tdesktop' => 'تلگرام', 'aparat.com' => 'آپارات', 'youtube.com' => 'یوتیوب', 'youtu.be' => 'یوتیوب',
        'twitter.com' => 'توییتر (X)', 'x.com' => 'توییتر (X)', 't.co' => 'توییتر (X)', 'facebook.com' => 'فیسبوک',
        'fb.com' => 'فیسبوک', 'linkedin.com' => 'لینکدین', 'pinterest' => 'پینترست', 'whatsapp' => 'واتساپ',
        'wa.me' => 'واتساپ', 'reddit' => 'ردیت', 'virgool.io' => 'ویرگول', 'neshan' => 'نشان',
    ];
    foreach ($social as $needle => $name) {
        if (str_contains($host, $needle)) {
            return ['referrer' => $host, 'source' => 'شبکه اجتماعی: ' . $name, 'medium' => 'social'];
        }
    }
    return ['referrer' => $host, 'source' => 'سایت دیگر (' . $host . ')', 'medium' => 'referral'];
}

/**
 * Records one page view (and optional dwell-time update) into visit_events.
 * Bots, API/admin paths and asset requests are filtered out. Cookie `abrin_vsid`
 * is a random 16-hex visitor id (stored hashed; no raw IP is ever saved).
 */
function abrin_visit_track(array $body): array {
    $ua = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 300);
    if (abrin_visit_is_bot($ua)) {
        return ['ok' => false, 'bot' => true];
    }
    $rawPath = (string)($body['path'] ?? '');
    $path = $rawPath !== '' ? (string)parse_url($rawPath, PHP_URL_PATH) : (string)parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
    if ($path === '' || $path === null) {
        $path = '/';
    }
    $path = substr($path, 0, 160);
    if (preg_match('#^/(api|admin)(/|$)#', $path) || preg_match('/\.(js|css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|map|xml|txt|mp4|webm|mp3|json|zip|pdf)$/i', $path)) {
        return ['ok' => false, 'skipped' => true];
    }
    // Dwell-time update for an existing pageview row
    $dwellMs = 0;
    if (!empty($body['dwell_ms']) && !empty($body['vid'])) {
        $dwellMs = max(0, min(3600000, (int)$body['dwell_ms']));
        $vid = preg_match('/^[a-f0-9]{16}$/', (string)$body['vid']) ? (string)$body['vid'] : '';
        if ($vid !== '') {
            $updated = abrin_tx(static function (array &$db) use ($vid, $dwellMs): bool {
                for ($i = count($db['visit_events']) - 1; $i >= max(0, count($db['visit_events']) - 400); $i--) {
                    if ((string)($db['visit_events'][$i]['token'] ?? '') === $vid) {
                        if ((int)($db['visit_events'][$i]['dwell_ms'] ?? 0) <= 0) {
                            $db['visit_events'][$i]['dwell_ms'] = $dwellMs;
                            return true;
                        }
                        return false;
                    }
                }
                return false;
            });
            return ['ok' => $updated];
        }
        return ['ok' => false];
    }

    $vsid = (string)($_COOKIE['abrin_vsid'] ?? '');
    $isNewVisitor = !preg_match('/^[a-f0-9]{16}$/', $vsid);
    if ($isNewVisitor) {
        $vsid = bin2hex(random_bytes(8));
    }
    abrin_set_cookie('abrin_vsid', $vsid, 365 * 86400);
    $visitorHash = substr(hash('sha256', $vsid . '|abrin-visitor-pepper-v1'), 0, 24);

    $ref = trim((string)($body['ref'] ?? ($_SERVER['HTTP_REFERER'] ?? '')));
    $refInfo = abrin_visit_referrer_info($ref);
    $dev = abrin_visit_device_info($ua);
    $lang = strtolower(trim(explode(',', (string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? ''))[0]));
    $lang = preg_match('/^[a-z]{2}(-[a-z]{2})?$/i', $lang) ? $lang : '';
    $country = strtoupper(substr((string)($_SERVER['HTTP_CF_IPCOUNTRY'] ?? ($_SERVER['HTTP_X_COUNTRY_CODE'] ?? '')), 0, 2));
    $utm = function (string $key) use ($body, $ref): string {
        $val = trim((string)($body[$key] ?? ''));
        if ($val === '' && $ref !== '') {
            $q = @parse_url($ref, PHP_URL_QUERY);
            if (is_string($q) && $q !== '') {
                parse_str($q, $params);
                $val = trim((string)($params[$key] ?? ''));
            }
        }
        return substr($val, 0, 80);
    };

    $token = bin2hex(random_bytes(8));
    abrin_tx(static function (array &$db) use ($token, $visitorHash, $isNewVisitor, $path, $refInfo, $ref, $dev, $ua, $lang, $country, $utm, $now): void {
        $user = abrin_find_user_session($db);
        $db['visit_events'][] = [
            'id' => abrin_next_id($db, 'visit_events'),
            'token' => $token,
            'visitor_hash' => $visitorHash,
            'is_new_visitor' => $isNewVisitor ? 1 : 0,
            'user_id' => $user !== null ? (int)$user['id'] : null,
            'path' => $path,
            'referrer' => substr((string)$refInfo['referrer'], 0, 160),
            'source' => (string)$refInfo['source'],
            'medium' => (string)$refInfo['medium'],
            'utm_source' => $utm('utm_source'),
            'utm_medium' => $utm('utm_medium'),
            'utm_campaign' => $utm('utm_campaign'),
            'device' => $dev['device'],
            'browser' => $dev['browser'],
            'os' => $dev['os'],
            'language' => $lang,
            'country' => $country,
            'user_agent' => $ua,
            'dwell_ms' => 0,
            'created_at' => $now,
        ];
        if (count($db['visit_events']) > ABRIN_VISIT_MAX) {
            $db['visit_events'] = array_slice($db['visit_events'], -12000);
        }
    });
    return ['ok' => true, 'vid' => $token];
}
