<?php
declare(strict_types=1);

require_once __DIR__ . '/fastlane.php';

const SIMORGH_SESSION_COOKIE = 'simorgh_session';
const SIMORGH_ADMIN_COOKIE = 'simorgh_admin';
const SIMORGH_USAGE_WINDOW = 43200;
const SIMORGH_AGENT_HEARTBEAT_TTL = 45;
const SIMORGH_REQUEST_LEASE_SECONDS = 180;
const SIMORGH_REQUEST_MAX_ATTEMPTS = 3;
const SIMORGH_COMMAND_LEASE_SECONDS = 180;

function simorgh_model_catalog(): array
{
    return [
        'simorgh-1' => [
            'id' => 'simorgh-1',
            'name' => 'سیمرغ ۱',
            'subtitle' => 'گفت‌وگوهای ساده و سریع',
            'description' => 'پاسخ‌های روزمره، ایده‌پردازی و کارهای سبک',
            'limit' => 18,
            'badge' => 'آزاد',
            'tier' => 'free',
        ],
        'simorgh-1-pro' => [
            'id' => 'simorgh-1-pro',
            'name' => 'سیمرغ ۱ Pro',
            'subtitle' => 'کارهای سخت و پیچیده',
            'description' => 'تحلیل عمیق‌تر، برنامه‌ریزی و کارهای چندمرحله‌ای',
            'limit' => 10,
            'badge' => 'حرفه‌ای',
            'tier' => 'pro',
        ],
        'simorgh-1-pro-max' => [
            'id' => 'simorgh-1-pro-max',
            'name' => 'سیمرغ ۱ Pro Max',
            'subtitle' => 'همه‌کارهٔ سیمرغ',
            'description' => 'بالاترین ظرفیت برای پروژه‌های بزرگ و پیچیده',
            'limit' => 60,
            'badge' => 'اشتراک',
            'tier' => 'pro_max',
        ],
    ];
}

function simorgh_store_defaults(string $name): array
{
    $defaults = [
        'identity' => ['users' => [], 'sessions' => [], 'usage' => [], 'login_attempts' => [], 'tickets' => []],
        'chat' => ['conversations' => [], 'messages' => []],
        'agents' => ['agents' => [], 'commands' => [], 'meetings' => [], 'revoked_agents' => []],
        'admin' => [
            'sessions' => [],
            'settings' => [
                'limits' => ['simorgh-1' => 18, 'simorgh-1-pro' => 10, 'simorgh-1-pro-max' => 60],
                'plans' => [
                    'pro_max' => ['name' => 'سیمرغ ۱ Pro Max', 'price' => 0, 'days' => 30],
                ],
                'subscriptions_enabled' => false,
                'payment_card' => '',
                'payment_card_holder' => '',
                'google_client_id' => '',
                'content_autopilot' => false,
                'content_autopilot_last' => '',
                'gofile_token' => '',
                'gofile_folder_id' => '',
                'gofile_guest_token' => '',
            ],
            'audit' => [],
        ],
        'billing' => ['subscriptions' => [], 'receipts' => []],
        'content' => ['items' => [], 'notifications' => []],
        'studio' => ['apps' => [], 'portfolios' => []],
    ];
    return $defaults[$name] ?? [];
}

function simorgh_store_path(string $name): string
{
    if (!in_array($name, ['identity', 'chat', 'agents', 'admin', 'billing', 'content', 'studio'], true)) {
        throw new InvalidArgumentException('Unknown store');
    }
    return arta_data_dir() . '/simorgh-' . $name . '.json';
}

function simorgh_normalize_store(string $name, array $store): array
{
    $defaults = simorgh_store_defaults($name);
    foreach ($defaults as $key => $value) {
        if (!array_key_exists($key, $store)) {
            $store[$key] = $value;
        }
        if (is_array($value) && !is_array($store[$key])) {
            $store[$key] = $value;
        }
    }
    if ($name === 'admin') {
        if (!is_array($store['settings'] ?? null)) {
            $store['settings'] = [];
        }
        foreach (simorgh_store_defaults('admin')['settings'] as $key => $value) {
            if (!array_key_exists($key, $store['settings'])) {
                $store['settings'][$key] = $value;
            }
        }
        $store['settings']['limits'] = array_merge(
            simorgh_store_defaults('admin')['settings']['limits'],
            is_array($store['settings']['limits'] ?? null) ? $store['settings']['limits'] : []
        );
    }
    return $store;
}

function simorgh_store_read(string $name): array
{
    $path = simorgh_store_path($name);
    $handle = @fopen($path, 'c+');
    if (!$handle) {
        return simorgh_store_defaults($name);
    }
    try {
        @flock($handle, LOCK_SH);
        $raw = stream_get_contents($handle);
        $decoded = $raw ? json_decode($raw, true) : [];
        return simorgh_normalize_store($name, is_array($decoded) ? $decoded : []);
    } finally {
        @flock($handle, LOCK_UN);
        fclose($handle);
    }
}

