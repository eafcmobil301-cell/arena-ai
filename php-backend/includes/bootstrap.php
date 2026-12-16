<?php
declare(strict_types=1);

define('ABRIN_ROOT', dirname(__DIR__));
define('ABRIN_CONFIG_PATH', ABRIN_ROOT . '/config.php');
define('ABRIN_STORAGE', ABRIN_ROOT . '/_storage');
define('ABRIN_UPLOADS', ABRIN_STORAGE . '/uploads');

if (!is_dir(ABRIN_UPLOADS)) {
    @mkdir(ABRIN_UPLOADS, 0750, true);
}

function abrin_config(): array {
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    if (!file_exists(ABRIN_CONFIG_PATH)) {
        http_response_code(503);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => 'NOT_INSTALLED', 'message' => 'سایت هنوز نصب نشده است. لطفاً /setup.php را باز کنید.'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $cfg = require ABRIN_CONFIG_PATH;
    return $cfg;
}

function abrin_db(): PDO {
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    $cfg = abrin_config();
    $driver = $cfg['db_driver'] ?? 'sqlite';
    $opts = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ];
    if ($driver === 'mysql') {
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            $cfg['db_host'] ?? '127.0.0.1',
            (int)($cfg['db_port'] ?? 3306),
            $cfg['db_name'] ?? ''
        );
        $pdo = new PDO($dsn, $cfg['db_user'] ?? '', $cfg['db_pass'] ?? '', $opts);
        $pdo->exec("SET time_zone = '+00:00'");
    } else {
        $path = $cfg['sqlite_path'] ?? (ABRIN_STORAGE . '/abrin.sqlite');
        $pdo = new PDO('sqlite:' . $path, null, null, $opts);
        $pdo->exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    }
    return $pdo;
}

function abrin_is_mysql(): bool {
    return (abrin_config()['db_driver'] ?? 'sqlite') === 'mysql';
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
    if ($parsed !== null) return $parsed;
    $raw = file_get_contents('php://input') ?: '';
    $d = json_decode($raw, true);
    $parsed = is_array($d) ? $d : [];
    return $parsed;
}

