<?php
declare(strict_types=1);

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
        'agents' => ['agents' => [], 'commands' => [], 'meetings' => []],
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
    static $cached = null;
    static $loaded = false;
    if ($loaded) {
        return $cached;
    }
    $loaded = true;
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
    $cached = $context;
    return $cached;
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
    static $cached = null;
    static $loaded = false;
    if ($loaded) {
        return $cached;
    }
    $loaded = true;
    $token = (string) ($_COOKIE[SIMORGH_ADMIN_COOKIE] ?? '');
    if ($token === '') {
        return null;
    }
    $key = hash('sha256', $token);
    $store = simorgh_store_read('admin');
    $session = $store['sessions'][$key] ?? null;
    if (!$session || (int) ($session['expires_at'] ?? 0) < time()) {
        return null;
    }
    $cached = ['session' => $session, 'session_key' => $key];
    return $cached;
}

function simorgh_require_admin(): array
{
    $context = simorgh_admin_context();
    if (!$context) {
        arta_error('ورود مدیریت لازم است.', 401);
    }
    return $context;
}

function simorgh_require_admin_csrf(): void
{
    $context = simorgh_require_admin();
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

function simorgh_append_assistant_message(string $requestId, string $answer, array $result): void
{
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
        simorgh_meeting_add_message($meetingId, 'assistant', $answer, '', $requestId);
    }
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

function simorgh_send_user_message(array $user, string $conversationId, string $content, array $fileIds = [], string $route = 'auto'): array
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
    $requestedRoute = in_array($route, ['auto', 'assistant', 'worker'], true) ? $route : 'auto';
    if ($requestedRoute === 'auto') {
        // Restore the historical ARTA execution path in its Simorgh form:
        // while a tool-using Agent Bridge is online, the command goes to that
        // agent.  Otherwise the authenticated Worker pool remains the fallback.
        $requestedRoute = arta_online(arta_read_state(), 120) ? 'assistant' : 'worker';
    }
    $route = $requestedRoute;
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
    $job = arta_mutate_state(function (array &$state) use ($requestId, $jobId, $message, $user, $conversation, $modelId, $model, $now, $assignedAgentId, $route) {
        $state['requests'][$requestId] = [
            'id' => $requestId,
            'message' => $message['content'],
            'file_id' => $message['file_ids'][0] ?? null,
            'subtitle_file_id' => null,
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
            'claimed_by' => '',
            'route' => $route,
            'attempts' => 0,
            'lease_expires_at' => null,
        ];
        $state['jobs'][$jobId] = [
            'id' => $jobId,
            'request_id' => $requestId,
            'user_id' => $user['id'],
            'kind' => 'simorgh-chat',
            'title' => $model['name'],
            'status' => 'running',
            'progress' => 0.08,
            'message' => $route === 'assistant' ? 'دستور برای Agent ابزارمند سیمرغ ارسال شد…' : 'پیام برای سیمرغ ارسال شد…',
            'created_at' => $now,
            'updated_at' => $now,
            'logs' => [
                ['at' => $now, 'message' => $route === 'assistant' ? 'مسیر اجرایی: Agent Bridge؛ ساخت خروجی با ابزارهای واقعی' : 'پیام کاربر در سیمرغ ثبت شد'],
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

function simorgh_agent_public_record(array $agent): array
{
    unset($agent['api_token_hash'], $agent['metrics_events']);
    return $agent;
}

function simorgh_agent_register(array $payload): array
{
    $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($payload['agent_id'] ?? ''));
    if ($agentId === '') {
        $agentId = 'simorgh-agent-' . substr(arta_id(), 0, 8);
    }
    $now = arta_now();
    return simorgh_store_mutate('agents', function (array &$store) use ($agentId, $payload, $now) {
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
        $agent['last_heartbeat'] = $now;
        $agent['removed_at'] = null;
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
            } else {
                $request['status'] = 'pending';
                $request['dispatch_reason'] = 'lease_expired';
                $expired++;
            }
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
        $leases = [];
        foreach ($state['requests'] as $request) {
            if (($request['status'] ?? '') === 'claimed' && !empty($request['claimed_by'])) {
                $leases[(string) $request['claimed_by']] = ($leases[(string) $request['claimed_by']] ?? 0) + 1;
            }
        }
        $available = [];
        foreach ($online as $agentId => $agent) {
            $capacity = max(1, (int) ($agent['capacity'] ?? 1));
            $busy = max((int) ($leases[$agentId] ?? 0), (int) ($agent['active_jobs'] ?? 0));
            $available[$agentId] = max(0, $capacity - $busy);
        }

        $pendingIds = array_keys(array_filter($state['requests'], fn($request) => ($request['status'] ?? '') === 'pending'));
        usort($pendingIds, function ($a, $b) use ($state) {
            return strcmp((string) ($state['requests'][$a]['created_at'] ?? ''), (string) ($state['requests'][$b]['created_at'] ?? ''));
        });
        $assigned = 0;
        foreach ($pendingIds as $requestId) {
            $request = $state['requests'][$requestId];
            if (($request['route'] ?? 'worker') === 'assistant') {
                continue;
            }
            $current = (string) ($request['assigned_agent_id'] ?? '');
            if ($current !== '' && isset($online[$current])) {
                continue;
            }
            if ($current !== '' && !isset($online[$current])) {
                $request['assigned_agent_id'] = '';
                $request['dispatch_reason'] = 'worker_offline';
            }
            $excluded = array_map('strval', is_array($request['excluded_agent_ids'] ?? null) ? $request['excluded_agent_ids'] : []);
            $conversation = $chatStore['conversations'][$request['conversation_id'] ?? ''] ?? null;
            $user = $identityStore['users'][$request['user_id'] ?? ''] ?? null;
            $sticky = (string) ($user['assigned_agent_id'] ?? '');
            if ($sticky === '' && $conversation) {
                $sticky = (string) ($conversation['assigned_agent_id'] ?? '');
            }
            if ($sticky !== '' && in_array($sticky, $excluded, true)) {
                $sticky = '';
            }
            $target = '';
            $reason = '';
            if ($sticky !== '' && isset($online[$sticky])) {
                if (($available[$sticky] ?? 0) > 0) {
                    $target = $sticky;
                    $reason = 'sticky_user';
                }
            } else {
                $candidates = array_values(array_filter(array_keys($online), function ($agentId) use ($available, $excluded) {
                    return ($available[$agentId] ?? 0) > 0 && !in_array($agentId, $excluded, true);
                }));
                if (!$candidates && $excluded) {
                    // Exclusion is a preference for failover, not a dead end:
                    // when every eligible Worker has already tried, allow a
                    // fresh attempt instead of leaving the Job queued forever.
                    $excluded = [];
                    $request['excluded_agent_ids'] = [];
                    $candidates = array_values(array_filter(array_keys($online), function ($agentId) use ($available) {
                        return ($available[$agentId] ?? 0) > 0;
                    }));
                    $reason = 'retry_all_workers';
                }
                if ($candidates) {
                    usort($candidates, function ($a, $b) use ($available, $online) {
                        $freeA = $available[$a] ?? 0;
                        $freeB = $available[$b] ?? 0;
                        $ratioA = $freeA / max(1, (int) ($online[$a]['capacity'] ?? 1));
                        $ratioB = $freeB / max(1, (int) ($online[$b]['capacity'] ?? 1));
                        if ($ratioA === $ratioB) {
                            return $freeB <=> $freeA;
                        }
                        return $ratioB <=> $ratioA;
                    });
                    $target = $candidates[0];
                    if ($reason === '') {
                        $reason = $sticky !== '' ? 'sticky_failover' : 'least_loaded';
                    }
                }
            }
            if ($target === '') {
                $state['requests'][$requestId] = $request;
                continue;
            }
            $request['assigned_agent_id'] = $target;
            $request['assigned_at'] = arta_now();
            $request['dispatch_reason'] = $reason;
            $request['excluded_agent_ids'] = $excluded;
            $state['requests'][$requestId] = $request;
            $available[$target] = max(0, ($available[$target] ?? 0) - 1);
            $assigned++;
        }
        $queued = count(array_filter($state['requests'], fn($request) => ($request['status'] ?? '') === 'pending'));
        $activeLeases = count(array_filter($state['requests'], fn($request) => ($request['status'] ?? '') === 'claimed'));
        return [
            'online_workers' => count($online),
            'queued' => $queued,
            'active_leases' => $activeLeases,
            'assigned_now' => $assigned,
            'expired_leases' => $expired,
            'failed' => $failed,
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
    return $command;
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
    $type = $type === 'agent' ? 'agent' : 'assistant';
    $agent = null;
    if ($type === 'agent') {
        $store = simorgh_store_read('agents');
        $agent = $store['agents'][$agentId] ?? null;
        if (!$agent || !empty($agent['removed_at'])) {
            arta_error('ایجنت انتخاب‌شده در دسترس نیست.', 404);
        }
    } else {
        simorgh_assert_model_access($user, $modelId);
    }
    $id = arta_id();
    $now = arta_now();
    $meeting = [
        'id' => $id,
        'user_id' => $user['id'],
        'scope' => 'user',
        'title' => $type === 'agent' ? ('جلسه با ' . ($agent['name'] ?? $agentId)) : 'جلسهٔ یک‌به‌یک با سیمرغ',
        'type' => $type === 'agent' ? 'single' : 'assistant',
        'meeting_kind' => $type,
        'agent_ids' => $type === 'agent' ? [$agentId] : [],
        'model' => $type === 'assistant' ? $modelId : null,
        'conversation_id' => null,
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
    if (($meeting['meeting_kind'] ?? '') === 'agent') {
        $agentId = (string) ($meeting['agent_ids'][0] ?? '');
        if ($agentId === '') {
            arta_error('ایجنت این جلسه مشخص نیست.');
        }
        $message = simorgh_meeting_add_message($meetingId, 'user', $content);
        $command = simorgh_agent_command($agentId, 'user_meeting_message', $content, [
            'meeting_id' => $meetingId,
            'urgent' => true,
            'user_name' => $user['name'] ?? '',
        ]);
        return ['message' => $message, 'command' => $command];
    }
    $conversationId = (string) ($meeting['conversation_id'] ?? '');
    if ($conversationId === '') {
        $conversation = simorgh_create_conversation(
            (string) $user['id'],
            (string) ($meeting['model'] ?? 'simorgh-1'),
            (string) $meeting['title'],
            ['source' => 'meeting', 'meeting_id' => $meetingId]
        );
        $conversationId = $conversation['id'];
        simorgh_store_mutate('agents', function (array &$store) use ($meetingId, $conversationId): void {
            $meeting = $store['meetings'][$meetingId];
            $meeting['conversation_id'] = $conversationId;
            $store['meetings'][$meetingId] = $meeting;
        });
    }
    $sent = simorgh_send_user_message($user, $conversationId, $content, [], 'assistant');
    $requestId = (string) ($sent['request_id'] ?? '');
    if ($requestId !== '') {
        arta_mutate_state(function (array &$state) use ($requestId, $meetingId): void {
            if (!empty($state['requests'][$requestId])) {
                $state['requests'][$requestId]['user_meeting_id'] = $meetingId;
            }
        });
    }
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