function simorgh_store_mutate(string $name, callable $callback)
{
    $path = simorgh_store_path($name);
    $handle = @fopen($path, 'c+');
    if (!$handle) {
        throw new RuntimeException('ذخیره‌سازی سیمرغ در دسترس نیست.');
    }
    try {
        if (!@flock($handle, LOCK_EX)) {
            throw new RuntimeException('قفل ذخیره‌سازی سیمرغ در دسترس نیست.');
        }
        $raw = stream_get_contents($handle);
        $decoded = $raw ? json_decode($raw, true) : [];
        $store = simorgh_normalize_store($name, is_array($decoded) ? $decoded : []);
        $result = $callback($store);
        $encoded = json_encode($store, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
        rewind($handle);
        ftruncate($handle, 0);
        fwrite($handle, $encoded === false ? '{}' : $encoded);
        fflush($handle);
        return $result;
    } finally {
        @flock($handle, LOCK_UN);
        fclose($handle);
    }
}

function simorgh_settings(): array
{
    $store = simorgh_store_read('admin');
    return $store['settings'];
}

function simorgh_worker_brain_path(): string
{
    return arta_data_dir() . '/worker-brain.json';
}

function simorgh_worker_brain_config(): array
{
    $path = simorgh_worker_brain_path();
    $data = is_file($path) ? json_decode((string) file_get_contents($path), true) : [];
    return is_array($data) ? $data : [];
}

function simorgh_worker_brain_public(): array
{
    $config = simorgh_worker_brain_config();
    return [
        'provider' => (string) ($config['provider'] ?? 'openrouter'),
        'base_url' => (string) ($config['base_url'] ?? 'https://openrouter.ai/api/v1/chat/completions'),
        'model' => (string) ($config['model'] ?? 'openai/gpt-4o-mini'),
        'model_pro' => (string) ($config['model_pro'] ?? ($config['model'] ?? 'openai/gpt-4o-mini')),
        'model_pro_max' => (string) ($config['model_pro_max'] ?? ($config['model'] ?? 'openai/gpt-4o-mini')),
        'allow_without_key' => !empty($config['allow_without_key']),
        'api_key_configured' => trim((string) ($config['api_key'] ?? '')) !== '',
        'updated_at' => (string) ($config['updated_at'] ?? ''),
    ];
}

function simorgh_worker_brain_update(array $input): array
{
    $current = simorgh_worker_brain_config();
    $provider = trim((string) ($input['provider'] ?? $current['provider'] ?? 'openrouter'));
    if (!in_array($provider, ['openrouter', 'openai', 'compatible'], true)) {
        $provider = 'compatible';
    }
    $baseUrl = trim((string) ($input['base_url'] ?? $current['base_url'] ?? 'https://openrouter.ai/api/v1/chat/completions'));
    if ($baseUrl === '' || !preg_match('#^https://#i', $baseUrl)) {
        arta_error('نشانی Brain باید با HTTPS شروع شود.', 422);
    }
    $model = trim((string) ($input['model'] ?? $current['model'] ?? 'openai/gpt-4o-mini'));
    $modelPro = trim((string) ($input['model_pro'] ?? $current['model_pro'] ?? $model));
    $modelProMax = trim((string) ($input['model_pro_max'] ?? $current['model_pro_max'] ?? $modelPro));
    if ($model === '' || $modelPro === '' || $modelProMax === '') {
        arta_error('نام مدل‌های Worker را کامل کن.', 422);
    }
    $apiKey = trim((string) ($input['api_key'] ?? ''));
    if ($apiKey !== '') {
        $current['api_key'] = $apiKey;
    }
    if (!empty($input['clear_api_key'])) {
        unset($current['api_key']);
    }
    $current['provider'] = $provider;
    $current['base_url'] = $baseUrl;
    $current['model'] = $model;
    $current['model_pro'] = $modelPro;
    $current['model_pro_max'] = $modelProMax;
    $current['allow_without_key'] = !empty($input['allow_without_key']);
    $current['updated_at'] = arta_now();
    $encoded = json_encode($current, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if ($encoded === false || @file_put_contents(simorgh_worker_brain_path(), $encoded, LOCK_EX) === false) {
        arta_error('ذخیرهٔ تنظیمات Brain ممکن نشد.', 500);
    }
    @chmod(simorgh_worker_brain_path(), 0600);
    simorgh_admin_audit('worker_brain_settings', [
        'provider' => $provider,
        'base_url' => $baseUrl,
        'model' => $model,
        'api_key_updated' => $apiKey !== '',
        'api_key_configured' => trim((string) ($current['api_key'] ?? '')) !== '',
    ]);
    return simorgh_worker_brain_public();
}

function simorgh_set_cookie(string $name, string $value, int $expires): void
{
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    setcookie($name, $value, [
        'expires' => $expires,
        'path' => ARTA_PUBLIC_BASE,
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function simorgh_public_user(array $user): array
{
    unset($user['password_hash'], $user['google_sub']);
    $user['usage'] = [];
    foreach (simorgh_model_catalog() as $modelId => $model) {
        $user['usage'][$modelId] = simorgh_usage_snapshot((string) $user['id'], $modelId);
    }
    return $user;
}

function simorgh_create_session(string $userId): array
{
    $token = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(24));
    $now = time();
    $record = [
        'user_id' => $userId,
        'csrf' => $csrf,
        'created_at' => $now,
        'expires_at' => $now + 2592000,
        'last_seen' => $now,
    ];
    simorgh_store_mutate('identity', function (array &$store) use ($token, $record): void {
        $store['sessions'][hash('sha256', $token)] = $record;
        foreach ($store['sessions'] as $key => $session) {
            if ((int) ($session['expires_at'] ?? 0) < time()) {
                unset($store['sessions'][$key]);
            }
        }
    });
    simorgh_set_cookie(SIMORGH_SESSION_COOKIE, $token, $record['expires_at']);
    return ['csrf' => $csrf, 'expires_at' => $record['expires_at']];
}

function simorgh_auth_context(): ?array
{
    // Do not keep credential state in function-static variables. Production PHP
    // normally resets them per request, but long-running development runtimes
    // may not; re-evaluating also keeps logout/blocking changes immediate.
    $token = (string) ($_COOKIE[SIMORGH_SESSION_COOKIE] ?? '');
    if ($token === '' || strlen($token) > 200) {
        return null;
    }
    $key = hash('sha256', $token);
    $context = simorgh_store_mutate('identity', function (array &$store) use ($key) {
        $session = $store['sessions'][$key] ?? null;
        if (!$session || (int) ($session['expires_at'] ?? 0) < time()) {
            unset($store['sessions'][$key]);
            return null;
        }
        $user = $store['users'][$session['user_id']] ?? null;
        if (!$user) {
            unset($store['sessions'][$key]);
            return null;
        }
        $session['last_seen'] = time();
        $store['sessions'][$key] = $session;
        $user['last_seen'] = arta_now();
        $store['users'][$user['id']] = $user;
        return ['user' => $user, 'session' => $session, 'session_key' => $key];
    });
    return $context;
}

function simorgh_current_user(): ?array
{
    $context = simorgh_auth_context();
    return $context['user'] ?? null;
}

function simorgh_require_user(): array
{
    $context = simorgh_auth_context();
    if (!$context) {
        arta_error('برای استفاده از سیمرغ وارد شو.', 401);
    }
    $user = $context['user'];
    if (($user['status'] ?? 'active') === 'blocked') {
        arta_error('دسترسی این حساب مسدود شده است.', 403);
    }
    return $user;
}

function simorgh_require_csrf(): void
{
    $context = simorgh_auth_context();
    if (!$context) {
        arta_error('نشست کاربر معتبر نیست.', 401);
    }
    $token = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if ($token === '' || !hash_equals((string) $context['session']['csrf'], $token)) {
        arta_error('نشست امنیتی منقضی شده؛ صفحه را تازه کن.', 403);
    }
}

function simorgh_logout_user(): void
{
    $token = (string) ($_COOKIE[SIMORGH_SESSION_COOKIE] ?? '');
    if ($token !== '') {
        simorgh_store_mutate('identity', function (array &$store) use ($token): void {
            unset($store['sessions'][hash('sha256', $token)]);
        });
    }
    simorgh_set_cookie(SIMORGH_SESSION_COOKIE, '', time() - 3600);
}

function simorgh_admin_credentials_path(): string
{
    return arta_data_dir() . '/admin-credentials.json';
}

function simorgh_admin_is_configured(): bool
{
    $credentials = simorgh_admin_credentials();
    return $credentials['password_hash'] !== '';
}

function simorgh_admin_setup_code(): string
{
    $path = arta_data_dir() . '/admin-setup-code.txt';
    if (!is_file($path)) {
        $code = strtoupper(bin2hex(random_bytes(12)));
        if (@file_put_contents($path, $code . "\n", LOCK_EX) === false) {
            throw new RuntimeException('ساخت کد راه‌اندازی مدیریت ممکن نشد.');
        }
        @chmod($path, 0600);
    }
    return trim((string) file_get_contents($path));
}

function simorgh_validate_admin_password(string $password): bool
{
    return strlen($password) >= 12
        && strlen($password) <= 200
        && preg_match('/[a-z]/', $password)
        && preg_match('/[A-Z]/', $password)
        && preg_match('/[0-9]/', $password)
        && preg_match('/[^a-zA-Z0-9]/', $password);
}

function simorgh_admin_setup(string $username, string $password, string $setupCode): array
{
    if (simorgh_admin_is_configured()) {
        arta_error('حساب مدیریت قبلاً ساخته شده است.', 409);
    }
    $username = trim($username);
    if (!preg_match('/^[a-zA-Z0-9_.-]{4,64}$/', $username)) {
        arta_error('نام کاربری مدیریت باید ۴ تا ۶۴ نویسهٔ انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.');
    }
    if (!simorgh_validate_admin_password($password)) {
        arta_error('رمز مدیریت باید دست‌کم ۱۲ نویسه و شامل حرف کوچک، حرف بزرگ، عدد و علامت باشد.');
    }
    $expectedCode = simorgh_admin_setup_code();
    if ($expectedCode === '' || !hash_equals($expectedCode, strtoupper(trim($setupCode)))) {
        usleep(350000);
        arta_error('کد راه‌اندازی مدیریت معتبر نیست.', 403);
    }
    $payload = [
        'username' => $username,
        'password_hash' => password_hash($password, PASSWORD_DEFAULT),
        'created_at' => arta_now(),
    ];
    $encoded = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if ($encoded === false || @file_put_contents(simorgh_admin_credentials_path(), $encoded, LOCK_EX) === false) {
        throw new RuntimeException('ذخیرهٔ حساب مدیریت ممکن نشد.');
    }
    @chmod(simorgh_admin_credentials_path(), 0600);
    @unlink(arta_data_dir() . '/admin-setup-code.txt');
    simorgh_admin_audit('admin_setup', ['username' => $username]);
    return $payload;
}

function simorgh_admin_credentials(): array
{
    $path = arta_data_dir() . '/admin-credentials.json';
    $data = is_file($path) ? json_decode((string) file_get_contents($path), true) : [];
    if (!is_array($data)) {
        $data = [];
    }
    $username = (string) ($data['username'] ?? getenv('SIMORGH_ADMIN_USER') ?: 'simorgh-admin');
    $hash = (string) ($data['password_hash'] ?? '');
    $envPassword = (string) (getenv('SIMORGH_ADMIN_PASS') ?: '');
    if ($hash === '' && $envPassword !== '') {
        $hash = password_hash($envPassword, PASSWORD_DEFAULT);
    }
    return ['username' => $username, 'password_hash' => $hash];
}

function simorgh_admin_login(string $username, string $password): array|false
{
    $credentials = simorgh_admin_credentials();
    if ($credentials['password_hash'] === '' || !hash_equals($credentials['username'], $username)) {
        usleep(350000);
        return false;
    }
    if (!password_verify($password, $credentials['password_hash'])) {
        usleep(350000);
        return false;
    }
    $token = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(24));
    $now = time();
    simorgh_store_mutate('admin', function (array &$store) use ($token, $csrf, $now, $username): void {
        $store['sessions'][hash('sha256', $token)] = [
            'username' => $username,
            'csrf' => $csrf,
            'created_at' => $now,
            'expires_at' => $now + 43200,
        ];
        $store['audit'][] = ['at' => arta_now(), 'action' => 'admin_login', 'username' => $username];
        $store['audit'] = array_slice($store['audit'], -500);
    });
    simorgh_set_cookie(SIMORGH_ADMIN_COOKIE, $token, $now + 43200);
    return ['csrf' => $csrf, 'expires_at' => $now + 43200];
}

function simorgh_admin_context(): ?array
{
    // Never reuse an authenticated identity across requests in long-lived
    // runtimes. The Agent-manager credential path must be checked every time.
    $token = (string) ($_COOKIE[SIMORGH_ADMIN_COOKIE] ?? '');
    if ($token !== '') {
        $key = hash('sha256', $token);
        $store = simorgh_store_read('admin');
        $session = $store['sessions'][$key] ?? null;
        if ($session && (int) ($session['expires_at'] ?? 0) >= time()) {
            $cached = [
                'session' => $session,
                'session_key' => $key,
                'auth_type' => (string) ($session['auth_type'] ?? 'password'),
                'agent' => null,
                'via_agent_headers' => false,
            ];
            return $cached;
        }
    }

    // A manager Agent may use the administration API directly with its own
    // Agent identity.  Browser sessions still use the HttpOnly cookie above.
    $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($_SERVER['HTTP_X_SIMORGH_AGENT_ID'] ?? ''));
    $agentToken = simorgh_agent_token_from_request();
    if ($agentId === '' || $agentToken === '' || !simorgh_agent_verify_token($agentId, $agentToken)) {
        return null;
    }
    $agentStore = simorgh_store_read('agents');
    $agent = $agentStore['agents'][$agentId] ?? null;
    if (!$agent || !simorgh_agent_has_admin_access($agent)) {
        return null;
    }
    $cached = [
        'session' => [
            'username' => 'agent:' . $agentId,
            'csrf' => '',
            'expires_at' => time() + 43200,
            'agent_id' => $agentId,
        ],
        'session_key' => '',
        'auth_type' => 'agent',
        'agent' => simorgh_agent_public_record($agent),
        'via_agent_headers' => true,
    ];
    return $cached;
}

function simorgh_require_admin(): array
{
    $context = simorgh_admin_context();
    if ($context) {
        return $context;
    }
    $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($_SERVER['HTTP_X_SIMORGH_AGENT_ID'] ?? ''));
    if ($agentId !== '' && simorgh_agent_verify_token($agentId, simorgh_agent_token_from_request())) {
        arta_error('این ایجنت اجازهٔ دسترسی به پنل مدیریت را ندارد.', 403);
    }
    arta_error('ورود مدیریت لازم است.', 401);
}

function simorgh_require_admin_csrf(): void
{
    $context = simorgh_require_admin();
    if (!empty($context['via_agent_headers'])) {
        // Direct Agent API authentication uses two custom headers and is not
        // reachable by a cross-site browser form. Browser sessions created by
        // /api/admin/agent-login still use the CSRF token they were issued.
        return;
    }
    $token = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if ($token === '' || !hash_equals((string) $context['session']['csrf'], $token)) {
        arta_error('نشست امنیتی مدیریت منقضی شده است.', 403);
    }
}

function simorgh_admin_logout(): void
{
    $token = (string) ($_COOKIE[SIMORGH_ADMIN_COOKIE] ?? '');
    if ($token !== '') {
        simorgh_store_mutate('admin', function (array &$store) use ($token): void {
            unset($store['sessions'][hash('sha256', $token)]);
        });
    }
    simorgh_set_cookie(SIMORGH_ADMIN_COOKIE, '', time() - 3600);
}

function simorgh_admin_audit(string $action, array $details = []): void
{
    simorgh_store_mutate('admin', function (array &$store) use ($action, $details): void {
        $store['audit'][] = array_merge(['at' => arta_now(), 'action' => $action], $details);
        $store['audit'] = array_slice($store['audit'], -500);
    });
}

function simorgh_effective_plan(array $user): string
{
    $plan = (string) ($user['plan'] ?? 'free');
    $expires = (string) ($user['plan_expires_at'] ?? '');
    if ($plan === 'pro_max' && ($expires === '' || strtotime($expires) === false || strtotime($expires) > time())) {
        return 'pro_max';
    }
    return 'free';
}

function simorgh_model_limit(string $modelId, string $userId = ''): int
{
    if ($userId !== '') {
        $identity = simorgh_store_read('identity');
        $override = $identity['users'][$userId]['limit_overrides'][$modelId] ?? null;
        if ($override !== null && $override !== '' && is_numeric($override)) {
            return max(0, min(10000, (int) $override));
        }
    }
    $settings = simorgh_settings();
    $limits = $settings['limits'] ?? [];
    if (array_key_exists($modelId, $limits)) {
        return max(0, (int) $limits[$modelId]);
    }
    return (int) (simorgh_model_catalog()[$modelId]['limit'] ?? 0);
}

function simorgh_usage_snapshot(string $userId, string $modelId): array
{
    $store = simorgh_store_read('identity');
    $usage = $store['usage'][$userId][$modelId] ?? null;
    $now = time();
    $started = (int) ($usage['window_started_at'] ?? 0);
    if ($started <= 0 || $now >= $started + SIMORGH_USAGE_WINDOW) {
        $started = $now;
        $count = 0;
    } else {
        $count = (int) ($usage['count'] ?? 0);
    }
    $limit = simorgh_model_limit($modelId, $userId);
    return [
        'used' => $count,
        'limit' => $limit,
        'remaining' => $limit > 0 ? max(0, $limit - $count) : null,
        'reset_at' => gmdate('Y-m-d\TH:i:s\Z', $started + SIMORGH_USAGE_WINDOW),
        'window_seconds' => SIMORGH_USAGE_WINDOW,
    ];
}

function simorgh_consume_usage(string $userId, string $modelId): array
{
    $limit = simorgh_model_limit($modelId, $userId);
    return simorgh_store_mutate('identity', function (array &$store) use ($userId, $modelId, $limit) {
        $now = time();
        $usage = $store['usage'][$userId][$modelId] ?? ['window_started_at' => $now, 'count' => 0];
        $started = (int) ($usage['window_started_at'] ?? $now);
        if ($now >= $started + SIMORGH_USAGE_WINDOW) {
            $started = $now;
            $usage['count'] = 0;
        }
        $count = (int) ($usage['count'] ?? 0);
        if ($limit > 0 && $count >= $limit) {
            return [
                'allowed' => false,
                'used' => $count,
                'limit' => $limit,
                'remaining' => 0,
                'reset_at' => gmdate('Y-m-d\TH:i:s\Z', $started + SIMORGH_USAGE_WINDOW),
                'window_seconds' => SIMORGH_USAGE_WINDOW,
            ];
        }
        $usage['window_started_at'] = $started;
        $usage['count'] = $count + 1;
        $store['usage'][$userId][$modelId] = $usage;
        return [
            'allowed' => true,
            'used' => $count + 1,
            'limit' => $limit,
            'remaining' => $limit > 0 ? max(0, $limit - $count - 1) : null,
            'reset_at' => gmdate('Y-m-d\TH:i:s\Z', $started + SIMORGH_USAGE_WINDOW),
            'window_seconds' => SIMORGH_USAGE_WINDOW,
        ];
    });
}

function simorgh_assert_model_access(array $user, string $modelId): void
{
    $models = simorgh_model_catalog();
    if (!isset($models[$modelId])) {
        arta_error('مدل انتخاب‌شده معتبر نیست.');
    }
    if (($models[$modelId]['tier'] ?? '') === 'pro_max' && simorgh_effective_plan($user) !== 'pro_max') {
        arta_error('سیمرغ ۱ Pro Max برای حساب‌های دارای اشتراک فعال است.', 403);
    }
}

function simorgh_create_conversation(string $userId, string $modelId, string $title = '', array $extra = []): array
{
    $id = arta_id();
    $now = arta_now();
    $conversation = array_merge([
        'id' => $id,
        'user_id' => $userId,
        'model' => $modelId,
        'title' => $title !== '' ? $title : 'گفت‌وگوی تازه',
        'created_at' => $now,
        'updated_at' => $now,
        'last_message' => '',
        'source' => 'chat',
        'assigned_agent_id' => '',
    ], $extra);
    simorgh_store_mutate('chat', function (array &$store) use ($conversation): void {
        $store['conversations'][$conversation['id']] = $conversation;
    });
    return $conversation;
}

function simorgh_user_conversations(string $userId): array
{
    $store = simorgh_store_read('chat');
    $items = array_values(array_filter(
        $store['conversations'],
        fn($item) => ($item['user_id'] ?? '') === $userId && empty($item['deleted_at']) && ($item['source'] ?? 'chat') !== 'meeting'
    ));
    usort($items, fn($a, $b) => strcmp((string) $b['updated_at'], (string) $a['updated_at']));
    return array_slice($items, 0, 100);
}

function simorgh_conversation_for_user(string $conversationId, string $userId): ?array
{
    $store = simorgh_store_read('chat');
    $conversation = $store['conversations'][$conversationId] ?? null;
    if (!$conversation || ($conversation['user_id'] ?? '') !== $userId || !empty($conversation['deleted_at'])) {
        return null;
    }
    return $conversation;
}

function simorgh_public_message(array $message): array
{
    if (!empty($message['file_ids'])) {
        $state = arta_read_state();
        $files = [];
        foreach ($message['file_ids'] as $fileId) {
            if (!empty($state['files'][$fileId])) {
                $files[] = arta_file_public($state['files'][$fileId]);
            }
        }
        $message['files'] = $files;
    }
    return $message;
}

function simorgh_conversation_messages(string $conversationId): array
{
    $store = simorgh_store_read('chat');
    $messages = array_values(array_filter(
        $store['messages'],
        fn($item) => ($item['conversation_id'] ?? '') === $conversationId
    ));
    usort($messages, fn($a, $b) => strcmp((string) $a['created_at'], (string) $b['created_at']));
    return array_map('simorgh_public_message', $messages);
}

function simorgh_conversation_context(string $conversationId, int $limit = 40): array
{
    $messages = simorgh_conversation_messages($conversationId);
    if ($limit > 0 && count($messages) > $limit) {
        $messages = array_slice($messages, -$limit);
    }
    $context = [];
    foreach ($messages as $message) {
        $role = (string) ($message['role'] ?? '');
        $content = trim((string) ($message['content'] ?? ''));
        if (!in_array($role, ['user', 'assistant'], true) || $content === '') {
            continue;
        }
        $context[] = [
            'role' => $role,
            'content' => function_exists('mb_substr') ? mb_substr($content, 0, 6000) : substr($content, 0, 6000),
            'created_at' => (string) ($message['created_at'] ?? ''),
        ];
    }
    return $context;
}

function simorgh_agent_option_catalog(): array
{
    return [
        ['id' => 'chat', 'name' => 'گفت‌وگوی هوشمند', 'category' => 'گفت‌وگو', 'description' => 'پاسخ، نوشتن، ترجمه، خلاصه‌سازی و ادامهٔ همان گفت‌وگو.', 'example' => 'این متن را به انگلیسی روان ترجمه کن', 'input' => 'none', 'direct' => ''],
        ['id' => 'research.deep', 'name' => 'پژوهش عمیق', 'category' => 'پژوهش', 'description' => 'جست‌وجوی وب، بررسی چند منبع و ارائهٔ جمع‌بندی همراه با ارجاع.', 'example' => 'دربارهٔ تازه‌ترین پیشرفت‌های انرژی خورشیدی پژوهش کن', 'input' => 'none', 'direct' => ''],
        ['id' => 'search.web', 'name' => 'جست‌وجوی وب', 'category' => 'پژوهش', 'description' => 'یافتن اطلاعات روز و منابع مرتبط با موضوع درخواستی.', 'example' => 'آخرین اخبار هوش مصنوعی را پیدا کن', 'input' => 'none', 'direct' => ''],
        ['id' => 'media.search', 'name' => 'جست‌وجوی تصویر و ویدیو', 'category' => 'پژوهش', 'description' => 'یافتن منابع بصری مرتبط و قابل استفاده در خروجی.', 'example' => 'تصاویر مرتبط با معماری ایرانی پیدا کن', 'input' => 'none', 'direct' => ''],
        ['id' => 'image.generate', 'name' => 'ساخت تصویر و پوستر', 'category' => 'تصویر', 'description' => 'طراحی تصویر، پوستر و ترکیب‌بندی گرافیکی در اندازه‌های مختلف.', 'example' => 'پوستر مینیمال برای کافی‌شاپ بساز', 'input' => 'none', 'direct' => ''],
        ['id' => 'logo.generate', 'name' => 'طراحی لوگو', 'category' => 'تصویر', 'description' => 'نشان هندسی، لوگوی افقی، SVG و PNG شفاف.', 'example' => 'برای برند سیمرغ لوگو طراحی کن', 'input' => 'none', 'direct' => ''],
        ['id' => 'image.edit', 'name' => 'ویرایش تصویر', 'category' => 'تصویر', 'description' => 'حذف پس‌زمینه، بزرگ‌نمایی، تغییر اندازه و اصلاح تصویر پیوست.', 'example' => 'پس‌زمینهٔ این تصویر را حذف کن', 'input' => 'image', 'direct' => ''],
        ['id' => 'video.cinematic', 'name' => 'ویدیوی سینمایی', 'category' => 'ویدیو', 'description' => 'استوری‌بورد، تصاویر هماهنگ، حرکت کنترل‌شده، ترانزیشن، موسیقی و رندر MP4.', 'example' => 'یک تیزر سینمایی ۱۵ ثانیه‌ای برای معرفی برند بساز', 'input' => 'none', 'direct' => ''],
        ['id' => 'video.edit', 'name' => 'ویرایش ویدیو', 'category' => 'ویدیو', 'description' => 'برش، رنگ، چرخش، سرعت، صدا، واترمارک و فشرده‌سازی.', 'example' => 'این ویدیو را برش بزن و رنگ سینمایی بده', 'input' => 'video', 'direct' => ''],
        ['id' => 'caption.srt', 'name' => 'زیرنویس و SRT', 'category' => 'ویدیو', 'description' => 'ساخت زیرنویس زمان‌بندی‌شده و درج آن روی ویدیو.', 'example' => 'برای این ویدیو زیرنویس فارسی بساز', 'input' => 'video_or_text', 'direct' => ''],
        ['id' => 'social.pack', 'name' => 'خروجی شبکه‌های اجتماعی', 'category' => 'ویدیو', 'description' => 'ساخت نسخه‌های 16:9، 9:16، 1:1 و 4:5 از یک خروجی.', 'example' => 'از این ویدیو نسخهٔ اینستاگرام و یوتیوب بساز', 'input' => 'video_or_image', 'direct' => ''],
        ['id' => 'music.generate', 'name' => 'موسیقی اورجینال', 'category' => 'صدا', 'description' => 'ساخت موسیقی متناسب با فضا، حال‌وهوا و ریتم خروجی.', 'example' => 'یک قطعهٔ آرام و امیدوارکننده بساز', 'input' => 'none', 'direct' => ''],
        ['id' => 'audio.edit', 'name' => 'پردازش صدا', 'category' => 'صدا', 'description' => 'کاهش نویز، نرمال‌سازی، استخراج صدا و تحلیل سیگنال.', 'example' => 'نویز این فایل صوتی را کم کن', 'input' => 'audio_or_video', 'direct' => ''],
        ['id' => 'code.run', 'name' => 'برنامه‌نویسی و اجرای کد', 'category' => 'کد', 'description' => 'نوشتن کد، اجرا روی سرور و نمایش دستور و نتیجهٔ واقعی.', 'example' => 'با پایتون یک نمودار از این داده‌ها بساز', 'input' => 'none', 'direct' => ''],
        ['id' => 'project.bundle', 'name' => 'پروژه و بستهٔ ZIP', 'category' => 'کد', 'description' => 'ساخت پروژهٔ کامل، فایل‌های منبع و بستهٔ قابل دانلود.', 'example' => 'یک وب‌اپ مدیریت کار با HTML و JavaScript بساز', 'input' => 'none', 'direct' => ''],
        ['id' => 'app.generate', 'name' => 'اپلیکیشن‌ساز', 'category' => 'کد', 'description' => 'ساخت PWA قابل نصب با ذخیره‌سازی محلی، پیش‌نمایش زنده و ZIP.', 'example' => 'یک اپ یادداشت‌برداری بساز', 'input' => 'none', 'direct' => 'apps'],
        ['id' => 'data.analyze', 'name' => 'تحلیل داده و Excel', 'category' => 'داده', 'description' => 'پاک‌سازی، محاسبه، نمودار و خروجی XLSX از داده‌ها.', 'example' => 'این داده‌ها را تحلیل و نمودار فروش را بساز', 'input' => 'document', 'direct' => ''],
        ['id' => 'document.create', 'name' => 'سند و ارائه', 'category' => 'داده', 'description' => 'تولید PDF، Word، PowerPoint، Markdown و متن ساختاریافته.', 'example' => 'یک ارائهٔ ۸ اسلایدی دربارهٔ محصول بساز', 'input' => 'none', 'direct' => ''],
        ['id' => 'brand.kit', 'name' => 'کیت برند', 'category' => 'برند', 'description' => 'لوگو، رنگ، قفل‌بندی، پوستر و اینتروی هماهنگ.', 'example' => 'برای این برند یک کیت کامل بساز', 'input' => 'none', 'direct' => ''],
        ['id' => 'market.paper', 'name' => 'آزمایشگاه بازار', 'category' => 'مالی', 'description' => 'قیمت واقعی و معاملهٔ کاملاً آزمایشی با دارایی مجازی.', 'example' => 'قیمت بیت‌کوین را بررسی کن', 'input' => 'none', 'direct' => 'market'],
    ];
}

function simorgh_clean_activity(array $activity): array
{
    $allowed = array_flip([
        'id', 'type', 'title', 'message', 'status', 'at', 'started_at', 'completed_at',
    ]);
    return array_intersect_key($activity, $allowed);
}

function simorgh_clean_activities($activities): array
{
    if (!is_array($activities)) {
        return [];
    }
    $clean = [];
    foreach ($activities as $activity) {
        if (!is_array($activity)) {
            continue;
        }
        $item = simorgh_clean_activity($activity);
        if ($item) {
            $clean[] = $item;
        }
    }
    return $clean;
}

function simorgh_clean_result($result)
{
    if (!is_array($result)) {
        return $result;
    }
    if (array_is_list($result)) {
        return array_map('simorgh_clean_result', $result);
    }
    $technicalKeys = ['code', 'command', 'command_line', 'cwd', 'logs', 'output', 'path', 'shell', 'stderr', 'stdout', 'traceback'];
    $clean = [];
    foreach ($result as $key => $value) {
        if ($key === 'activities') {
            $clean[$key] = simorgh_clean_activities($value);
        } elseif (in_array($key, $technicalKeys, true)) {
            continue;
        } else {
            $clean[$key] = simorgh_clean_result($value);
        }
    }
    return $clean;
}

function simorgh_result_for_display($result, string $displayMode)
{
    return $displayMode === 'clean' ? simorgh_clean_result($result) : $result;
}

function simorgh_clean_job(array $job): array
{
    $job['logs'] = [];
    if (!empty($job['error'])) {
        $job['error'] = 'انجام کار با خطا متوقف شد؛ دوباره تلاش کن.';
    }
    if (!empty($job['activities'])) {
        $job['activities'] = simorgh_clean_activities($job['activities']);
    }
    if (!empty($job['result'])) {
        $job['result'] = simorgh_clean_result($job['result']);
    }
    if (!empty($job['preview'])) {
        $job['preview'] = simorgh_clean_result($job['preview']);
    }
    return $job;
}

function simorgh_agent_enrich_request(array $request): array
{
    $clean = ($request['display_mode'] ?? 'technical') === 'clean';
    $request['execution_contract'] = $clean
        ? 'Use real server tools only. Report each actual high-level stage through the progress API with activity={id,type,status,title,message}; reuse the same activity id while it runs and when it completes. Do not report source code, shell commands, local file paths, or raw terminal output in user-facing activities. Keep the final answer short and user-facing; do not include code or implementation details unless the user explicitly asked for code. Never invent thinking, work, progress, sources, files, or results. Deliver final files in result.primary/result.artifacts.'
        : 'Use real server tools only. Report each real operation through the progress API with activity={type,status,title,message,code|command,query,url,path,output}; use the same activity id while it runs and when it completes. Show the actual command/code for code execution, the real query for search, and the real URL for viewing. Never invent thinking, work, progress, sources, files, or results. Deliver final files in result.primary/result.artifacts.';
    $toolId = (string) ($request['tool'] ?? '');
    if ($toolId === '') {
        return $request;
    }
    $option = simorgh_agent_option_by_id($toolId);
    if (!$option) {
        return $request;
    }
    $request['tool_spec'] = $option;
    $request['tool_instructions'] = 'ابزار انتخاب‌شده توسط کاربر: «' . $option['name'] . '». '
        . 'این ابزار را با کد و ابزارهای واقعی سرور اجرا کن؛ خروجی جعلی یا صرفاً توضیحی تحویل نده. '
        . ($clean
            ? 'فقط مرحله‌های واقعی و قابل فهم برای کاربر را بدون کد، فرمان Shell، مسیر محلی و خروجی خام ترمینال گزارش کن. '
            : 'در طول کار، مراحل واقعی را با activity شامل code/command/search/view/image/video/audio/file/output گزارش کن. ')
        . 'فایل نهایی باید در artifacts یا primary قابل دانلود باشد.';
    return $request;
}

function simorgh_agent_option_by_id(string $id): ?array
{
    foreach (simorgh_agent_option_catalog() as $option) {
        if ($option['id'] === $id) {
            return $option;
        }
    }
    return null;
}

function simorgh_progress_stage_label(string $stage): string
{
    $labels = [
        'received' => 'درخواست رسید و در صف اجرا قرار گرفت',
        'assigned' => 'در حال انتخاب خلوت‌ترین ایجنت…',
        'reading' => 'در حال خواندن دستور و پیام‌های قبلی این گفت‌وگو…',
        'planning' => 'در حال برنامه‌ریزی مراحل انجام کار…',
        'searching' => 'در حال جست‌وجو و بررسی منابع…',
        'image' => 'در حال ساخت تصویر…',
        'video' => 'در حال ساخت ویدیو…',
        'audio' => 'در حال ساخت یا پردازش صدا…',
        'coding' => 'در حال نوشتن و اجرای کد…',
        'writing' => 'در حال آماده‌کردن متن پاسخ…',
        'uploading' => 'در حال بارگذاری خروجی…',
        'finalizing' => 'در حال جمع‌بندی و آماده‌سازی پاسخ…',
        'delivering' => 'در حال بازگرداندن نتیجه به همین گفت‌وگو…',
    ];
    return $labels[$stage] ?? 'در حال انجام مرحلهٔ بعد…';
}

function simorgh_activity_text($value, int $limit): string
{
    $text = trim((string) $value);
    $text = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $text) ?? $text;
    return function_exists('mb_substr') ? mb_substr($text, 0, $limit) : substr($text, 0, $limit);
}