function abrin_is_https(): bool {
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') return true;
    if (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') return true;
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

function abrin_valid_iran_national_code(string $raw): bool {
    $code = preg_replace('/\D/', '', abrin_ascii_digits($raw));
    if (!preg_match('/^\d{10}$/', $code) || preg_match('/^(\d)\1{9}$/', $code)) return false;
    $sum = 0;
    for ($i = 0; $i < 9; $i++) $sum += ((int)$code[$i]) * (10 - $i);
    $rem = $sum % 11;
    $check = (int)$code[9];
    return $rem < 2 ? $check === $rem : $check === 11 - $rem;
}

function abrin_valid_iran_mobile(string $raw): bool {
    $m = preg_replace('/\D/', '', abrin_ascii_digits($raw));
    return (bool)preg_match('/^09\d{9}$/', $m);
}

function abrin_uuid(): string {
    $b = random_bytes(16);
    $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
    $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}

function abrin_code(string $prefix): string {
    return $prefix . '-' . random_int(100000, 999999);
}

function abrin_ip(): string {
    return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 64);
}

function abrin_header(string $name): string {
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    return (string)($_SERVER[$key] ?? '');
}

function abrin_settings(): array {
    $rows = abrin_db()->query('SELECT `key`, `value` FROM `settings`')->fetchAll();
    $map = [];
    foreach ($rows as $r) $map[$r['key']] = (string)$r['value'];
    return $map;
}

function abrin_public_settings(): array {
    $all = abrin_settings();
    $keys = [
        'brand_name','brand_name_en','domain','tagline','seo_title','seo_description','seo_keywords',
        'announcement_enabled','announcement_text','maintenance_mode',
        'support_telegram','support_whatsapp','support_phone','support_email','support_hours',
        'discount_3m','discount_6m','discount_12m','min_deposit','max_deposit','google_demo_enabled',
    ];
    $out = [];
    foreach ($keys as $k) $out[$k] = $all[$k] ?? '';
    $out['google_configured'] = !empty($all['google_client_id']) && !empty($all['google_client_secret']);
    return $out;
}

function abrin_save_upload(string $field, ?int $ownerUserId, string $category): ?string {
    if (empty($_FILES[$field]) || $_FILES[$field]['error'] === UPLOAD_ERR_NO_FILE) return null;
    $f = $_FILES[$field];
    if ($f['error'] !== UPLOAD_ERR_OK) abrin_json(['error' => 'UPLOAD_ERROR', 'message' => 'خطا در بارگذاری فایل.'], 400);
    if ($f['size'] > 5 * 1024 * 1024) abrin_json(['error' => 'FILE_TOO_LARGE', 'message' => 'حداکثر حجم فایل ۵ مگابایت است.'], 400);

    $head = file_get_contents($f['tmp_name'], false, null, 0, 16) ?: '';
    $mime = null; $ext = null;
    if (str_starts_with($head, "\xFF\xD8\xFF")) { $mime = 'image/jpeg'; $ext = '.jpg'; }
    elseif (str_starts_with($head, "\x89PNG\r\n\x1A\n")) { $mime = 'image/png'; $ext = '.png'; }
    elseif (substr($head, 0, 4) === 'RIFF' && substr($head, 8, 4) === 'WEBP') { $mime = 'image/webp'; $ext = '.webp'; }
    elseif (str_starts_with($head, '%PDF')) { $mime = 'application/pdf'; $ext = '.pdf'; }
    if (!$mime) abrin_json(['error' => 'INVALID_FILE', 'message' => 'فقط فرمت‌های JPG، PNG، WebP یا PDF مجاز هستند.'], 400);

    $id = abrin_uuid();
    $stored = $id . $ext;
    if (!move_uploaded_file($f['tmp_name'], ABRIN_UPLOADS . '/' . $stored)) {
        abrin_json(['error' => 'SAVE_FAILED', 'message' => 'ذخیره فایل روی سرور انجام نشد.'], 500);
    }
    $orig = preg_replace('/[^a-zA-Z0-9._\-\x{0600}-\x{06FF}]/u', '_', (string)($f['name'] ?? 'file'));
    $stmt = abrin_db()->prepare(
        'INSERT INTO stored_files (id, owner_user_id, category, original_name, stored_name, mime_type, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->execute([$id, $ownerUserId, $category, mb_substr($orig, 0, 180), $stored, $mime, (int)$f['size'], abrin_now()]);
    return $id;
}

function abrin_sanitize_user(?array $u): ?array {
    if (!$u) return null;
    return [
        'id' => (int)$u['id'],
        'email' => (string)$u['email'],
        'display_name' => (string)$u['display_name'],
        'avatar_url' => (string)$u['avatar_url'],
        'profile_completed' => (bool)$u['profile_completed'],
        'wallet_balance' => (int)$u['wallet_balance'],
        'kyc_status' => (string)$u['kyc_status'],
        'is_banned' => (bool)$u['is_banned'],
        'ban_reason' => (string)($u['ban_reason'] ?? ''),
        'has_google' => !empty($u['google_id']),
        'last_login_at' => $u['last_login_at'] ?? null,
        'created_at' => $u['created_at'] ?? null,
    ];
}

function abrin_create_user_session(int $userId): string {
    $token = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(32));
    $now = abrin_now();
    $db = abrin_db();
    $db->prepare(
        'INSERT INTO user_sessions (user_id, token_hash, csrf_token, ip_address, user_agent, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    )->execute([$userId, hash('sha256', $token), $csrf, abrin_ip(), substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400), abrin_add_days(14), $now]);
    $db->prepare('UPDATE users SET last_login_at = ? WHERE id = ?')->execute([$now, $userId]);
    abrin_set_cookie('abrin_user_sid', $token, 14 * 86400);
    return $csrf;
}

function abrin_create_admin_session(int $adminId): string {
    $token = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(32));
    $now = abrin_now();
    $db = abrin_db();
    $db->prepare(
        'INSERT INTO admin_sessions (admin_id, token_hash, csrf_token, ip_address, user_agent, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    )->execute([$adminId, hash('sha256', $token), $csrf, abrin_ip(), substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400), abrin_add_days(3), $now]);
    $db->prepare('UPDATE admin_users SET last_login_at = ? WHERE id = ?')->execute([$now, $adminId]);
    abrin_set_cookie('abrin_admin_sid', $token, 3 * 86400);
    return $csrf;
}

function abrin_current_user(): ?array {
    $token = $_COOKIE['abrin_user_sid'] ?? '';
    if (!$token) return null;
    $stmt = abrin_db()->prepare(
        'SELECT s.id AS sid, s.csrf_token, u.* FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'
    );
    $stmt->execute([hash('sha256', $token), abrin_now()]);
    $row = $stmt->fetch();
    return $row ?: null;
}

function abrin_current_admin(): ?array {
    $token = $_COOKIE['abrin_admin_sid'] ?? '';
    if (!$token) return null;
    $stmt = abrin_db()->prepare(
        'SELECT s.id AS sid, s.csrf_token, a.id, a.username, a.email, a.full_name, a.role, a.is_active
         FROM admin_sessions s JOIN admin_users a ON a.id = s.admin_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND a.is_active = 1'
    );
    $stmt->execute([hash('sha256', $token), abrin_now()]);
    $row = $stmt->fetch();
    return $row ?: null;
}

function abrin_require_user(): array {
    $u = abrin_current_user();
    if (!$u) abrin_json(['error' => 'UNAUTHENTICATED', 'message' => 'لطفاً ابتدا وارد حساب کاربری شوید.'], 401);
    if (!empty($u['is_banned'])) abrin_json(['error' => 'BANNED', 'message' => $u['ban_reason'] ?: 'حساب شما مسدود است.'], 403);
    $m = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($m, ['GET', 'HEAD', 'OPTIONS'], true)) {
        if (!hash_equals((string)$u['csrf_token'], abrin_header('X-CSRF-Token'))) {
            abrin_json(['error' => 'CSRF_INVALID', 'message' => 'نشست امنیتی نامعتبر است. صفحه را رفرش کنید.'], 403);
        }
    }
    return $u;
}

function abrin_require_admin(): array {
    $a = abrin_current_admin();
    if (!$a) abrin_json(['error' => 'ADMIN_UNAUTHENTICATED', 'message' => 'ورود مدیر الزامی است.'], 401);
    $m = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($m, ['GET', 'HEAD', 'OPTIONS'], true)) {
        if (!hash_equals((string)$a['csrf_token'], abrin_header('X-CSRF-Token'))) {
            abrin_json(['error' => 'CSRF_INVALID', 'message' => 'توکن امنیتی نامعتبر است.'], 403);
        }
    }
    return $a;
}

function abrin_audit(?array $admin, string $action, string $targetType, string $targetId, string $details = ''): void {
    abrin_db()->prepare(
        'INSERT INTO audit_logs (admin_id, admin_username, action, target_type, target_id, details, ip_address, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([$admin['id'] ?? null, $admin['username'] ?? '', $action, $targetType, $targetId, $details, abrin_ip(), abrin_now()]);
}

function abrin_origin(): string {
    $proto = abrin_is_https() ? 'https' : 'http';
    return $proto . '://' . ($_SERVER['HTTP_HOST'] ?? 'unlimited313.site');
}