function simorgh_normalize_activity($input): ?array
{
    if (is_string($input)) {
        $input = ['type' => $input];
    }
    if (!is_array($input)) {
        return null;
    }
    $rawType = $input['type'] ?? $input['kind'] ?? null;
    $type = $rawType === null ? '' : strtolower(simorgh_activity_text($rawType, 40));
    $aliases = [
        'shell' => 'code', 'terminal' => 'code', 'exec' => 'code', 'run' => 'code',
        'web_search' => 'search', 'search_web' => 'search', 'browse' => 'view',
        'open' => 'view', 'read' => 'view', 'file_read' => 'view', 'image_generation' => 'image',
        'video_generation' => 'video', 'audio_generation' => 'audio', 'local_answer' => 'local',
    ];
    $type = $aliases[$type] ?? $type;
    if (!in_array($type, ['code', 'search', 'view', 'image', 'video', 'audio', 'file', 'tool', 'local', 'upload'], true)) {
        $type = 'tool';
    }
    $code = simorgh_activity_text($input['code'] ?? $input['script'] ?? '', 16000);
    $command = simorgh_activity_text($input['command'] ?? '', 2000);
    $query = simorgh_activity_text($input['query'] ?? '', 600);
    $url = simorgh_activity_text($input['url'] ?? '', 1200);
    $path = simorgh_activity_text($input['path'] ?? '', 1200);
    $tool = simorgh_activity_text($input['tool'] ?? '', 120);
    $action = simorgh_activity_text($input['action'] ?? '', 80);
    $output = simorgh_activity_text($input['output'] ?? '', 4000);
    $message = simorgh_activity_text($input['message'] ?? $input['title'] ?? '', 700);
    $titles = [
        'code' => 'اجرای کد روی سرور',
        'search' => 'جست‌وجو در منابع',
        'view' => 'مشاهده و بررسی منبع',
        'image' => 'ساخت تصویر',
        'video' => 'ساخت ویدیو',
        'audio' => 'پردازش صدا',
        'file' => 'آماده‌سازی فایل',
        'upload' => 'بارگذاری خروجی',
        'local' => 'پاسخ مستقیم سیمرغ',
        'tool' => 'اجرای ابزار',
    ];
    $rawTitle = $input['title'] ?? $input['label'] ?? $input['name'] ?? null;
    $title = $rawTitle === null ? '' : simorgh_activity_text($rawTitle, 180);
    $rawStatus = $input['status'] ?? null;
    $status = $rawStatus === null ? null : strtolower(simorgh_activity_text($rawStatus, 24));
    if ($status !== null && !in_array($status, ['running', 'completed', 'failed', 'pending'], true)) {
        $status = 'running';
    }
    $suppliedId = preg_replace('/[^a-zA-Z0-9_-]/', '', simorgh_activity_text($input['id'] ?? '', 64));
    if ($message === '' && $command === '' && $code === '' && $output === '' && $query === '' && $url === '' && $path === '' && $tool === '' && $suppliedId === '') {
        return null;
    }
    $id = $suppliedId !== '' ? $suppliedId : arta_id();
    $activity = [
        'id' => $id,
        'at' => arta_now(),
    ];
    if ($type !== '') {
        $activity['type'] = $type;
    } elseif ($suppliedId === '') {
        $activity['type'] = 'tool';
    }
    if ($title !== '') {
        $activity['title'] = $title;
    } elseif ($suppliedId === '') {
        $activity['title'] = $titles[$type !== '' ? $type : 'tool'];
    }
    if ($status !== null) {
        $activity['status'] = $status;
    } elseif ($suppliedId === '') {
        $activity['status'] = 'running';
    }
    foreach (['action' => $action, 'tool' => $tool, 'message' => $message, 'code' => $code, 'command' => $command, 'query' => $query, 'url' => $url, 'path' => $path, 'output' => $output] as $key => $value) {
        if ($value !== '') {
            $activity[$key] = $value;
        }
    }
    foreach (['started_at', 'completed_at'] as $key) {
        $value = simorgh_activity_text($input[$key] ?? '', 40);
        if ($value !== '') {
            $activity[$key] = $value;
        }
    }
    return $activity;
}

function simorgh_activity_merge(array $activities, array $incoming): array
{
    $positions = [];
    foreach ($activities as $index => $activity) {
        if (is_array($activity) && !empty($activity['id'])) {
            $positions[(string) $activity['id']] = $index;
        }
    }
    foreach ($incoming as $activity) {
        if (!is_array($activity) || empty($activity['id'])) {
            continue;
        }
        $id = (string) $activity['id'];
        if (array_key_exists($id, $positions)) {
            $index = $positions[$id];
            $activities[$index] = array_merge($activities[$index], $activity);
        } else {
            $positions[$id] = count($activities);
            $activities[] = $activity;
        }
    }
    return array_slice($activities, -120);
}

function simorgh_record_request_progress(string $requestId, array $input, string $agentId = '', string $route = ''): array
{
    $incomingActivities = [];
    if (is_array($input['activities'] ?? null)) {
        foreach ($input['activities'] as $candidate) {
            $activity = simorgh_normalize_activity($candidate);
            if ($activity !== null) {
                $incomingActivities[] = $activity;
            }
        }
    }
    if (is_array($input['activity'] ?? null) || is_string($input['activity'] ?? null)) {
        $activity = simorgh_normalize_activity($input['activity']);
        if ($activity !== null) {
            $incomingActivities[] = $activity;
        }
    }
    $topLevelActivity = simorgh_normalize_activity([
        'type' => $input['activity_type'] ?? '',
        'tool' => $input['tool'] ?? '',
        'action' => $input['action'] ?? '',
        'code' => $input['code'] ?? '',
        'command' => $input['command'] ?? '',
        'query' => $input['query'] ?? '',
        'url' => $input['url'] ?? '',
        'path' => $input['path'] ?? '',
        'output' => $input['output'] ?? '',
        'status' => $input['activity_status'] ?? '',
        'id' => $input['activity_id'] ?? '',
        'started_at' => $input['started_at'] ?? '',
        'completed_at' => $input['completed_at'] ?? '',
    ]);
    if ($topLevelActivity !== null) {
        $incomingActivities[] = $topLevelActivity;
    }
    $latestActivity = $incomingActivities ? $incomingActivities[count($incomingActivities) - 1] : null;
    $stage = preg_replace('/[^a-z0-9_-]/', '', strtolower((string) ($input['stage'] ?? '')));
    if ($stage === '' && $latestActivity !== null) {
        $stage = [
            'code' => 'coding', 'search' => 'searching', 'view' => 'reading',
            'image' => 'image', 'video' => 'video', 'audio' => 'audio',
            'upload' => 'uploading', 'file' => 'writing', 'local' => 'writing',
        ][$latestActivity['type'] ?? ''] ?? 'working';
    }
    if ($stage === '') {
        $stage = 'working';
    }
    $message = trim((string) ($input['message'] ?? ''));
    if ($message === '' && $latestActivity !== null) {
        $message = (string) ($latestActivity['message'] ?? $latestActivity['title'] ?? '');
    }
    if ($message === '') {
        $message = simorgh_progress_stage_label($stage);
    }
    $message = function_exists('mb_substr') ? mb_substr($message, 0, 500) : substr($message, 0, 500);
    $requestedProgress = isset($input['progress']) && is_numeric($input['progress']) ? (float) $input['progress'] : null;
    if ($requestedProgress !== null && $requestedProgress > 1) {
        $requestedProgress /= 100;
    }
    $preview = null;
    if (is_array($input['result'] ?? null)) {
        $candidate = [];
        if (is_array($input['result']['primary'] ?? null)) {
            $candidate['primary'] = $input['result']['primary'];
        }
        if (is_array($input['result']['artifacts'] ?? null)) {
            $candidate['artifacts'] = array_values(array_filter($input['result']['artifacts'], 'is_array'));
            $candidate['artifacts'] = array_slice($candidate['artifacts'], 0, 12);
        }
        if ($candidate) {
            $preview = $candidate;
        }
    }
    $updated = arta_mutate_state(function (array &$state) use ($requestId, $stage, $message, $requestedProgress, $preview, $agentId, $route, $incomingActivities) {
        $request = $state['requests'][$requestId] ?? null;
        if (!$request) {
            return null;
        }
        if (($request['status'] ?? '') === 'completed') {
            return $request;
        }
        if ($route !== '' && (string) ($request['route'] ?? 'worker') !== $route) {
            return null;
        }
        if (($request['display_mode'] ?? 'technical') === 'clean') {
            $incomingActivities = simorgh_clean_activities($incomingActivities);
        }
        $currentProgress = isset($request['progress']) && is_numeric($request['progress']) ? (float) $request['progress'] : 0.08;
        $progress = $requestedProgress === null ? min(0.95, $currentProgress + 0.03) : max($currentProgress, $requestedProgress);
        $progress = max(0.02, min(0.99, $progress));
        $entry = [
            'at' => arta_now(),
            'stage' => $stage,
            'message' => $message,
            'progress' => $progress,
        ];
        if ($agentId !== '') {
            $entry['agent_id'] = $agentId;
        }
        if ($incomingActivities) {
            $entry['activity_id'] = $incomingActivities[count($incomingActivities) - 1]['id'];
        }
        $stages = is_array($request['stages'] ?? null) ? $request['stages'] : [];
        $last = $stages ? $stages[count($stages) - 1] : null;
        if (!$last || ($last['stage'] ?? '') !== $stage || ($last['message'] ?? '') !== $message) {
            $stages[] = $entry;
        } else {
            $stages[count($stages) - 1] = array_merge($last, $entry);
        }
        $request['stages'] = array_slice($stages, -80);
        if ($incomingActivities) {
            $request['activities'] = simorgh_activity_merge(
                is_array($request['activities'] ?? null) ? $request['activities'] : [],
                $incomingActivities
            );
        }
        $request['progress'] = $progress;
        $request['progress_message'] = $message;
        $request['progress_stage'] = $stage;
        $request['progress_updated_at'] = arta_now();
        if ($preview !== null) {
            $request['preview_result'] = $preview;
        }
        if ($agentId !== '') {
            $request['progress_agent_id'] = $agentId;
        }
        $state['requests'][$requestId] = $request;

        foreach ($state['jobs'] as $jobId => $job) {
            if (($job['request_id'] ?? '') !== $requestId) {
                continue;
            }
            $job['status'] = 'running';
            $job['progress'] = max((float) ($job['progress'] ?? 0), $progress);
            $job['message'] = $message;
            $job['stage'] = $stage;
            $job['stages'] = $request['stages'];
            if (!empty($request['activities'])) {
                $job['activities'] = $request['activities'];
            }
            if ($preview !== null) {
                $job['preview'] = $preview;
            }
            $job['updated_at'] = arta_now();
            $logs = is_array($job['logs'] ?? null) ? $job['logs'] : [];
            $lastLog = $logs ? $logs[count($logs) - 1] : null;
            if (!$lastLog || ($lastLog['message'] ?? '') !== $message) {
                $logs[] = ['at' => arta_now(), 'message' => $message, 'stage' => $stage];
            }
            $job['logs'] = array_slice($logs, -80);
            $state['jobs'][$jobId] = $job;
            break;
        }
        return $request;
    });
    if (!$updated) {
        arta_error('درخواست برای ثبت پیشرفت پیدا نشد.', 404);
    }
    return $updated;
}

function simorgh_append_assistant_message(string $requestId, string $answer, array $result): void
{
    $requestState = arta_read_state();
    $requestRecord = $requestState['requests'][$requestId] ?? null;
    if (is_array($requestRecord) && ($requestRecord['display_mode'] ?? 'technical') === 'clean') {
        $result = simorgh_clean_result($result);
    }
    simorgh_store_mutate('chat', function (array &$store) use ($requestId, $answer, $result): void {
        foreach ($store['messages'] as $message) {
            if (($message['request_id'] ?? '') === $requestId && ($message['role'] ?? '') === 'assistant') {
                return;
            }
        }
        $requestMessage = null;
        foreach ($store['messages'] as $message) {
            if (($message['request_id'] ?? '') === $requestId && ($message['role'] ?? '') === 'user') {
                $requestMessage = $message;
                break;
            }
        }
        if (!$requestMessage) {
            return;
        }
        $messageId = arta_id();
        $store['messages'][$messageId] = [
            'id' => $messageId,
            'conversation_id' => $requestMessage['conversation_id'],
            'user_id' => $requestMessage['user_id'],
            'role' => 'assistant',
            'content' => $answer,
            'result' => $result,
            'request_id' => $requestId,
            'created_at' => arta_now(),
        ];
        $conversation = $store['conversations'][$requestMessage['conversation_id']] ?? null;
        if ($conversation) {
            $conversation['updated_at'] = arta_now();
            $conversation['last_message'] = function_exists('mb_substr') ? mb_substr($answer, 0, 140) : substr($answer, 0, 140);
            $store['conversations'][$conversation['id']] = $conversation;
        }
    });
    $state = arta_read_state();
    $request = $state['requests'][$requestId] ?? null;
    $meetingId = (string) ($request['user_meeting_id'] ?? '');
    if ($meetingId !== '') {
        $agentId = (string) ($request['assigned_agent_id'] ?? '');
        $isAgent = ($request['route'] ?? '') === 'assistant' && $agentId !== '';
        simorgh_meeting_add_message(
            $meetingId,
            $isAgent ? 'agent' : 'assistant',
            $answer,
            $isAgent ? $agentId : '',
            $requestId
        );
    }
    $commandId = (string) ($request['command_id'] ?? '');
    if ($commandId !== '') {
        simorgh_store_mutate('agents', function (array &$store) use ($commandId, $answer): void {
            if (empty($store['commands'][$commandId])) {
                return;
            }
            $store['commands'][$commandId]['status'] = 'completed';
            $store['commands'][$commandId]['response'] = $answer;
            $store['commands'][$commandId]['completed_at'] = arta_now();
        });
    }
    // A transport response completes both the request and its user-facing Job.
    // Leaving the Job in "running" makes clients poll a finished task forever.
    arta_mutate_state(function (array &$state) use ($requestId, $result): void {
        if (!empty($state['requests'][$requestId])) {
            $state['requests'][$requestId]['progress'] = 1.0;
            $state['requests'][$requestId]['progress_stage'] = 'completed';
            $state['requests'][$requestId]['progress_updated_at'] = arta_now();
            if (!empty($state['requests'][$requestId]['activities']) && empty($result['activities'])) {
                $result['activities'] = $state['requests'][$requestId]['activities'];
            }
        }
        foreach ($state['jobs'] as $jobId => $job) {
            if (($job['request_id'] ?? '') !== $requestId) {
                continue;
            }
            $job['status'] = 'completed';
            $job['progress'] = 1.0;
            $job['stage'] = 'completed';
            $job['message'] = 'پاسخ و خروجی آماده شد.';
            $jobResult = $result;
            $requestActivities = $state['requests'][$requestId]['activities'] ?? [];
            if (empty($jobResult['activities']) && !empty($requestActivities) && is_array($requestActivities)) {
                $jobResult['activities'] = $requestActivities;
            }
            if (!empty($jobResult['activities']) && is_array($jobResult['activities'])) {
                $job['activities'] = $jobResult['activities'];
            }
            $job['result'] = $jobResult;
            $job['error'] = null;
            $job['updated_at'] = arta_now();
            $logs = is_array($job['logs'] ?? null) ? $job['logs'] : [];
            $logs[] = ['at' => arta_now(), 'message' => 'پاسخ Agent در گفت‌وگو ثبت شد.', 'stage' => 'completed'];
            $job['logs'] = array_slice($logs, -80);
            $state['jobs'][$jobId] = $job;
            break;
        }
    });
}

function simorgh_kick_worker(): void
{
    // Shared cPanel Cron may be throttled. Wake the bounded, lock-protected
    // Worker through a token-gated loopback HTTPS request without waiting for
    // the LLM response in the user's request.
    $workerDir = '/home/unsite/arta-worker';
    $key = trim((string) @file_get_contents('/home/unsite/arta-studio-data-3b4707a6/agent-key'));
    if ($key === '' || !is_file($workerDir . '/connector.php')) {
        return;
    }
    $token = hash_hmac('sha256', (string) floor(time() / 30), $key);
    $host = 'unlimited313.site';
    $path = '/arta-studio/worker-tick.php?token=' . rawurlencode($token);
    $request = "GET {$path} HTTP/1.1\r\nHost: {$host}\r\nConnection: close\r\n\r\n";
    $socket = false;
    try {
        if (function_exists('stream_socket_client')) {
            $socket = @stream_socket_client('ssl://' . $host . ':443', $errno, $errstr, 2);
        }
        if (!$socket && function_exists('fsockopen')) {
            $socket = @fsockopen('ssl://' . $host, 443, $errno, $errstr, 2);
        }
        if ($socket) {
            @fwrite($socket, $request);
            @fclose($socket);
            return;
        }
    } catch (Throwable $error) {
        error_log('Simorgh Worker wake failed: ' . $error->getMessage());
    }
    // Last-resort embedded execution. The Worker remains lock-protected and
    // bounded; normal hosting uses the non-blocking HTTPS wake above.
    register_shutdown_function(static function () use ($workerDir): void {
        $lock = @fopen($workerDir . '/worker-web.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
            return;
        }
        ignore_user_abort(true);
        set_time_limit(180);
        if (!defined('SIMORGH_WORKER_ALLOW_EMBEDDED')) {
            define('SIMORGH_WORKER_ALLOW_EMBEDDED', true);
        }
        $argv = ['connector.php', '--config', $workerDir . '/worker-01.json'];
        $_SERVER['argv'] = $argv;
        require $workerDir . '/connector.php';
    });
}

function simorgh_send_user_message(array $user, string $conversationId, string $content, array $fileIds = [], string $route = 'auto', string $pinnedAgentId = '', string $tool = '', string $displayMode = 'technical'): array
{
    $conversation = simorgh_conversation_for_user($conversationId, (string) $user['id']);
    if (!$conversation) {
        arta_error('گفت‌وگو پیدا نشد.', 404);
    }
    $modelId = (string) $conversation['model'];
    simorgh_assert_model_access($user, $modelId);
    $content = trim($content);
    if ($content === '' && !$fileIds) {
        arta_error('پیام خالی است.');
    }
    $content = function_exists('mb_substr') ? mb_substr($content, 0, 8000) : substr($content, 0, 8000);
    $tool = simorgh_agent_option_by_id($tool) ? $tool : '';
    $displayMode = $displayMode === 'clean' ? 'clean' : 'technical';
    $fast = null;
    // «۱۰۰٪ آرنا» deliberately has no local fast-path or Worker fallback.
    if ($displayMode !== 'clean' && !$fileIds && $pinnedAgentId === '' && ($tool === '' || $tool === 'chat')) {
        $fast = simorgh_fast_answer($content);
    }
    $requestedRoute = in_array($route, ['auto', 'assistant', 'worker'], true) ? $route : 'auto';
    if ($fast !== null) {
        $requestedRoute = 'fast';
    } elseif ($displayMode === 'clean') {
        // Clean mode is the "100% Arena" contract: never silently dispatch
        // the request to a text-only Worker or a local execution path.
        $requestedRoute = 'assistant';
    } elseif ($requestedRoute === 'auto') {
        // Restore the historical ARTA execution path in its Simorgh form:
        // while a tool-using Agent Bridge is online, the command goes to that
        // agent.  Otherwise the authenticated Worker pool remains the fallback.
        // Explicit tool choices always go to the tool-using Agent Bridge; a
        // text-only Worker must not silently pretend to have run a tool.
        $requestedRoute = $tool !== '' && $tool !== 'chat'
            ? 'assistant'
            : (arta_online(arta_read_state(), 120) ? 'assistant' : 'worker');
    }
    $route = $requestedRoute;
    // Read the conversation before handling the new command.  The snapshot is
    // sent to whichever Agent receives the Job so follow-up messages keep the
    // context of this exact conversation.
    $context = simorgh_conversation_context($conversationId, 40);
    $usage = simorgh_consume_usage((string) $user['id'], $modelId);
    if (empty($usage['allowed'])) {
        arta_json([
            'detail' => 'سهمیهٔ این مدل برای ۱۲ ساعت فعلی تمام شد.',
            'usage' => $usage,
            'model' => simorgh_model_catalog()[$modelId],
        ], 429);
    }
    $requestId = arta_id();
    $jobId = arta_id();
    $messageId = arta_id();
    $now = arta_now();
    $fileIds = array_values(array_filter($fileIds, fn($id) => is_string($id) && preg_match('/^[a-f0-9]{8,32}$/', $id)));
    $message = [
        'id' => $messageId,
        'conversation_id' => $conversationId,
        'user_id' => $user['id'],
        'role' => 'user',
        'model' => $modelId,
        'content' => $content,
        'file_ids' => $fileIds,
        'tool' => $tool,
        'request_id' => $requestId,
        'job_id' => $jobId,
        'created_at' => $now,
    ];
    simorgh_store_mutate('chat', function (array &$store) use ($message, $conversationId, $content, $now): void {
        $store['messages'][$message['id']] = $message;
        $conversation = $store['conversations'][$conversationId];
        $conversation['updated_at'] = $now;
        $conversation['last_message'] = function_exists('mb_substr') ? mb_substr($content, 0, 140) : substr($content, 0, 140);
        if (($conversation['title'] ?? '') === 'گفت‌وگوی تازه' && $content !== '') {
            $conversation['title'] = function_exists('mb_substr') ? mb_substr($content, 0, 54) : substr($content, 0, 54);
        }
        $store['conversations'][$conversationId] = $conversation;
    });
    $model = simorgh_model_catalog()[$modelId];
    $assignedAgentId = '';
    if ($fast !== null) {
        $activity = is_array($fast['activity'] ?? null) ? $fast['activity'] : simorgh_fast_activity((string) ($fast['kind'] ?? 'answer'));
        $answer = (string) $fast['answer'];
        $result = [
            'answer' => $answer,
            'summary' => 'پاسخ مستقیم و سریع سیمرغ',
            'fast_path' => true,
            'fast_kind' => (string) ($fast['kind'] ?? ''),
            'activities' => [$activity],
            'stages' => [
                ['at' => $now, 'stage' => 'completed', 'message' => (string) $activity['message'], 'progress' => 1],
            ],
            'bridge' => [
                'request_id' => $requestId,
                'agent' => 'سیمرغ · پاسخ سریع',
                'agent_id' => 'simorgh-fast-lane',
                'status' => 'answered',
                'route' => 'fast',
            ],
        ];
        $job = [
            'id' => $jobId,
            'request_id' => $requestId,
            'user_id' => $user['id'],
            'kind' => 'simorgh-chat',
            'title' => $model['name'],
            'status' => 'completed',
            'progress' => 1,
            'message' => 'پاسخ مستقیم آماده شد.',
            'stage' => 'completed',
            'stages' => $result['stages'],
            'activities' => [$activity],
            'display_mode' => $displayMode,
            'created_at' => $now,
            'updated_at' => $now,
            'logs' => [
                ['at' => $now, 'message' => 'پاسخ بدون صف روی سرور محاسبه و در همان گفت‌وگو ثبت شد.', 'stage' => 'completed'],
            ],
            'result' => $result,
            'error' => null,
        ];
        arta_mutate_state(function (array &$state) use ($requestId, $jobId, $message, $user, $conversation, $modelId, $now, $route, $context, $answer, $result, $job, $displayMode): void {
            $state['requests'][$requestId] = [
                'id' => $requestId,
                'message' => $message['content'],
                'file_id' => null,
                'subtitle_file_id' => null,
                'display_mode' => $displayMode,
                'status' => 'completed',
                'created_at' => $now,
                'claimed_at' => $now,
                'answered_at' => $now,
                'response' => ['answer' => $answer, 'result' => $result],
                'user_id' => $user['id'],
                'conversation_id' => $conversation['id'],
                'message_id' => $message['id'],
                'job_id' => $jobId,
                'model' => $modelId,
                'assigned_agent_id' => 'simorgh-fast-lane',
                'pinned_agent_id' => '',
                'claimed_by' => 'simorgh-fast-lane',
                'route' => $route,
                'attempts' => 0,
                'lease_expires_at' => null,
                'context' => $context,
                'context_message_count' => count($context),
                'progress' => 1,
                'progress_stage' => 'completed',
                'progress_message' => 'پاسخ مستقیم آماده شد.',
                'stages' => $result['stages'],
                'activities' => $result['activities'],
            ];
            $state['jobs'][$jobId] = $job;
        });
        simorgh_store_mutate('chat', function (array &$store) use ($message, $answer, $result, $now): void {
            $messageId = arta_id();
            $store['messages'][$messageId] = [
                'id' => $messageId,
                'conversation_id' => $message['conversation_id'],
                'user_id' => $message['user_id'],
                'role' => 'assistant',
                'content' => $answer,
                'result' => $result,
                'request_id' => $message['request_id'],
                'created_at' => $now,
            ];
            $conversation = $store['conversations'][$message['conversation_id']] ?? null;
            if ($conversation) {
                $conversation['updated_at'] = $now;
                $conversation['last_message'] = function_exists('mb_substr') ? mb_substr($answer, 0, 140) : substr($answer, 0, 140);
                $store['conversations'][$conversation['id']] = $conversation;
            }
        });
        return [
            'message' => simorgh_public_message($message),
            'job' => arta_public_job($job),
            'request_id' => $requestId,
            'route' => 'fast',
            'fast_path' => true,
            'usage' => $usage,
            'model' => $model,
        ];
    }
    $job = arta_mutate_state(function (array &$state) use ($requestId, $jobId, $message, $user, $conversation, $modelId, $model, $now, $assignedAgentId, $pinnedAgentId, $route, $context, $tool, $displayMode) {
        $state['requests'][$requestId] = [
            'id' => $requestId,
            'message' => $message['content'],
            'file_id' => $message['file_ids'][0] ?? null,
            'subtitle_file_id' => null,
            'display_mode' => $displayMode,
            'status' => 'pending',
            'created_at' => $now,
            'claimed_at' => null,
            'answered_at' => null,
            'response' => null,
            'user_id' => $user['id'],
            'conversation_id' => $conversation['id'],
            'message_id' => $message['id'],
            'job_id' => $jobId,
            'model' => $modelId,
            'assigned_agent_id' => $assignedAgentId,
            'pinned_agent_id' => $pinnedAgentId,
            'claimed_by' => '',
            'route' => $route,
            'attempts' => 0,
            'lease_expires_at' => null,
            'context' => $context,
            'context_message_count' => count($context),
            'tool' => $tool,
        ];
        $initialMessage = $route === 'assistant'
            ? 'انجام کار به آرنا سپرده شد؛ در حال آماده‌سازی…'
            : 'در حال بررسی گفت‌وگو و انتخاب Worker مناسب…';
        $state['jobs'][$jobId] = [
            'id' => $jobId,
            'request_id' => $requestId,
            'user_id' => $user['id'],
            'kind' => 'simorgh-chat',
            'title' => $model['name'],
            'status' => 'running',
            'progress' => 0.08,
            'message' => $initialMessage,
            'stage' => 'received',
            'display_mode' => $displayMode,
            'stages' => [
                ['at' => $now, 'stage' => 'received', 'message' => $initialMessage, 'progress' => 0.08],
            ],
            'created_at' => $now,
            'updated_at' => $now,
            'logs' => [
                ['at' => $now, 'message' => $route === 'assistant' ? 'مسیر اجرایی: Agent Bridge؛ ساخت خروجی با ابزارهای واقعی' : 'پیام کاربر در سیمرغ ثبت شد', 'stage' => 'received'],
            ],
            'result' => null,
            'error' => null,
        ];
        return $state['jobs'][$jobId];
    });
    simorgh_dispatch_requests();
    if ($route !== 'assistant') {
        simorgh_kick_worker();
    }
    return [
        'message' => simorgh_public_message($message),
        'job' => arta_public_job($job),
        'request_id' => $requestId,
        'route' => $route,
        'usage' => $usage,
        'model' => $model,
    ];
}

function simorgh_agent_revocation(array $store, string $agentId): ?array
{
    $revoked = $store['revoked_agents'][$agentId] ?? null;
    if (is_array($revoked)) {
        return $revoked;
    }
    if ($revoked) {
        return ['revoked_at' => (string) $revoked];
    }
    return null;
}

function simorgh_agent_is_revoked(string $agentId): bool
{
    if ($agentId === '') {
        return false;
    }
    $store = simorgh_store_read('agents');
    return simorgh_agent_revocation($store, $agentId) !== null;
}

function simorgh_agent_public_record(array $agent): array
{
    unset($agent['api_token_hash'], $agent['metrics_events']);
    return $agent;
}

function simorgh_agent_is_manager(array $agent): bool
{
    if (!empty($agent['is_manager']) || !empty($agent['manager'])) {
        return true;
    }
    return in_array((string) ($agent['role'] ?? ''), ['manager', 'agent_manager', 'agent-manager'], true);
}

function simorgh_agent_has_admin_access(array $agent): bool
{
    if (!simorgh_agent_is_manager($agent) || !empty($agent['removed_at'])) {
        return false;
    }
    return !array_key_exists('admin_access', $agent) || !empty($agent['admin_access']);
}

function simorgh_agent_set_manager(string $agentId, bool $manager): ?array
{
    return simorgh_store_mutate('agents', function (array &$store) use ($agentId, $manager) {
        if (empty($store['agents'][$agentId])) {
            return null;
        }
        $agent = $store['agents'][$agentId];
        $agent['is_manager'] = $manager;
        $agent['role'] = $manager ? 'manager' : 'worker';
        $agent['admin_access'] = $manager;
        $store['agents'][$agentId] = $agent;
        return simorgh_agent_public_record($agent);
    });
}

function simorgh_agent_login_admin(string $agentId, string $token): array
{
    if (!simorgh_agent_verify_token($agentId, $token)) {
        arta_error('شناسه یا توکن ایجنت معتبر نیست.', 401);
    }
    $store = simorgh_store_read('agents');
    $agent = $store['agents'][$agentId] ?? null;
    if (!$agent || !simorgh_agent_has_admin_access($agent)) {
        arta_error('این ایجنت اجازهٔ دسترسی به پنل مدیریت را ندارد.', 403);
    }
    $sessionToken = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(24));
    $now = time();
    simorgh_store_mutate('admin', function (array &$store) use ($sessionToken, $csrf, $now, $agentId): void {
        $store['sessions'][hash('sha256', $sessionToken)] = [
            'username' => 'agent:' . $agentId,
            'csrf' => $csrf,
            'created_at' => $now,
            'expires_at' => $now + 43200,
            'auth_type' => 'agent',
            'agent_id' => $agentId,
        ];
        $store['audit'][] = ['at' => arta_now(), 'action' => 'agent_admin_login', 'agent_id' => $agentId];
        $store['audit'] = array_slice($store['audit'], -500);
    });
    simorgh_set_cookie(SIMORGH_ADMIN_COOKIE, $sessionToken, $now + 43200);
    return ['csrf' => $csrf, 'agent_id' => $agentId, 'username' => 'agent:' . $agentId];
}

function simorgh_agent_register(array $payload, bool $allowRestore = false): array
{
    $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($payload['agent_id'] ?? ''));
    if ($agentId === '') {
        $agentId = 'simorgh-agent-' . substr(arta_id(), 0, 8);
    }
    $now = arta_now();
    return simorgh_store_mutate('agents', function (array &$store) use ($agentId, $payload, $now, $allowRestore) {
        if (simorgh_agent_revocation($store, $agentId) !== null) {
            arta_error('دسترسی این ایجنت برای همیشه لغو شده است.', 403);
        }
        $agent = $store['agents'][$agentId] ?? [
            'id' => $agentId,
            'name' => $agentId,
            'created_at' => $now,
            'removed_at' => null,
        ];
        $name = trim((string) ($payload['name'] ?? $agent['name'] ?? $agentId));
        $agent['name'] = function_exists('mb_substr') ? mb_substr($name, 0, 100) : substr($name, 0, 100);
        $agent['status'] = 'online';
        $agent['capacity'] = max(1, min(20, (int) ($payload['capacity'] ?? $agent['capacity'] ?? 2)));
        $agent['active_jobs'] = max(0, (int) ($payload['active_jobs'] ?? 0));
        if (array_key_exists('version', $payload)) {
            $agent['version'] = function_exists('mb_substr') ? mb_substr((string) $payload['version'], 0, 60) : substr((string) $payload['version'], 0, 60);
        } elseif (!isset($agent['version'])) {
            $agent['version'] = '';
        }
        if (array_key_exists('metadata', $payload) && is_array($payload['metadata'])) {
            $agent['metadata'] = $payload['metadata'];
        } elseif (!isset($agent['metadata'])) {
            $agent['metadata'] = [];
        }
        if (array_key_exists('is_manager', $payload) || array_key_exists('manager', $payload)) {
            $agent['is_manager'] = !empty($payload['is_manager']) || !empty($payload['manager']);
            $agent['role'] = $agent['is_manager'] ? 'manager' : 'worker';
            $agent['admin_access'] = $agent['is_manager'];
        }
        if (array_key_exists('admin_access', $payload)) {
            $agent['admin_access'] = !empty($payload['admin_access']) && simorgh_agent_is_manager($agent);
        }
        if (array_key_exists('bridge_enabled', $payload)) {
            $agent['bridge_enabled'] = !empty($payload['bridge_enabled']);
        }
        if (!isset($agent['is_manager'])) {
            $agent['is_manager'] = false;
        }
        if (!isset($agent['bridge_enabled'])) {
            $agent['bridge_enabled'] = false;
        }
        $agent['last_heartbeat'] = $now;
        if ($allowRestore || !array_key_exists('removed_at', $agent)) {
            $agent['removed_at'] = null;
        }
        $store['agents'][$agentId] = $agent;
        return simorgh_agent_public_record($agent);
    });
}

function simorgh_agent_issue_token(string $agentId): string
{
    $token = bin2hex(random_bytes(32));
    $hash = hash('sha256', $token);
    $issued = simorgh_store_mutate('agents', function (array &$store) use ($agentId, $hash) {
        if (empty($store['agents'][$agentId])) {
            return false;
        }
        $store['agents'][$agentId]['api_token_hash'] = $hash;
        $store['agents'][$agentId]['token_issued_at'] = arta_now();
        return true;
    });
    if (!$issued) {
        arta_error('ایجنت پیدا نشد.', 404);
    }
    return $token;
}

function simorgh_agent_has_token(string $agentId): bool
{
    $store = simorgh_store_read('agents');
    return !empty($store['agents'][$agentId]['api_token_hash']);
}

function simorgh_agent_verify_token(string $agentId, string $token): bool
{
    if ($agentId === '' || $token === '') {
        return false;
    }
    $store = simorgh_store_read('agents');
    $agent = $store['agents'][$agentId] ?? null;
    if (!$agent || !empty($agent['removed_at']) || empty($agent['api_token_hash'])) {
        return false;
    }
    return hash_equals((string) $agent['api_token_hash'], hash('sha256', $token));
}

function simorgh_agent_token_from_request(): string
{
    $header = (string) ($_SERVER['HTTP_X_SIMORGH_AGENT_TOKEN'] ?? '');
    if ($header !== '') {
        return trim($header);
    }
    $authorization = (string) ($_SERVER['HTTP_AUTHORIZATION'] ?? '');
    if (stripos($authorization, 'Bearer ') === 0) {
        return trim(substr($authorization, 7));
    }
    return '';
}

function simorgh_require_agent_api(array $payload = []): array
{
    $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($payload['agent_id'] ?? $_SERVER['HTTP_X_SIMORGH_AGENT_ID'] ?? ''));
    $token = simorgh_agent_token_from_request();
    if (!simorgh_agent_verify_token($agentId, $token)) {
        arta_error('شناسه یا توکن ایجنت معتبر نیست.', 401);
    }
    $store = simorgh_store_read('agents');
    return simorgh_agent_public_record($store['agents'][$agentId]);
}

function simorgh_agent_stats(string $agentId): array
{
    $store = simorgh_store_read('agents');
    $now = time();
    $startDay = strtotime(gmdate('Y-m-d 00:00:00')) ?: ($now - 86400);
    $startMonth = strtotime(gmdate('Y-m-01 00:00:00')) ?: ($now - 2592000);
    $stats = ['completed_total' => 0, 'completed_day' => 0, 'completed_month' => 0, 'meetings' => 0, 'responses' => 0, 'average_response_seconds' => null];
    $durations = [];
    foreach ($store['commands'] as $command) {
        if (($command['agent_id'] ?? '') !== $agentId) {
            continue;
        }
        if (in_array(($command['type'] ?? ''), ['meeting', 'meeting_message', 'user_meeting', 'user_meeting_message'], true)) {
            $stats['meetings']++;
        }
        if (($command['status'] ?? '') !== 'completed') {
            continue;
        }
        $stats['completed_total']++;
        if (!empty($command['response'])) {
            $stats['responses']++;
        }
        $completed = strtotime((string) ($command['completed_at'] ?? '')) ?: 0;
        if ($completed >= $startDay) {
            $stats['completed_day']++;
        }
        if ($completed >= $startMonth) {
            $stats['completed_month']++;
        }
        $created = strtotime((string) ($command['created_at'] ?? '')) ?: 0;
        if ($completed > 0 && $created > 0 && $completed >= $created) {
            $durations[] = $completed - $created;
        }
    }
    $agent = $store['agents'][$agentId] ?? [];
    $events = is_array($agent['metrics_events'] ?? null) ? $agent['metrics_events'] : [];
    foreach ($events as $event) {
        $at = strtotime((string) ($event['at'] ?? '')) ?: 0;
        $stats['completed_total']++;
        $stats['responses']++;
        if ($at >= $startDay) {
            $stats['completed_day']++;
        }
        if ($at >= $startMonth) {
            $stats['completed_month']++;
        }
        if (($event['type'] ?? '') === 'meeting') {
            $stats['meetings']++;
        }
        if (isset($event['duration']) && is_numeric($event['duration'])) {
            $durations[] = max(0, (int) $event['duration']);
        }
    }
    if ($durations) {
        $stats['average_response_seconds'] = (int) round(array_sum($durations) / count($durations));
    }
    return $stats;
}

function simorgh_agent_lease_expiry(int $from = 0): string
{
    return gmdate('Y-m-d\TH:i:s\Z', ($from > 0 ? $from : time()) + SIMORGH_REQUEST_LEASE_SECONDS);
}

function simorgh_request_job_update(array &$state, string $requestId, array $changes): void
{
    foreach ($state['jobs'] as $jobId => $job) {
        if (($job['request_id'] ?? '') !== $requestId) {
            continue;
        }
        $job = array_merge($job, $changes);
        $job['updated_at'] = arta_now();
        $state['jobs'][$jobId] = $job;
        return;
    }
}

function simorgh_request_fail(array &$state, string $requestId, string $message): void
{
    $state['requests'][$requestId]['status'] = 'failed';
    $state['requests'][$requestId]['error'] = $message;
    $state['requests'][$requestId]['answered_at'] = arta_now();
    simorgh_request_job_update($state, $requestId, [
        'status' => 'failed',
        'progress' => 1,
        'message' => $message,
        'error' => $message,
    ]);
}

function simorgh_agent_renew_leases(string $agentId, array $requestIds): array
{
    $requestIds = array_values(array_filter(array_map('strval', $requestIds), fn($id) => preg_match('/^[a-f0-9]{8,32}$/', $id)));
    if (!$requestIds) {
        return [];
    }
    return arta_mutate_state(function (array &$state) use ($agentId, $requestIds): array {
        $renewed = [];
        foreach ($requestIds as $requestId) {
            $request = $state['requests'][$requestId] ?? null;
            if (!$request || ($request['status'] ?? '') !== 'claimed' || ($request['claimed_by'] ?? '') !== $agentId) {
                continue;
            }
            $request['lease_expires_at'] = simorgh_agent_lease_expiry();
            $state['requests'][$requestId] = $request;
            $renewed[] = $requestId;
        }
        return $renewed;
    });
}

function simorgh_agent_workload(array $requests, bool $assistant): array
{
    $loads = [];
    foreach ($requests as $request) {
        $isAssistant = (string) ($request['route'] ?? 'worker') === 'assistant';
        if ($isAssistant !== $assistant) {
            continue;
        }
        $owner = '';
        if (($request['status'] ?? '') === 'claimed') {
            $owner = (string) ($request['claimed_by'] ?? $request['assigned_agent_id'] ?? '');
        } elseif (($request['status'] ?? '') === 'pending') {
            $owner = (string) ($request['assigned_agent_id'] ?? '');
        }
        if ($owner !== '') {
            $loads[$owner] = ($loads[$owner] ?? 0) + 1;
        }
    }
    return $loads;
}

function simorgh_pick_least_busy_agent(array $online, array &$loads, array $preferredIds = [], array $excluded = []): string
{
    $excluded = array_map('strval', $excluded);
    $preference = [];
    foreach (array_values($preferredIds) as $index => $agentId) {
        $agentId = (string) $agentId;
        if ($agentId !== '' && !array_key_exists($agentId, $preference)) {
            $preference[$agentId] = $index;
        }
    }
    $best = '';
    $bestScore = null;
    foreach ($online as $agentId => $agent) {
        $agentId = (string) $agentId;
        if (in_array($agentId, $excluded, true)) {
            continue;
        }
        $capacity = max(1, (int) ($agent['capacity'] ?? 1));
        $reserved = max(0, (int) ($loads[$agentId] ?? 0));
        $reported = max(0, (int) ($agent['active_jobs'] ?? 0));
        $effective = max($reserved, $reported);
        if ($effective >= $capacity) {
            continue;
        }
        $score = [
            ($effective + 1) / $capacity,
            $effective,
            array_key_exists($agentId, $preference) ? $preference[$agentId] : 1000,
            -$capacity,
            $agentId,
        ];
        if ($bestScore === null || $score < $bestScore) {
            $best = $agentId;
            $bestScore = $score;
        }
    }
    if ($best !== '') {
        $loads[$best] = ($loads[$best] ?? 0) + 1;
    }
    return $best;
}

function simorgh_dispatch_requests(): array
{
    $now = time();
    return arta_mutate_state(function (array &$state) use ($now): array {
        $expired = 0;
        $failed = 0;
        foreach ($state['requests'] as $id => $request) {
            if (($request['status'] ?? '') !== 'claimed') {
                continue;
            }
            $lease = strtotime((string) ($request['lease_expires_at'] ?? '')) ?: 0;
            if ($lease <= 0) {
                $lease = (strtotime((string) ($request['claimed_at'] ?? '')) ?: $now) + SIMORGH_REQUEST_LEASE_SECONDS;
            }
            if ($lease >= $now) {
                continue;
            }
            $request['attempts'] = (int) ($request['attempts'] ?? 0) + 1;
            $request['claimed_at'] = null;
            $request['lease_expires_at'] = null;
            $request['last_claimed_by'] = $request['claimed_by'] ?? '';
            $request['claimed_by'] = '';
            $request['assigned_agent_id'] = '';
            $excluded = is_array($request['excluded_agent_ids'] ?? null) ? $request['excluded_agent_ids'] : [];
            if (!empty($request['last_claimed_by'])) {
                $excluded[] = (string) $request['last_claimed_by'];
            }
            $request['excluded_agent_ids'] = array_values(array_unique($excluded));
            if ($request['attempts'] >= SIMORGH_REQUEST_MAX_ATTEMPTS) {
                $state['requests'][$id] = $request;
                simorgh_request_fail($state, $id, 'پاسخ‌گویی Worker پس از چند تلاش کامل نشد؛ درخواست متوقف شد.');
                $failed++;
                continue;
            }
            $request['status'] = 'pending';
            $request['dispatch_reason'] = 'lease_expired';
            $expired++;
            $state['requests'][$id] = $request;
        }

        $agentStore = simorgh_store_read('agents');
        $chatStore = simorgh_store_read('chat');
        $identityStore = simorgh_store_read('identity');
        $online = [];
        foreach ($agentStore['agents'] as $agent) {
            if (simorgh_agent_is_online($agent, SIMORGH_AGENT_HEARTBEAT_TTL)) {
                $online[(string) $agent['id']] = $agent;
            }
        }

        // The Agent manager inspects real capacity.  Already claimed Jobs and
        // pending reservations both count, so two commands arriving together
        // are not handed to the same Agent while another Agent is idle.
        $loads = simorgh_agent_workload($state['requests'], false);
        $pendingIds = array_keys(array_filter($state['requests'], function ($request) {
            return ($request['status'] ?? '') === 'pending' && ($request['route'] ?? 'worker') !== 'assistant';
        }));
        // Existing pending reservations are rebuilt below in creation order;
        // remove them from the initial snapshot so they are not double-counted.
        foreach ($pendingIds as $pendingId) {
            $owner = (string) ($state['requests'][$pendingId]['assigned_agent_id'] ?? '');
            if ($owner !== '' && isset($loads[$owner])) {
                $loads[$owner] = max(0, $loads[$owner] - 1);
            }
        }
        usort($pendingIds, function ($a, $b) use ($state) {
            return strcmp((string) ($state['requests'][$a]['created_at'] ?? ''), (string) ($state['requests'][$b]['created_at'] ?? ''));
        });

        $assigned = 0;
        foreach ($pendingIds as $requestId) {
            $request = $state['requests'][$requestId];
            $previous = (string) ($request['assigned_agent_id'] ?? '');
            $excluded = array_map('strval', is_array($request['excluded_agent_ids'] ?? null) ? $request['excluded_agent_ids'] : []);
            $conversation = $chatStore['conversations'][$request['conversation_id'] ?? ''] ?? null;
            $user = $identityStore['users'][$request['user_id'] ?? ''] ?? null;
            $preferred = array_values(array_filter([
                $previous,
                (string) ($conversation['assigned_agent_id'] ?? ''),
                (string) ($user['assigned_agent_id'] ?? ''),
            ]));

            $target = simorgh_pick_least_busy_agent($online, $loads, $preferred, $excluded);
            $reason = 'least_busy';
            if ($target === '' && $excluded) {
                // Exclusion is failover history, not a reason to leave a Job
                // queued forever when every eligible Worker has recovered.
                $target = simorgh_pick_least_busy_agent($online, $loads, $preferred, []);
                $reason = 'retry_all_workers';
            }
            if ($target === '') {
                $request['assigned_agent_id'] = '';
                $request['dispatch_reason'] = $online ? 'waiting_for_capacity' : 'waiting_for_worker';
                $state['requests'][$requestId] = $request;
                continue;
            }
            $request['assigned_agent_id'] = $target;
            $request['assigned_at'] = arta_now();
            $request['dispatch_reason'] = $reason;
            $request['excluded_agent_ids'] = $excluded;
            $state['requests'][$requestId] = $request;
            if ($previous !== $target) {
                $assigned++;
            }
        }

        $queued = count(array_filter($state['requests'], fn($request) => ($request['status'] ?? '') === 'pending'));
        $activeLeases = count(array_filter($state['requests'], fn($request) => ($request['status'] ?? '') === 'claimed'));
        $workerLoads = [];
        foreach ($online as $agentId => $agent) {
            $workerLoads[$agentId] = [
                'load' => (int) ($loads[$agentId] ?? 0),
                'capacity' => max(1, (int) ($agent['capacity'] ?? 1)),
            ];
        }
        return [
            'online_workers' => count($online),
            'queued' => $queued,
            'active_leases' => $activeLeases,
            'assigned_now' => $assigned,
            'expired_leases' => $expired,
            'failed' => $failed,
            'loads' => $workerLoads,
        ];
    });
}

function simorgh_bridge_dispatch_requests(): array
{
    return arta_mutate_state(function (array &$state): array {
        $agentStore = simorgh_store_read('agents');
        $online = [];
        foreach ($agentStore['agents'] as $agent) {
            if (!empty($agent['bridge_enabled']) && simorgh_agent_is_online($agent, SIMORGH_AGENT_HEARTBEAT_TTL)) {
                $online[(string) $agent['id']] = $agent;
            }
        }
        if (!$online) {
            return ['online_agents' => 0, 'assigned_now' => 0, 'queued' => count(array_filter(
                $state['requests'],
                fn($request) => ($request['status'] ?? '') === 'pending' && ($request['route'] ?? 'worker') === 'assistant'
            ))];
        }
        $loads = simorgh_agent_workload($state['requests'], true);
        $pendingIds = array_keys(array_filter($state['requests'], function ($request) {
            return ($request['status'] ?? '') === 'pending' && ($request['route'] ?? 'worker') === 'assistant';
        }));
        foreach ($pendingIds as $pendingId) {
            $owner = (string) ($state['requests'][$pendingId]['assigned_agent_id'] ?? '');
            if ($owner !== '' && isset($loads[$owner])) {
                $loads[$owner] = max(0, $loads[$owner] - 1);
            }
        }
        usort($pendingIds, function ($a, $b) use ($state) {
            return strcmp((string) ($state['requests'][$a]['created_at'] ?? ''), (string) ($state['requests'][$b]['created_at'] ?? ''));
        });
        $assigned = 0;
        foreach ($pendingIds as $requestId) {
            $request = $state['requests'][$requestId];
            $previous = (string) ($request['assigned_agent_id'] ?? '');
            $pinned = (string) ($request['pinned_agent_id'] ?? '');
            $candidates = $online;
            if ($pinned !== '') {
                // A meeting with a named Agent must never be answered by a
                // different Agent.  Wait for that Agent instead of silently
                // routing the user's message elsewhere.
                if (empty($online[$pinned])) {
                    $request['dispatch_reason'] = 'waiting_for_pinned_agent';
                    $state['requests'][$requestId] = $request;
                    continue;
                }
                $candidates = [$pinned => $online[$pinned]];
            }
            $preferred = array_values(array_filter([$previous, $pinned]));
            // Keep a pending request on its assigned Agent while that Agent
            // is online.  Reassigning on every inbox poll lets several Relays
            // publish the same request before one of them claims it.
            if ($pinned === '' && $previous !== '' && isset($online[$previous])) {
                $request['dispatch_reason'] = 'sticky_agent_assignment';
                $state['requests'][$requestId] = $request;
                continue;
            }
            $target = simorgh_pick_least_busy_agent($candidates, $loads, $preferred);
            if ($target === '') {
                $state['requests'][$requestId] = $request;
                continue;
            }
            $request['assigned_agent_id'] = $target;
            $request['claimed_by'] = '';
            $request['assigned_at'] = arta_now();
            $request['dispatch_reason'] = $pinned !== '' ? 'pinned_agent' : 'agent_manager_least_busy';
            $state['requests'][$requestId] = $request;
            if ($previous !== $target) {
                $assigned++;
            }
        }
        return [
            'online_agents' => count($online),
            'assigned_now' => $assigned,
            'queued' => count(array_filter(
                $state['requests'],
                fn($request) => ($request['status'] ?? '') === 'pending' && ($request['route'] ?? 'worker') === 'assistant'
            )),
        ];
    });
}

function simorgh_dispatcher_status(): array
{
    $state = arta_read_state();
    $agents = simorgh_store_read('agents');
    $online = array_filter($agents['agents'], fn($agent) => simorgh_agent_is_online($agent, SIMORGH_AGENT_HEARTBEAT_TTL));
    $capacity = 0;
    foreach ($online as $agent) {
        $capacity += max(1, (int) ($agent['capacity'] ?? 1));
    }
    return [
        'online_workers' => count($online),
        'capacity' => $capacity,
        'queued' => count(array_filter($state['requests'], fn($request) => ($request['status'] ?? '') === 'pending')),
        'active_leases' => count(array_filter($state['requests'], fn($request) => ($request['status'] ?? '') === 'claimed')),
        'failed' => count(array_filter($state['requests'], fn($request) => ($request['status'] ?? '') === 'failed')),
    ];
}

function simorgh_agent_is_online(array $agent, int $ttl = SIMORGH_AGENT_HEARTBEAT_TTL): bool
{
    $stamp = strtotime((string) ($agent['last_heartbeat'] ?? '')) ?: 0;
    return $stamp > 0 && (time() - $stamp) <= $ttl && empty($agent['removed_at']);
}

function simorgh_agent_record_response(string $agentId, string $type = 'chat', ?int $duration = null): void
{
    simorgh_store_mutate('agents', function (array &$store) use ($agentId, $type, $duration): void {
        $agent = $store['agents'][$agentId] ?? null;
        if (!$agent) {
            return;
        }
        $events = is_array($agent['metrics_events'] ?? null) ? $agent['metrics_events'] : [];
        $events[] = ['at' => arta_now(), 'type' => $type, 'duration' => $duration];
        $agent['metrics_events'] = array_slice($events, -1000);
        $store['agents'][$agentId] = $agent;
    });
}

function simorgh_agent_assign_conversation(string $conversationId, string $agentId): void
{
    if ($conversationId === '') {
        return;
    }
    $userId = simorgh_store_mutate('chat', function (array &$store) use ($conversationId, $agentId): string {
        $conversation = $store['conversations'][$conversationId] ?? null;
        if (!$conversation) {
            return '';
        }
        $conversation['assigned_agent_id'] = $agentId;
        $store['conversations'][$conversationId] = $conversation;
        return (string) ($conversation['user_id'] ?? '');
    });
    if ($userId !== '') {
        simorgh_store_mutate('identity', function (array &$store) use ($userId, $agentId): void {
            $user = $store['users'][$userId] ?? null;
            if (!$user) {
                return;
            }
            $user['assigned_agent_id'] = $agentId;
            $store['users'][$userId] = $user;
        });
    }
}

function simorgh_agents_public(): array
{
    $store = simorgh_store_read('agents');
    $agents = array_values(array_filter($store['agents'], fn($agent) => empty($agent['removed_at'])));
    $now = time();
    foreach ($agents as &$agent) {
        $stamp = strtotime((string) ($agent['last_heartbeat'] ?? '')) ?: 0;
        $agent['online'] = $stamp > 0 && ($now - $stamp) <= 45;
        $agent['status'] = $agent['online'] ? (($agent['active_jobs'] ?? 0) > 0 ? 'busy' : 'online') : 'offline';
        $pending = count(array_filter($store['commands'], fn($command) => ($command['agent_id'] ?? '') === $agent['id'] && ($command['status'] ?? '') === 'pending'));
        $agent['pending_commands'] = $pending;
        $agent['stats'] = simorgh_agent_stats((string) $agent['id']);
        $agent = simorgh_agent_public_record($agent);
    }
    unset($agent);
    usort($agents, fn($a, $b) => strcmp((string) $b['last_heartbeat'], (string) $a['last_heartbeat']));
    return $agents;
}

function simorgh_agent_command(string $agentId, string $type, string $content, array $payload = []): array
{
    $id = arta_id();
    $command = [
        'id' => $id,
        'agent_id' => $agentId,
        'type' => $type,
        'content' => $content,
        'payload' => $payload,
        'status' => 'pending',
        'created_at' => arta_now(),
        'claimed_at' => null,
        'completed_at' => null,
        'response' => null,
    ];
    simorgh_store_mutate('agents', function (array &$store) use ($command): void {
        $store['commands'][$command['id']] = $command;
    });
    if (in_array($type, ['meeting', 'meeting_message', 'user_meeting_message'], true)) {
        simorgh_bridge_transport_command($command);
    }
    return $command;
}

function simorgh_bridge_transport_command(array $command): ?string
{
    $agentId = (string) ($command['agent_id'] ?? '');
    $content = trim((string) ($command['content'] ?? ''));
    if ($agentId === '' || $content === '') {
        return null;
    }
    $agentStore = simorgh_store_read('agents');
    $agent = $agentStore['agents'][$agentId] ?? null;
    if (!$agent || empty($agent['bridge_enabled']) || !empty($agent['removed_at'])) {
        return null;
    }
    $meetingId = (string) ($command['payload']['meeting_id'] ?? '');
    $requestId = arta_id();
    $jobId = arta_id();
    $now = arta_now();
    arta_mutate_state(function (array &$state) use ($requestId, $jobId, $agentId, $content, $meetingId, $command, $now): void {
        $state['requests'][$requestId] = [
            'id' => $requestId,
            'message' => $content,
            'status' => 'pending',
            'created_at' => $now,
            'claimed_at' => null,
            'answered_at' => null,
            'response' => null,
            'route' => 'assistant',
            'assigned_agent_id' => $agentId,
            'pinned_agent_id' => $agentId,
            'user_meeting_id' => $meetingId,
            'command_id' => (string) ($command['id'] ?? ''),
            'conversation_id' => '',
            'context' => [],
            'job_id' => $jobId,
            'model' => 'simorgh-1',
        ];
        $state['jobs'][$jobId] = [
            'id' => $jobId,
            'request_id' => $requestId,
            'kind' => 'agent-bridge',
            'title' => 'جلسهٔ زندهٔ سیمرغ',
            'status' => 'running',
            'progress' => 0.08,
            'message' => 'پیام جلسه به ایجنت منتقل شد.',
            'created_at' => $now,
            'updated_at' => $now,
            'logs' => [],
            'result' => null,
            'error' => null,
        ];
    });
    simorgh_store_mutate('agents', function (array &$store) use ($command, $requestId): void {
        $id = (string) ($command['id'] ?? '');
        if ($id === '' || empty($store['commands'][$id])) {
            return;
        }
        $store['commands'][$id]['status'] = 'transported';
        $store['commands'][$id]['transport_request_id'] = $requestId;
    });
    return $requestId;
}

function simorgh_agent_commands(string $agentId, bool $claim = false): array
{
    return simorgh_store_mutate('agents', function (array &$store) use ($agentId, $claim) {
        $now = time();
        if ($claim) {
            foreach ($store['commands'] as $id => $command) {
                if (($command['status'] ?? '') !== 'claimed' || ($command['agent_id'] ?? '') !== $agentId) {
                    continue;
                }
                $lease = strtotime((string) ($command['lease_expires_at'] ?? '')) ?: 0;
                if ($lease <= 0) {
                    $lease = (strtotime((string) ($command['claimed_at'] ?? '')) ?: $now) + SIMORGH_COMMAND_LEASE_SECONDS;
                }
                if ($lease >= $now) {
                    continue;
                }
                $command['status'] = 'pending';
                $command['claimed_at'] = null;
                $command['lease_expires_at'] = null;
                if (!empty($command['broadcast'])) {
                    $command['agent_id'] = '*';
                }
                $command['attempts'] = (int) ($command['attempts'] ?? 0) + 1;
                $store['commands'][$id] = $command;
            }
        }
        $items = [];
        foreach ($store['commands'] as $id => $command) {
            $assigned = (string) ($command['agent_id'] ?? '');
            if (($assigned !== $agentId && $assigned !== '*') || ($command['status'] ?? '') !== 'pending') {
                continue;
            }
            if ($claim) {
                if ($assigned === '*') {
                    $command['broadcast'] = true;
                }
                $command['agent_id'] = $agentId;
                $command['status'] = 'claimed';
                $command['claimed_at'] = arta_now();
                $command['lease_expires_at'] = gmdate('Y-m-d\TH:i:s\Z', $now + SIMORGH_COMMAND_LEASE_SECONDS);
                $store['commands'][$id] = $command;
            }
            $items[] = $command;
        }
        usort($items, fn($a, $b) => strcmp((string) $a['created_at'], (string) $b['created_at']));
        return $items;
    });
}

function simorgh_agent_renew_commands(string $agentId, array $commandIds): array
{
    $commandIds = array_values(array_filter(array_map('strval', $commandIds), fn($id) => preg_match('/^[a-f0-9]{8,32}$/', $id)));
    if (!$commandIds) {
        return [];
    }
    return simorgh_store_mutate('agents', function (array &$store) use ($agentId, $commandIds): array {
        $renewed = [];
        foreach ($commandIds as $commandId) {
            $command = $store['commands'][$commandId] ?? null;
            if (!$command || ($command['status'] ?? '') !== 'claimed' || ($command['agent_id'] ?? '') !== $agentId) {
                continue;
            }
            $command['lease_expires_at'] = gmdate('Y-m-d\TH:i:s\Z', time() + SIMORGH_COMMAND_LEASE_SECONDS);
            $store['commands'][$commandId] = $command;
            $renewed[] = $commandId;
        }
        return $renewed;
    });
}

function simorgh_complete_agent_command(string $agentId, string $commandId, string $response): ?array
{
    return simorgh_store_mutate('agents', function (array &$store) use ($agentId, $commandId, $response) {
        $command = $store['commands'][$commandId] ?? null;
        if (!$command || ($command['agent_id'] ?? '') !== $agentId) {
            return null;
        }
        $command['status'] = 'completed';
        $command['completed_at'] = arta_now();
        $command['response'] = $response;
        $store['commands'][$commandId] = $command;
        return $command;
    });
}

function simorgh_create_meeting(string $title, string $type = 'all', array $agentIds = [], string $message = ''): array
{
    $id = arta_id();
    $meeting = [
        'id' => $id,
        'title' => $title !== '' ? $title : 'جلسهٔ فوری سیمرغ',
        'type' => $type,
        'agent_ids' => array_values($agentIds),
        'status' => 'active',
        'created_at' => arta_now(),
        'closed_at' => null,
        'messages' => [],
    ];
    if ($message !== '') {
        $meeting['messages'][] = ['id' => arta_id(), 'role' => 'admin', 'content' => $message, 'created_at' => arta_now()];
    }
    simorgh_store_mutate('agents', function (array &$store) use ($meeting): void {
        $store['meetings'][$meeting['id']] = $meeting;
    });
    if ($type === 'all') {
        foreach (simorgh_agents_public() as $agent) {
            simorgh_agent_command($agent['id'], 'meeting', $message, ['meeting_id' => $meeting['id'], 'urgent' => true]);
        }
    } else {
        foreach ($agentIds as $agentId) {
            simorgh_agent_command($agentId, 'meeting', $message, ['meeting_id' => $meeting['id'], 'urgent' => true]);
        }
    }
    return $meeting;
}

function simorgh_meeting_add_message(string $meetingId, string $role, string $content, string $agentId = '', string $requestId = ''): ?array
{
    return simorgh_store_mutate('agents', function (array &$store) use ($meetingId, $role, $content, $agentId, $requestId) {
        $meeting = $store['meetings'][$meetingId] ?? null;
        if (!$meeting) {
            return null;
        }
        if ($requestId !== '') {
            foreach ($meeting['messages'] as $existing) {
                if (($existing['request_id'] ?? '') === $requestId && ($existing['role'] ?? '') === $role) {
                    return $existing;
                }
            }
        }
        $message = ['id' => arta_id(), 'role' => $role, 'content' => $content, 'created_at' => arta_now()];
        if ($agentId !== '') {
            $message['agent_id'] = $agentId;
        }
        if ($requestId !== '') {
            $message['request_id'] = $requestId;
        }
        $meeting['messages'][] = $message;
        $meeting['updated_at'] = arta_now();
        $store['meetings'][$meetingId] = $meeting;
        return $message;
    });
}

function simorgh_create_user_meeting(array $user, string $type, string $agentId = '', string $modelId = 'simorgh-1'): array
{
    $type = in_array($type, ['assistant', 'agent', 'group'], true) ? $type : 'assistant';
    $needsAgent = $type === 'agent' || $type === 'group';
    $agent = null;
    if ($needsAgent) {
        $store = simorgh_store_read('agents');
        $agent = $store['agents'][$agentId] ?? null;
        if (!$agent || !empty($agent['removed_at'])) {
            arta_error('ایجنت انتخاب‌شده در دسترس نیست.', 404);
        }
    }
    if ($type !== 'agent') {
        simorgh_assert_model_access($user, $modelId);
    }
    $id = arta_id();
    $now = arta_now();
    $agentName = (string) ($agent['name'] ?? $agentId);
    $title = $type === 'group'
        ? ('جلسهٔ سه‌نفره با سیمرغ و ' . $agentName)
        : ($type === 'agent' ? ('جلسه با ' . $agentName) : 'جلسهٔ یک‌به‌یک با سیمرغ');
    $meeting = [
        'id' => $id,
        'user_id' => $user['id'],
        'scope' => 'user',
        'title' => $title,
        'type' => $type === 'group' ? 'group' : ($type === 'agent' ? 'single' : 'assistant'),
        'meeting_kind' => $type,
        'agent_ids' => $needsAgent ? [$agentId] : [],
        'model' => $type === 'agent' ? null : $modelId,
        'conversation_id' => null,
        'agent_conversation_id' => null,
        'status' => 'active',
        'created_at' => $now,
        'updated_at' => $now,
        'closed_at' => null,
        'messages' => [],
    ];
    simorgh_store_mutate('agents', function (array &$store) use ($meeting): void {
        $store['meetings'][$meeting['id']] = $meeting;
    });
    return $meeting;
}

function simorgh_user_meeting_conversation(array $user, string $meetingId, string $field, string $modelId, string $title): string
{
    $store = simorgh_store_read('agents');
    $meeting = $store['meetings'][$meetingId] ?? null;
    $existing = (string) ($meeting[$field] ?? '');
    if ($existing !== '') {
        return $existing;
    }
    $conversation = simorgh_create_conversation(
        (string) $user['id'],
        $modelId,
        $title,
        ['source' => 'meeting', 'meeting_id' => $meetingId, 'meeting_channel' => $field]
    );
    simorgh_store_mutate('agents', function (array &$store) use ($meetingId, $field, $conversation): void {
        if (empty($store['meetings'][$meetingId])) {
            return;
        }
        $store['meetings'][$meetingId][$field] = $conversation['id'];
        $store['meetings'][$meetingId]['updated_at'] = arta_now();
    });
    return (string) $conversation['id'];
}

function simorgh_user_meeting_track_request(string $requestId, string $meetingId): void
{
    if ($requestId === '') {
        return;
    }
    arta_mutate_state(function (array &$state) use ($requestId, $meetingId): void {
        if (!empty($state['requests'][$requestId])) {
            $state['requests'][$requestId]['user_meeting_id'] = $meetingId;
        }
    });
}

function simorgh_user_meeting_post(array $user, string $meetingId, string $content): array
{
    $content = trim($content);
    if ($content === '') {
        arta_error('متن پیام خالی است.');
    }
    $store = simorgh_store_read('agents');
    $meeting = $store['meetings'][$meetingId] ?? null;
    if (!$meeting || ($meeting['user_id'] ?? '') !== $user['id'] || ($meeting['scope'] ?? '') !== 'user') {
        arta_error('جلسه پیدا نشد.', 404);
    }
    if (($meeting['status'] ?? '') !== 'active') {
        arta_error('این جلسه بسته شده است.');
    }
    $content = function_exists('mb_substr') ? mb_substr($content, 0, 8000) : substr($content, 0, 8000);
    $kind = (string) ($meeting['meeting_kind'] ?? 'assistant');
    $agentId = (string) ($meeting['agent_ids'][0] ?? '');
    if (($kind === 'agent' || $kind === 'group') && $agentId === '') {
        arta_error('ایجنت این جلسه مشخص نیست.');
    }
    $model = (string) ($meeting['model'] ?? 'simorgh-1');
    $title = (string) ($meeting['title'] ?? 'جلسهٔ سیمرغ');

    if ($kind === 'agent') {
        $conversationId = simorgh_user_meeting_conversation($user, $meetingId, 'agent_conversation_id', $model, $title);
        $sent = simorgh_send_user_message($user, $conversationId, $content, [], 'assistant', $agentId);
        $requestId = (string) ($sent['request_id'] ?? '');
        simorgh_user_meeting_track_request($requestId, $meetingId);
        $message = simorgh_meeting_add_message($meetingId, 'user', $content, '', $requestId);
        return ['message' => $message, 'job' => $sent['job'] ?? null, 'request_id' => $requestId, 'usage' => $sent['usage'] ?? null];
    }

    if ($kind === 'group') {
        // The user speaks once in the room.  The same text is delivered to
        // Simorgh's Worker and, as an isolated bridge Job, to the named Agent.
        $conversationId = simorgh_user_meeting_conversation($user, $meetingId, 'conversation_id', $model, $title);
        $assistant = simorgh_send_user_message($user, $conversationId, $content, [], 'worker');
        $assistantRequestId = (string) ($assistant['request_id'] ?? '');
        simorgh_user_meeting_track_request($assistantRequestId, $meetingId);

        $agentConversationId = simorgh_user_meeting_conversation($user, $meetingId, 'agent_conversation_id', $model, $title . ' · ایجنت');
        $sentAgent = simorgh_send_user_message($user, $agentConversationId, $content, [], 'assistant', $agentId);
        $agentRequestId = (string) ($sentAgent['request_id'] ?? '');
        simorgh_user_meeting_track_request($agentRequestId, $meetingId);

        $message = simorgh_meeting_add_message($meetingId, 'user', $content, '', $assistantRequestId);
        return [
            'message' => $message,
            'job' => $assistant['job'] ?? null,
            'request_id' => $assistantRequestId,
            'agent_request_id' => $agentRequestId,
            'agent_job' => $sentAgent['job'] ?? null,
            'usage' => $assistant['usage'] ?? null,
        ];
    }

    $conversationId = simorgh_user_meeting_conversation($user, $meetingId, 'conversation_id', $model, $title);
    $sent = simorgh_send_user_message($user, $conversationId, $content, [], 'assistant');
    $requestId = (string) ($sent['request_id'] ?? '');
    simorgh_user_meeting_track_request($requestId, $meetingId);
    $message = simorgh_meeting_add_message($meetingId, 'user', $content, '', $requestId);
    return ['message' => $message, 'job' => $sent['job'] ?? null, 'request_id' => $requestId, 'usage' => $sent['usage'] ?? null];
}

function simorgh_content_create(string $type, string $title, string $prompt, string $createdBy = 'admin'): array
{
    $id = arta_id();
    $item = [
        'id' => $id,
        'type' => $type,
        'title' => $title,
        'prompt' => $prompt,
        'status' => 'draft',
        'created_by' => $createdBy,
        'created_at' => arta_now(),
        'file_id' => null,
        'url' => null,
        'gofile_url' => null,
        'notes' => '',
    ];
    simorgh_store_mutate('content', function (array &$store) use ($item): void {
        $store['items'][$item['id']] = $item;
    });
    return $item;
}

function simorgh_gofile_upload(string $path, string $filename, string $mime = 'application/octet-stream'): array
{
    if (!is_file($path)) {
        throw new RuntimeException('فایل محتوا روی سرور پیدا نشد.');
    }
    $settings = simorgh_settings();
    $token = trim((string) ($settings['gofile_token'] ?? ''));
    if ($token === '') {
        $token = trim((string) (getenv('GOFILE_TOKEN') ?: ''));
    }
    if ($token === '') {
        $token = trim((string) ($settings['gofile_guest_token'] ?? ''));
    }
    $folderId = trim((string) ($settings['gofile_folder_id'] ?? ''));
    $url = 'https://upload.gofile.io/uploadfile';
    $raw = '';
    $status = 0;
    if (function_exists('curl_init')) {
        $post = ['file' => new CURLFile($path, $mime, $filename)];
        if ($folderId !== '') {
            $post['folderId'] = $folderId;
        }
        $headers = [];
        if ($token !== '') {
            $headers[] = 'Authorization: Bearer ' . $token;
        }
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $post,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 15,
            CURLOPT_TIMEOUT => 180,
        ]);
        $raw = (string) curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);
        if ($raw === '' && $curlError !== '') {
            throw new RuntimeException('ارتباط با GoFile برقرار نشد: ' . $curlError);
        }
    } else {
        $size = (int) filesize($path);
        if ($size > 52428800) {
            throw new RuntimeException('برای آپلود فایل حجیم، افزونهٔ cURL در PHP لازم است.');
        }
        $boundary = '----Simorgh' . bin2hex(random_bytes(12));
        $body = '';
        if ($folderId !== '') {
            $body .= "--{$boundary}\r\nContent-Disposition: form-data; name=\"folderId\"\r\n\r\n{$folderId}\r\n";
        }
        $body .= "--{$boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" . addslashes($filename) . "\"\r\n";
        $body .= "Content-Type: {$mime}\r\n\r\n";
        $body .= (string) file_get_contents($path) . "\r\n--{$boundary}--\r\n";
        $headers = [
            'Content-Type: multipart/form-data; boundary=' . $boundary,
            'Content-Length: ' . strlen($body),
        ];
        if ($token !== '') {
            $headers[] = 'Authorization: Bearer ' . $token;
        }
        $context = stream_context_create(['http' => [
            'method' => 'POST',
            'header' => implode("\r\n", $headers),
            'content' => $body,
            'timeout' => 180,
            'ignore_errors' => true,
        ]]);
        $raw = (string) @file_get_contents($url, false, $context);
        $statusLine = $http_response_header[0] ?? '';
        if (preg_match('/\s(\d{3})\s/', $statusLine, $matches)) {
            $status = (int) $matches[1];
        }
    }
    $decoded = $raw !== '' ? json_decode($raw, true) : null;
    if (!is_array($decoded)) {
        throw new RuntimeException('پاسخ GoFile قابل خواندن نبود' . ($status ? ' (HTTP ' . $status . ')' : '') . '.');
    }
    $apiStatus = (string) ($decoded['status'] ?? '');
    if ($apiStatus !== '' && !in_array($apiStatus, ['ok', 'success'], true)) {
        throw new RuntimeException('GoFile: ' . ($decoded['message'] ?? $apiStatus));
    }
    $data = is_array($decoded['data'] ?? null) ? $decoded['data'] : $decoded;
    $link = (string) ($data['downloadPage'] ?? $data['downloadUrl'] ?? $data['url'] ?? $data['link'] ?? '');
    if ($link === '') {
        throw new RuntimeException('GoFile پیوند دانلود را برنگرداند.');
    }
    if (!empty($data['guestToken']) || !empty($data['parentFolder']) || !empty($data['folderId'])) {
        simorgh_store_mutate('admin', function (array &$store) use ($data): void {
            if (!empty($data['guestToken'])) {
                $store['settings']['gofile_guest_token'] = (string) $data['guestToken'];
            }
            if (empty($store['settings']['gofile_folder_id'])) {
                $store['settings']['gofile_folder_id'] = (string) ($data['parentFolder'] ?? $data['folderId'] ?? '');
            }
        });
    }
    return ['url' => $link, 'data' => $data, 'status' => $status];
}

function simorgh_autopilot_tick(string $agentId): ?array
{
    $settings = simorgh_settings();
    if (empty($settings['content_autopilot'])) {
        return null;
    }
    $last = strtotime((string) ($settings['content_autopilot_last'] ?? '')) ?: 0;
    if ($last > 0 && time() - $last < 21600) {
        return null;
    }
    $prompt = 'یک ویدیوی کوتاه و خلاقانه برای معرفی سیمرغ بساز؛ برند سیمرغ، رنگ بنفش و فیروزه‌ای، زیرنویس فارسی، خروجی مناسب اینستاگرام و در پایان لینک GoFile را گزارش کن.';
    $item = simorgh_content_create('video', 'ویدیوی خودکار سیمرغ', $prompt, 'autopilot');
    $command = simorgh_agent_command($agentId, 'content_produce', $prompt, [
        'content_id' => $item['id'],
        'content_type' => 'video',
        'title' => $item['title'],
        'prompt' => $prompt,
        'autonomous' => true,
    ]);
    simorgh_store_mutate('admin', function (array &$store): void {
        $store['settings']['content_autopilot_last'] = arta_now();
    });
    return $command;
}

function simorgh_agent_content_response(array $command, array $body, string $response): ?array
{
    $contentId = (string) ($command['payload']['content_id'] ?? '');
    if ($contentId === '') {
        return null;
    }
    $autonomous = !empty($command['payload']['autonomous']);
    $item = simorgh_store_mutate('content', function (array &$store) use ($contentId, $body, $response, $autonomous) {
        $item = $store['items'][$contentId] ?? null;
        if (!$item) {
            return null;
        }
        foreach (['gofile_url', 'url', 'file_id', 'notes'] as $key) {
            if (!empty($body[$key]) && is_string($body[$key])) {
                $item[$key] = $body[$key];
            }
        }
        if (empty($item['gofile_url']) && preg_match('#https?://[^\s]+#', $response, $matches)) {
            $candidate = trim($matches[0], "\"'<>)");
            if (str_contains($candidate, 'gofile.io')) {
                $item['gofile_url'] = $candidate;
            }
        }
        if (empty($item['notes'])) {
            $item['notes'] = $response;
        }
        $item['status'] = !empty($body['status']) ? (string) $body['status'] : 'ready';
        $item['updated_at'] = arta_now();
        $store['items'][$contentId] = $item;
        return $item;
    });
    if ($item && $autonomous && !empty($item['gofile_url'])) {
        simorgh_notify('محتوای تازهٔ سیمرغ', (string) ($item['title'] ?? 'محتوای تازه'), [], (string) $item['gofile_url']);
    }
    return $item;
}

function simorgh_notify(string $title, string $body, array $userIds = [], string $url = ''): array
{
    $id = arta_id();
    $notification = [
        'id' => $id,
        'title' => $title,
        'body' => $body,
        'url' => $url,
        'user_ids' => array_values($userIds),
        'created_at' => arta_now(),
    ];
    simorgh_store_mutate('content', function (array &$store) use ($notification): void {
        $store['notifications'][$notification['id']] = $notification;
    });
    return $notification;
}
