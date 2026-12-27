<?php
declare(strict_types=1);

function simorgh_client_ip(): string
{
    return substr((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown'), 0, 80);
}

function simorgh_check_login_rate(string $identity): void
{
    $key = hash('sha256', simorgh_client_ip() . '|' . strtolower($identity));
    $allowed = simorgh_store_mutate('identity', function (array &$store) use ($key) {
        $now = time();
        $attempt = $store['login_attempts'][$key] ?? ['count' => 0, 'started_at' => $now];
        if ($now >= (int) $attempt['started_at'] + 900) {
            $attempt = ['count' => 0, 'started_at' => $now];
        }
        if ((int) $attempt['count'] >= 10) {
            return false;
        }
        $attempt['count'] = (int) $attempt['count'] + 1;
        $store['login_attempts'][$key] = $attempt;
        return true;
    });
    if (!$allowed) {
        arta_error('تلاش‌های ورود زیاد شد؛ کمی بعد دوباره تلاش کن.', 429);
    }
}

function simorgh_clear_login_rate(string $identity): void
{
    $key = hash('sha256', simorgh_client_ip() . '|' . strtolower($identity));
    simorgh_store_mutate('identity', function (array &$store) use ($key): void {
        unset($store['login_attempts'][$key]);
    });
}

function simorgh_google_verify(string $credential): array
{
    $settings = simorgh_settings();
    $clientId = trim((string) ($settings['google_client_id'] ?? ''));
    if ($clientId === '') {
        arta_error('ورود با گوگل هنوز توسط مدیریت تنظیم نشده است.', 503);
    }
    $url = 'https://oauth2.googleapis.com/tokeninfo?id_token=' . rawurlencode($credential);
    $context = stream_context_create(['http' => ['timeout' => 12, 'ignore_errors' => true]]);
    $raw = @file_get_contents($url, false, $context);
    $data = $raw ? json_decode($raw, true) : null;
    if (!is_array($data) || ($data['aud'] ?? '') !== $clientId || ($data['email_verified'] ?? '') !== 'true') {
        arta_error('توکن گوگل معتبر نیست.', 401);
    }
    if (empty($data['email']) || empty($data['sub'])) {
        arta_error('اطلاعات حساب گوگل کامل نیست.', 401);
    }
    return $data;
}

function simorgh_find_user_by_email(string $email): ?array
{
    $store = simorgh_store_read('identity');
    foreach ($store['users'] as $user) {
        if (strtolower((string) ($user['email'] ?? '')) === strtolower($email)) {
            return $user;
        }
    }
    return null;
}

function simorgh_create_user(string $name, string $email, string $password = '', string $googleSub = ''): array
{
    $email = strtolower(trim($email));
    if (simorgh_find_user_by_email($email)) {
        arta_error('این ایمیل قبلاً ثبت شده است؛ وارد شو.', 409);
    }
    $id = arta_id();
    $user = [
        'id' => $id,
        'name' => $name,
        'email' => $email,
        'password_hash' => $password !== '' ? password_hash($password, PASSWORD_DEFAULT) : '',
        'google_sub' => $googleSub,
        'role' => 'user',
        'status' => 'active',
        'plan' => 'free',
        'plan_expires_at' => null,
        'limit_overrides' => [],
        'assigned_agent_id' => '',
        'created_at' => arta_now(),
        'last_seen' => arta_now(),
    ];
    simorgh_store_mutate('identity', function (array &$store) use ($user): void {
        $store['users'][$user['id']] = $user;
    });
    return $user;
}

function simorgh_auth_payload(array $user): array
{
    $session = simorgh_create_session((string) $user['id']);
    return [
        'authenticated' => true,
        'user' => simorgh_public_user($user),
        'csrf' => $session['csrf'],
        'expires_at' => $session['expires_at'],
    ];
}

function simorgh_export_conversation(array $conversation, string $format): void
{
    $messages = simorgh_conversation_messages((string) $conversation['id']);
    $title = (string) ($conversation['title'] ?? 'گفت‌وگوی سیمرغ');
    if ($format === 'json') {
        $body = json_encode(['conversation' => $conversation, 'messages' => $messages], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
        $type = 'application/json; charset=utf-8';
        $extension = 'json';
    } elseif ($format === 'txt') {
        $lines = [$title, str_repeat('=', 40), ''];
        foreach ($messages as $message) {
            $lines[] = (($message['role'] ?? '') === 'user' ? 'شما' : 'سیمرغ') . ' — ' . ($message['created_at'] ?? '');
            $lines[] = (string) ($message['content'] ?? '');
            $lines[] = '';
        }
        $body = implode("\n", $lines);
        $type = 'text/plain; charset=utf-8';
        $extension = 'txt';
    } else {
        $lines = ['# ' . $title, ''];
        foreach ($messages as $message) {
            $lines[] = '## ' . (($message['role'] ?? '') === 'user' ? 'شما' : 'سیمرغ');
            $lines[] = '';
            $lines[] = (string) ($message['content'] ?? '');
            $lines[] = '';
        }
        $body = implode("\n", $lines);
        $type = 'text/markdown; charset=utf-8';
        $extension = 'md';
    }
    header('Content-Type: ' . $type);
    header('Cache-Control: no-store');
    header('Content-Disposition: attachment; filename="simorgh-' . $conversation['id'] . '.' . $extension . '"');
    echo $body;
    exit;
}

function simorgh_receipt_upload(array $user, string $requestId): array
{
    $billing = simorgh_store_read('billing');
    $request = $billing['subscriptions'][$requestId] ?? null;
    if (!$request || ($request['user_id'] ?? '') !== $user['id']) {
        arta_error('درخواست اشتراک پیدا نشد.', 404);
    }
    if (!isset($_FILES['receipt']) || !is_array($_FILES['receipt'])) {
        arta_error('فایل رسید ارسال نشد.');
    }
    $upload = $_FILES['receipt'];
    if (($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        arta_error('آپلود رسید انجام نشد.');
    }
    $extension = strtolower(pathinfo((string) $upload['name'], PATHINFO_EXTENSION));
    if (!in_array($extension, ['jpg', 'jpeg', 'png', 'webp', 'pdf'], true)) {
        arta_error('فرمت رسید باید JPG، PNG، WEBP یا PDF باشد.');
    }
    $size = (int) ($upload['size'] ?? 0);
    if ($size <= 0 || $size > 10485760) {
        arta_error('حجم رسید باید کمتر از ۱۰ مگابایت باشد.', 413);
    }
    $directory = arta_data_dir() . '/receipts';
    if (!is_dir($directory)) {
        @mkdir($directory, 0750, true);
    }
    $id = arta_id();
    $path = $directory . '/' . $id . '.' . $extension;
    if (!@move_uploaded_file((string) $upload['tmp_name'], $path)) {
        arta_error('ذخیرهٔ رسید انجام نشد.', 500);
    }
    @chmod($path, 0640);
    $receipt = [
        'id' => $id,
        'request_id' => $requestId,
        'user_id' => $user['id'],
        'path' => $path,
        'name' => basename((string) $upload['name']),
        'extension' => $extension,
        'size_bytes' => $size,
        'created_at' => arta_now(),
    ];
    simorgh_store_mutate('billing', function (array &$store) use ($receipt, $requestId): void {
        $store['receipts'][$receipt['id']] = $receipt;
        $request = $store['subscriptions'][$requestId];
        $request['receipt_id'] = $receipt['id'];
        $request['status'] = 'receipt_submitted';
        $request['updated_at'] = arta_now();
        $store['subscriptions'][$requestId] = $request;
    });
    return $receipt;
}

function simorgh_handle_platform_routes(string $method, string $path): bool
{
    if (function_exists('simorgh_handle_studio_routes') && simorgh_handle_studio_routes($method, $path)) {
        return true;
    }

    // Public configuration and authentication.
    if ($method === 'GET' && $path === '/api/auth/config') {
        $settings = simorgh_settings();
        arta_json([
            'registration_enabled' => true,
            'google_client_id' => (string) ($settings['google_client_id'] ?? ''),
            'brand' => 'سیمرغ',
        ]);
    }

    if ($method === 'POST' && $path === '/api/auth/register') {
        $body = arta_body();
        $name = trim((string) ($body['name'] ?? ''));
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        if (function_exists('mb_strlen') ? mb_strlen($name) < 2 : strlen($name) < 2) {
            arta_error('نام را کامل وارد کن.');
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            arta_error('ایمیل معتبر نیست.');
        }
        if (strlen($password) < 8) {
            arta_error('رمز عبور باید حداقل ۸ نویسه باشد.');
        }
        simorgh_check_login_rate($email);
        $user = simorgh_create_user($name, $email, $password);
        simorgh_clear_login_rate($email);
        arta_json(simorgh_auth_payload($user), 201);
    }

    if ($method === 'POST' && $path === '/api/auth/login') {
        $body = arta_body();
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        simorgh_check_login_rate($email);
        $user = simorgh_find_user_by_email($email);
        if (!$user || empty($user['password_hash']) || !password_verify($password, (string) $user['password_hash'])) {
            arta_error('ایمیل یا رمز عبور درست نیست.', 401);
        }
        if (($user['status'] ?? 'active') === 'blocked') {
            arta_error('این حساب مسدود شده است.', 403);
        }
        simorgh_clear_login_rate($email);
        arta_json(simorgh_auth_payload($user));
    }

    if ($method === 'POST' && $path === '/api/auth/google') {
        $body = arta_body();
        $profile = simorgh_google_verify((string) ($body['credential'] ?? ''));
        $email = strtolower((string) $profile['email']);
        $user = simorgh_find_user_by_email($email);
        if (!$user) {
            $user = simorgh_create_user((string) ($profile['name'] ?? 'کاربر سیمرغ'), $email, '', (string) $profile['sub']);
        }
        if (($user['status'] ?? 'active') === 'blocked') {
            arta_error('این حساب مسدود شده است.', 403);
        }
        arta_json(simorgh_auth_payload($user));
    }

    if ($method === 'GET' && $path === '/api/auth/me') {
        $context = simorgh_auth_context();
        if (!$context) {
            arta_json(['authenticated' => false]);
        }
        if (($context['user']['status'] ?? 'active') === 'blocked') {
            arta_json(['authenticated' => false, 'blocked' => true]);
        }
        arta_json([
            'authenticated' => true,
            'user' => simorgh_public_user($context['user']),
            'csrf' => $context['session']['csrf'],
            'expires_at' => $context['session']['expires_at'],
        ]);
    }

    if ($method === 'POST' && $path === '/api/auth/logout') {
        simorgh_require_user();
        simorgh_require_csrf();
        simorgh_logout_user();
        arta_json(['ok' => true]);
    }

    if (($method === 'PATCH' || $method === 'POST') && $path === '/api/auth/profile') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        $updated = simorgh_store_mutate('identity', function (array &$store) use ($user, $body) {
            $record = $store['users'][$user['id']];
            $name = trim((string) ($body['name'] ?? $record['name']));
            if ($name !== '') {
                $record['name'] = function_exists('mb_substr') ? mb_substr($name, 0, 100) : substr($name, 0, 100);
            }
            $password = (string) ($body['password'] ?? '');
            if ($password !== '') {
                if (strlen($password) < 8) {
                    arta_error('رمز عبور باید حداقل ۸ نویسه باشد.');
                }
                $record['password_hash'] = password_hash($password, PASSWORD_DEFAULT);
            }
            $store['users'][$record['id']] = $record;
            return $record;
        });
        arta_json(['user' => simorgh_public_user($updated)]);
    }

    if ($method === 'GET' && $path === '/api/models') {
        $user = simorgh_current_user();
        $models = [];
        foreach (simorgh_model_catalog() as $modelId => $model) {
            $model['allowed'] = !$user || ($model['tier'] !== 'pro_max' || simorgh_effective_plan($user) === 'pro_max');
            if ($user) {
                $model['usage'] = simorgh_usage_snapshot((string) $user['id'], $modelId);
            }
            $models[] = $model;
        }
        arta_json(['models' => $models, 'window_seconds' => SIMORGH_USAGE_WINDOW]);
    }

    if ($method === 'GET' && $path === '/api/bootstrap') {
        $user = simorgh_require_user();
        $models = [];
        foreach (simorgh_model_catalog() as $modelId => $model) {
            $model['allowed'] = $model['tier'] !== 'pro_max' || simorgh_effective_plan($user) === 'pro_max';
            $model['usage'] = simorgh_usage_snapshot((string) $user['id'], $modelId);
            $models[] = $model;
        }
        $content = simorgh_store_read('content');
        $notifications = array_values(array_filter($content['notifications'], function ($item) use ($user) {
            $targets = $item['user_ids'] ?? [];
            return !$targets || in_array($user['id'], $targets, true);
        }));
        usort($notifications, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json([
            'brand' => 'سیمرغ',
            'user' => simorgh_public_user($user),
            'models' => $models,
            'conversations' => simorgh_user_conversations((string) $user['id']),
            'notifications' => array_slice($notifications, 0, 20),
            'agent_options' => simorgh_agent_option_catalog(),
            'settings' => [
                'subscriptions_enabled' => (bool) (simorgh_settings()['subscriptions_enabled'] ?? false),
                'google_client_id' => (string) (simorgh_settings()['google_client_id'] ?? ''),
            ],
            'bridge' => arta_bridge_status(arta_read_state()),
            'dispatcher' => simorgh_dispatcher_status(),
        ]);
    }

    if ($method === 'GET' && $path === '/api/agent-options') {
        simorgh_require_user();
        $categories = [];
        foreach (simorgh_agent_option_catalog() as $option) {
            $categories[$option['category']] = true;
        }
        arta_json([
            'brand' => 'سیمرغ',
            'options' => simorgh_agent_option_catalog(),
            'categories' => array_keys($categories),
        ]);
    }

    if ($method === 'GET' && $path === '/api/notifications') {
        $user = simorgh_require_user();
        $content = simorgh_store_read('content');
        $items = array_values(array_filter($content['notifications'], function ($item) use ($user) {
            $targets = $item['user_ids'] ?? [];
            return !$targets || in_array($user['id'], $targets, true);
        }));
        usort($items, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json(['notifications' => array_slice($items, 0, 50)]);
    }

    // Conversations and messages.
    if ($method === 'GET' && $path === '/api/conversations') {
        $user = simorgh_require_user();
        arta_json(['conversations' => simorgh_user_conversations((string) $user['id'])]);
    }

    if ($method === 'POST' && $path === '/api/conversations') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        $modelId = (string) ($body['model'] ?? 'simorgh-1');
        simorgh_assert_model_access($user, $modelId);
        $conversation = simorgh_create_conversation((string) $user['id'], $modelId, trim((string) ($body['title'] ?? '')));
        arta_json(['conversation' => $conversation], 201);
    }

    if ($method === 'GET' && preg_match('#^/api/conversations/([a-f0-9]{8,32})$#', $path, $matches)) {
        $user = simorgh_require_user();
        $conversation = simorgh_conversation_for_user($matches[1], (string) $user['id']);
        if (!$conversation) {
            arta_error('گفت‌وگو پیدا نشد.', 404);
        }
        arta_json([
            'conversation' => $conversation,
            'messages' => simorgh_conversation_messages($matches[1]),
        ]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/conversations/([a-f0-9]{8,32})$#', $path, $matches)) {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $conversationId = $matches[1];
        $deleted = simorgh_store_mutate('chat', function (array &$store) use ($conversationId, $user) {
            $conversation = $store['conversations'][$conversationId] ?? null;
            if (!$conversation || ($conversation['user_id'] ?? '') !== $user['id']) {
                return false;
            }
            $conversation['deleted_at'] = arta_now();
            $store['conversations'][$conversationId] = $conversation;
            return true;
        });
        if (!$deleted) {
            arta_error('گفت‌وگو پیدا نشد.', 404);
        }
        arta_json(['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/api/conversations/([a-f0-9]{8,32})/messages$#', $path, $matches)) {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        $result = simorgh_send_user_message(
            $user,
            $matches[1],
            (string) ($body['content'] ?? ''),
            is_array($body['file_ids'] ?? null) ? $body['file_ids'] : [],
            (string) ($body['route'] ?? 'auto'),
            '',
            (string) ($body['tool'] ?? ''),
            (string) ($body['display_mode'] ?? 'technical')
        );
        arta_json($result, 201);
    }

    if ($method === 'GET' && preg_match('#^/api/conversations/([a-f0-9]{8,32})/export$#', $path, $matches)) {
        $user = simorgh_require_user();
        $conversation = simorgh_conversation_for_user($matches[1], (string) $user['id']);
        if (!$conversation) {
            arta_error('گفت‌وگو پیدا نشد.', 404);
        }
        $format = strtolower((string) ($_GET['format'] ?? 'md'));
        if (!in_array($format, ['md', 'txt', 'json'], true)) {
            arta_error('فرمت خروجی پشتیبانی نمی‌شود.');
        }
        simorgh_export_conversation($conversation, $format);
    }

    // User one-to-one meetings with the assistant or an individual agent.
    if ($method === 'GET' && $path === '/api/agents/available') {
        simorgh_require_user();
        $agents = array_map(function ($agent) {
            return [
                'id' => $agent['id'],
                'name' => $agent['name'],
                'online' => $agent['online'],
                'status' => $agent['status'],
                'stats' => $agent['stats'] ?? [],
            ];
        }, simorgh_agents_public());
        arta_json(['agents' => $agents]);
    }

    if ($method === 'GET' && $path === '/api/meetings') {
        $user = simorgh_require_user();
        $store = simorgh_store_read('agents');
        $meetings = array_values(array_filter($store['meetings'], fn($item) => ($item['scope'] ?? '') === 'user' && ($item['user_id'] ?? '') === $user['id']));
        usort($meetings, fn($a, $b) => strcmp((string) ($b['updated_at'] ?? $b['created_at']), (string) ($a['updated_at'] ?? $a['created_at'])));
        arta_json(['meetings' => $meetings]);
    }

    if ($method === 'POST' && $path === '/api/meetings') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        $meeting = simorgh_create_user_meeting(
            $user,
            (string) ($body['type'] ?? 'assistant'),
            (string) ($body['agent_id'] ?? ''),
            (string) ($body['model'] ?? 'simorgh-1')
        );
        $firstMessage = trim((string) ($body['message'] ?? ''));
        $posted = null;
        if ($firstMessage !== '') {
            $posted = simorgh_user_meeting_post($user, (string) $meeting['id'], $firstMessage);
        }
        $store = simorgh_store_read('agents');
        arta_json(['meeting' => $store['meetings'][$meeting['id']], 'message' => $posted['message'] ?? null], 201);
    }

    if ($method === 'GET' && preg_match('#^/api/meetings/([a-f0-9]{8,32})$#', $path, $matches)) {
        $user = simorgh_require_user();
        $store = simorgh_store_read('agents');
        $meeting = $store['meetings'][$matches[1]] ?? null;
        if (!$meeting || ($meeting['scope'] ?? '') !== 'user' || ($meeting['user_id'] ?? '') !== $user['id']) {
            arta_error('جلسه پیدا نشد.', 404);
        }
        arta_json(['meeting' => $meeting]);
    }

    if ($method === 'POST' && preg_match('#^/api/meetings/([a-f0-9]{8,32})/messages$#', $path, $matches)) {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        $result = simorgh_user_meeting_post($user, $matches[1], (string) ($body['content'] ?? $body['message'] ?? ''));
        $store = simorgh_store_read('agents');
        arta_json(['message' => $result['message'], 'meeting' => $store['meetings'][$matches[1]], 'job' => $result['job'] ?? null, 'request_id' => $result['request_id'] ?? null, 'usage' => $result['usage'] ?? null], 201);
    }

    if ($method === 'POST' && preg_match('#^/api/meetings/([a-f0-9]{8,32})/close$#', $path, $matches)) {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $meeting = simorgh_store_mutate('agents', function (array &$store) use ($matches, $user) {
            $meeting = $store['meetings'][$matches[1]] ?? null;
            if (!$meeting || ($meeting['scope'] ?? '') !== 'user' || ($meeting['user_id'] ?? '') !== $user['id']) {
                return null;
            }
            $meeting['status'] = 'closed';
            $meeting['closed_at'] = arta_now();
            $store['meetings'][$matches[1]] = $meeting;
            return $meeting;
        });
        if (!$meeting) {
            arta_error('جلسه پیدا نشد.', 404);
        }
        foreach ($meeting['agent_ids'] as $agentId) {
            simorgh_agent_command($agentId, 'meeting_closed', '', ['meeting_id' => $meeting['id']]);
        }
        arta_json(['meeting' => $meeting]);
    }

    // User support and concerns.
    if ($method === 'GET' && $path === '/api/support/tickets') {
        $user = simorgh_require_user();
        $identity = simorgh_store_read('identity');
        $tickets = array_values(array_filter($identity['tickets'], fn($item) => ($item['user_id'] ?? '') === $user['id']));
        usort($tickets, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json(['tickets' => $tickets]);
    }

    if ($method === 'POST' && $path === '/api/support/tickets') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        $subject = trim((string) ($body['subject'] ?? ''));
        $message = trim((string) ($body['message'] ?? ''));
        if ($subject === '' || $message === '') {
            arta_error('موضوع و شرح درخواست لازم است.');
        }
        $subject = function_exists('mb_substr') ? mb_substr($subject, 0, 140) : substr($subject, 0, 140);
        $message = function_exists('mb_substr') ? mb_substr($message, 0, 4000) : substr($message, 0, 4000);
        $ticket = [
            'id' => arta_id(),
            'user_id' => $user['id'],
            'subject' => $subject,
            'message' => $message,
            'conversation_id' => preg_replace('/[^a-f0-9]/', '', (string) ($body['conversation_id'] ?? '')),
            'status' => 'open',
            'admin_response' => '',
            'created_at' => arta_now(),
            'updated_at' => arta_now(),
        ];
        simorgh_store_mutate('identity', function (array &$store) use ($ticket): void {
            $store['tickets'][$ticket['id']] = $ticket;
        });
        simorgh_admin_audit('user_ticket_create', ['ticket_id' => $ticket['id'], 'user_id' => $user['id']]);
        arta_json(['ticket' => $ticket], 201);
    }

    // User billing and subscriptions.
    if ($method === 'GET' && $path === '/api/billing/plans') {
        $user = simorgh_require_user();
        $settings = simorgh_settings();
        $billing = simorgh_store_read('billing');
        $mine = array_values(array_filter($billing['subscriptions'], fn($item) => ($item['user_id'] ?? '') === $user['id']));
        usort($mine, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json([
            'enabled' => (bool) ($settings['subscriptions_enabled'] ?? false),
            'plans' => $settings['plans'] ?? [],
            'payment_card' => (string) ($settings['payment_card'] ?? ''),
            'payment_card_holder' => (string) ($settings['payment_card_holder'] ?? ''),
            'requests' => $mine,
        ]);
    }

    if ($method === 'POST' && $path === '/api/billing/requests') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $settings = simorgh_settings();
        if (empty($settings['subscriptions_enabled'])) {
            arta_error('بخش اشتراک فعلاً بسته است.', 403);
        }
        $body = arta_body();
        $planId = (string) ($body['plan'] ?? 'pro_max');
        if (!isset(($settings['plans'] ?? [])[$planId])) {
            arta_error('پلن انتخاب‌شده معتبر نیست.');
        }
        $last4 = preg_replace('/\D+/', '', (string) ($body['card_last4'] ?? ''));
        $email = strtolower(trim((string) ($body['receipt_email'] ?? $user['email'])));
        if (strlen($last4) !== 4 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            arta_error('چهار رقم آخر کارت و ایمیل رسید را درست وارد کن.');
        }
        $id = arta_id();
        $request = [
            'id' => $id,
            'user_id' => $user['id'],
            'plan' => $planId,
            'card_last4' => $last4,
            'receipt_email' => $email,
            'status' => 'awaiting_receipt',
            'created_at' => arta_now(),
            'updated_at' => arta_now(),
            'receipt_id' => null,
            'reviewed_at' => null,
        ];
        simorgh_store_mutate('billing', function (array &$store) use ($request): void {
            $store['subscriptions'][$request['id']] = $request;
        });
        arta_json(['request' => $request], 201);
    }

    if ($method === 'POST' && preg_match('#^/api/billing/requests/([a-f0-9]{8,32})/receipt$#', $path, $matches)) {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $receipt = simorgh_receipt_upload($user, $matches[1]);
        unset($receipt['path']);
        arta_json(['receipt' => $receipt, 'ok' => true], 201);
    }

    // Authenticated Agent Connector API (used by real workers).
    if ($method === 'POST' && $path === '/api/agent/register') {
        $body = arta_body();
        if (!arta_authorized()) {
            arta_error('کلید مشترک Agent معتبر نیست.', 401);
        }
        $requestedId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($body['agent_id'] ?? ''));
        $store = simorgh_store_read('agents');
        $existing = $requestedId !== '' ? ($store['agents'][$requestedId] ?? null) : null;
        $needsToken = !$existing || !empty($existing['removed_at']) || empty($existing['api_token_hash']) || !empty($body['rotate_token']);
        $agent = simorgh_agent_register($body);
        $token = $needsToken ? simorgh_agent_issue_token((string) $agent['id']) : null;
        $dispatch = simorgh_dispatch_requests();
        simorgh_admin_audit('agent_connector_register', ['agent_id' => $agent['id'], 'token_issued' => $token !== null]);
        arta_json([
            'agent' => $agent,
            'agent_token' => $token,
            'heartbeat_seconds' => 20,
            'lease_seconds' => SIMORGH_REQUEST_LEASE_SECONDS,
            'dispatch' => $dispatch,
            'message' => $token ? 'توکن ایجنت را امن نگه دار؛ فقط یک بار نمایش داده می‌شود.' : 'این ایجنت از قبل توکن دارد؛ توکن فعلی استفاده شود.',
        ], 201);
    }

    if ($method === 'POST' && $path === '/api/agent/heartbeat') {
        $body = arta_body();
        $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($body['agent_id'] ?? $_SERVER['HTTP_X_SIMORGH_AGENT_ID'] ?? ''));
        $token = simorgh_agent_token_from_request();
        $issuedToken = null;
        if (!simorgh_agent_verify_token($agentId, $token)) {
            if (!arta_authorized()) {
                arta_error('شناسه یا توکن ایجنت معتبر نیست.', 401);
            }
            $store = simorgh_store_read('agents');
            $existing = $agentId !== '' ? ($store['agents'][$agentId] ?? null) : null;
            $needsToken = !$existing || !empty($existing['removed_at']) || empty($existing['api_token_hash']);
            $body['agent_id'] = $agentId;
            $registered = simorgh_agent_register($body);
            $agentId = (string) $registered['id'];
            if ($needsToken) {
                $issuedToken = simorgh_agent_issue_token($agentId);
            }
        } else {
            $body['agent_id'] = $agentId;
            simorgh_agent_register($body);
        }
        $activeRequestIds = is_array($body['active_request_ids'] ?? null) ? $body['active_request_ids'] : [];
        $activeCommandIds = is_array($body['active_command_ids'] ?? null) ? $body['active_command_ids'] : [];
        $renewed = simorgh_agent_renew_leases($agentId, $activeRequestIds);
        $renewedCommands = simorgh_agent_renew_commands($agentId, $activeCommandIds);
        $dispatch = simorgh_dispatch_requests();
        if (!empty($body['renew_only'])) {
            arta_json([
                'ok' => true,
                'agent_id' => $agentId,
                'renewed_leases' => $renewed,
                'renewed_commands' => $renewedCommands,
                'lease_seconds' => SIMORGH_REQUEST_LEASE_SECONDS,
                'dispatch' => $dispatch,
            ]);
        }
        $commands = simorgh_agent_commands($agentId, true);
        $autopilot = simorgh_autopilot_tick($agentId);
        if ($autopilot) {
            $commands[] = $autopilot;
        }
        $store = simorgh_store_read('agents');
        $meetings = array_values(array_filter($store['meetings'], function ($meeting) use ($agentId) {
            if (($meeting['status'] ?? '') !== 'active') {
                return false;
            }
            return ($meeting['type'] ?? '') === 'all' || in_array($agentId, $meeting['agent_ids'] ?? [], true);
        }));
        arta_json([
            'ok' => true,
            'agent_id' => $agentId,
            'agent_token' => $issuedToken,
            'server_time' => arta_now(),
            'commands' => $commands,
            'meetings' => $meetings,
            'renewed_leases' => $renewed,
            'renewed_commands' => $renewedCommands,
            'lease_seconds' => SIMORGH_REQUEST_LEASE_SECONDS,
            'command_lease_seconds' => SIMORGH_COMMAND_LEASE_SECONDS,
            'dispatch' => $dispatch,
        ]);
    }

    if ($method === 'POST' && $path === '/api/agent/commands/claim') {
        $body = arta_body();
        $agent = simorgh_require_agent_api($body);
        arta_json(['commands' => simorgh_agent_commands((string) $agent['id'], true)]);
    }

    if ($method === 'POST' && preg_match('#^/api/agent/commands/([a-f0-9]{8,32})/respond$#', $path, $matches)) {
        $body = arta_body();
        $agent = simorgh_require_agent_api($body);
        $response = trim((string) ($body['response'] ?? $body['content'] ?? ''));
        if ($response === '') {
            arta_error('پاسخ ایجنت خالی است.');
        }
        $response = function_exists('mb_substr') ? mb_substr($response, 0, 12000) : substr($response, 0, 12000);
        $command = simorgh_complete_agent_command((string) $agent['id'], $matches[1], $response);
        if (!$command) {
            arta_error('فرمان پیدا نشد.', 404);
        }
        $meetingId = (string) ($command['payload']['meeting_id'] ?? '');
        if ($meetingId !== '' && in_array(($command['type'] ?? ''), ['meeting', 'meeting_message', 'user_meeting', 'user_meeting_message'], true)) {
            simorgh_meeting_add_message($meetingId, 'agent', $response, (string) $agent['id']);
        }
        $contentItem = in_array(($command['type'] ?? ''), ['content_produce', 'content'], true)
            ? simorgh_agent_content_response($command, $body, $response)
            : null;
        simorgh_admin_audit('agent_command_response', ['agent_id' => $agent['id'], 'command_id' => $command['id']]);
        arta_json(['ok' => true, 'command' => $command, 'content_item' => $contentItem]);
    }

    if ($method === 'GET' && $path === '/api/agent/inbox') {
        $agent = simorgh_require_agent_api();
        $agentId = (string) $agent['id'];
        $dispatch = simorgh_dispatch_requests();
        $state = arta_read_state();
        $requests = array_values(array_filter($state['requests'], function ($request) use ($agentId) {
            if (($request['status'] ?? '') !== 'pending' || ($request['route'] ?? 'worker') === 'assistant') {
                return false;
            }
            return (string) ($request['assigned_agent_id'] ?? '') === $agentId;
        }));
        usort($requests, fn($a, $b) => strcmp((string) $a['created_at'], (string) $b['created_at']));
        arta_json(['requests' => $requests, 'agent' => $agent, 'dispatch' => $dispatch]);
    }

    if ($method === 'POST' && preg_match('#^/api/agent/requests/([a-f0-9]{8,32})/claim$#', $path, $matches)) {
        $agent = simorgh_require_agent_api(arta_body());
        $agentId = (string) $agent['id'];
        $requestId = $matches[1];
        $request = arta_mutate_state(function (array &$state) use ($requestId, $agentId) {
            $item = $state['requests'][$requestId] ?? null;
            if (!$item) {
                return null;
            }
            $assigned = (string) ($item['assigned_agent_id'] ?? '');
            if ($assigned !== '' && $assigned !== $agentId) {
                arta_error('این گفت‌وگو به ایجنت دیگری متصل است.', 409);
            }
            if (($item['status'] ?? '') === 'claimed' && ($item['claimed_by'] ?? '') !== $agentId) {
                arta_error('درخواست توسط ایجنت دیگری گرفته شده است.', 409);
            }
            if (!in_array(($item['status'] ?? ''), ['pending', 'claimed'], true)) {
                arta_error('این درخواست دیگر در صف نیست.', 409);
            }
            if (($item['route'] ?? 'worker') === 'assistant') {
                arta_error('این درخواست مخصوص دستیار مرکزی است.', 409);
            }
            $item['status'] = 'claimed';
            $item['assigned_agent_id'] = $agentId;
            $item['claimed_by'] = $agentId;
            $item['claimed_at'] = arta_now();
            $item['lease_expires_at'] = simorgh_agent_lease_expiry();
            $state['requests'][$requestId] = $item;
            return $item;
        });
        if (!$request) {
            arta_error('درخواست پیدا نشد.', 404);
        }
        simorgh_agent_assign_conversation((string) ($request['conversation_id'] ?? ''), $agentId);
        $messages = !empty($request['conversation_id']) ? simorgh_conversation_messages((string) $request['conversation_id']) : [];
        simorgh_admin_audit('agent_request_claim', ['agent_id' => $agentId, 'request_id' => $requestId]);
        arta_json([
            'request' => $request,
            'messages' => $messages,
            'history' => is_array($request['context'] ?? null) ? $request['context'] : [],
        ]);
    }

    if ($method === 'POST' && preg_match('#^/api/agent/requests/([a-f0-9]{8,32})/progress$#', $path, $matches)) {
        $body = arta_body();
        $agent = simorgh_require_agent_api($body);
        $agentId = (string) $agent['id'];
        $state = arta_read_state();
        $request = $state['requests'][$matches[1]] ?? null;
        if (!$request) {
            arta_error('درخواست پیدا نشد.', 404);
        }
        $owner = (string) ($request['claimed_by'] ?? $request['assigned_agent_id'] ?? '');
        if ($owner !== $agentId) {
            arta_error('این درخواست در اختیار ایجنت دیگری است.', 403);
        }
        $updated = simorgh_record_request_progress($matches[1], $body, $agentId, 'worker');
        arta_json(['request' => $updated]);
    }

    if ($method === 'GET' && preg_match('#^/api/agent/requests/([a-f0-9]{8,32})$#', $path, $matches)) {
        $agent = simorgh_require_agent_api();
        $state = arta_read_state();
        $request = $state['requests'][$matches[1]] ?? null;
        if (!$request) {
            arta_error('درخواست پیدا نشد.', 404);
        }
        $assigned = (string) ($request['assigned_agent_id'] ?? $request['claimed_by'] ?? '');
        if ($assigned !== '' && $assigned !== (string) $agent['id']) {
            arta_error('این درخواست متعلق به ایجنت دیگری است.', 403);
        }
        $messages = !empty($request['conversation_id']) ? simorgh_conversation_messages((string) $request['conversation_id']) : [];
        arta_json([
            'request' => $request,
            'messages' => $messages,
            'history' => is_array($request['context'] ?? null) ? $request['context'] : [],
        ]);
    }

    if ($method === 'POST' && preg_match('#^/api/agent/requests/([a-f0-9]{8,32})/respond$#', $path, $matches)) {
        $body = arta_body();
        $agent = simorgh_require_agent_api($body);
        $agentId = (string) $agent['id'];
        $requestId = $matches[1];
        $answer = trim((string) ($body['answer'] ?? $body['response'] ?? ''));
        if ($answer === '') {
            arta_error('پاسخ نمی‌تواند خالی باشد.');
        }
        $answer = function_exists('mb_substr') ? mb_substr($answer, 0, 30000) : substr($answer, 0, 30000);
        $result = is_array($body['result'] ?? null) ? $body['result'] : [];
        $completion = arta_mutate_state(function (array &$state) use ($requestId, $agentId, $answer, $result) {
            $item = $state['requests'][$requestId] ?? null;
            if (!$item) {
                return null;
            }
            if (($item['status'] ?? '') === 'completed') {
                if (($item['claimed_by'] ?? '') === $agentId) {
                    return $item;
                }
                arta_error('این درخواست توسط Worker دیگری کامل شده است.', 409);
            }
            $owner = (string) ($item['claimed_by'] ?? '');
            if ($owner !== $agentId || ($item['status'] ?? '') !== 'claimed') {
                arta_error('این درخواست در اختیار Worker دیگری است یا Lease آن تمام شده است.', 409);
            }
            $item['status'] = 'completed';
            $item['assigned_agent_id'] = $agentId;
            $item['claimed_by'] = $agentId;
            $item['answered_at'] = arta_now();
            $item['response'] = ['answer' => $answer, 'result' => $result];
            $state['requests'][$requestId] = $item;
            return $item;
        });
        if (!$completion) {
            arta_error('درخواست پیدا نشد.', 404);
        }
        if (empty($result['stages']) && !empty($completion['stages']) && is_array($completion['stages'])) {
            $result['stages'] = $completion['stages'];
        }
        if (empty($result['preview']) && !empty($completion['preview_result']) && is_array($completion['preview_result'])) {
            $result['preview'] = $completion['preview_result'];
        }
        $storedResponse = is_array($completion['response'] ?? null) ? $completion['response'] : [];
        $storedResponse['result'] = $result;
        arta_mutate_state(function (array &$state) use ($requestId, $storedResponse): void {
            if (!empty($state['requests'][$requestId])) {
                $state['requests'][$requestId]['response'] = $storedResponse;
            }
        });
        simorgh_append_assistant_message($requestId, $answer, $result);
        $claimedAt = strtotime((string) ($completion['claimed_at'] ?? '')) ?: 0;
        $duration = $claimedAt > 0 ? max(0, time() - $claimedAt) : null;
        simorgh_agent_record_response($agentId, !empty($completion['user_meeting_id']) ? 'meeting' : 'chat', $duration);
        simorgh_admin_audit('agent_request_response', ['agent_id' => $agentId, 'request_id' => $requestId]);
        simorgh_dispatch_requests();
        arta_json(['request' => $completion]);
    }

    if ($method === 'POST' && preg_match('#^/api/agent/requests/([a-f0-9]{8,32})/release$#', $path, $matches)) {
        $body = arta_body();
        $agent = simorgh_require_agent_api($body);
        $agentId = (string) $agent['id'];
        $requestId = $matches[1];
        $reason = function_exists('mb_substr') ? mb_substr(trim((string) ($body['reason'] ?? 'worker_error')), 0, 500) : substr(trim((string) ($body['reason'] ?? 'worker_error')), 0, 500);
        $released = arta_mutate_state(function (array &$state) use ($requestId, $agentId, $reason) {
            $item = $state['requests'][$requestId] ?? null;
            if (!$item || ($item['claimed_by'] ?? '') !== $agentId) {
                return null;
            }
            if (($item['status'] ?? '') !== 'claimed') {
                return $item;
            }
            $item['attempts'] = (int) ($item['attempts'] ?? 0) + 1;
            $item['claimed_by'] = '';
            $item['claimed_at'] = null;
            $item['lease_expires_at'] = null;
            $item['last_claimed_by'] = $agentId;
            $item['release_reason'] = $reason;
            $excluded = is_array($item['excluded_agent_ids'] ?? null) ? $item['excluded_agent_ids'] : [];
            $excluded[] = $agentId;
            $item['excluded_agent_ids'] = array_values(array_unique($excluded));
            if ($item['attempts'] >= SIMORGH_REQUEST_MAX_ATTEMPTS) {
                $state['requests'][$requestId] = $item;
                simorgh_request_fail($state, $requestId, 'Worker نتوانست پاسخ را کامل کند؛ پس از چند تلاش درخواست متوقف شد.');
                return $state['requests'][$requestId];
            }
            $item['status'] = 'pending';
            $item['assigned_agent_id'] = '';
            $item['dispatch_reason'] = 'worker_released';
            $state['requests'][$requestId] = $item;
            return $item;
        });
        if (!$released) {
            arta_error('درخواست در اختیار این Worker نیست.', 409);
        }
        $dispatch = simorgh_dispatch_requests();
        simorgh_admin_audit('agent_request_release', ['agent_id' => $agentId, 'request_id' => $requestId, 'reason' => $reason]);
        arta_json(['request' => $released, 'dispatch' => $dispatch]);
    }

    if ($method === 'GET' && $path === '/api/agent/status') {
        $agent = simorgh_require_agent_api();
        $agent['online'] = simorgh_agent_is_online($agent);
        $agent['status'] = $agent['online'] ? (((int) ($agent['active_jobs'] ?? 0)) > 0 ? 'busy' : 'online') : 'offline';
        $commands = simorgh_agent_commands((string) $agent['id'], false);
        arta_json(['agent' => $agent, 'commands' => $commands, 'stats' => simorgh_agent_stats((string) $agent['id']), 'dispatcher' => simorgh_dispatcher_status()]);
    }

    // Admin authentication.
    if ($method === 'GET' && $path === '/api/admin/setup-state') {
        $required = !simorgh_admin_is_configured();
        if ($required) {
            simorgh_admin_setup_code();
        }
        arta_json([
            'setup_required' => $required,
            'code_file' => 'admin-setup-code.txt',
            'password_rule' => 'حداقل ۱۲ نویسه با حرف کوچک، حرف بزرگ، عدد و علامت',
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/setup') {
        $body = arta_body();
        $username = trim((string) ($body['username'] ?? ''));
        $password = (string) ($body['password'] ?? '');
        simorgh_check_login_rate('admin-setup|' . $username);
        simorgh_admin_setup($username, $password, (string) ($body['setup_code'] ?? ''));
        simorgh_clear_login_rate('admin-setup|' . $username);
        $login = simorgh_admin_login($username, $password);
        if ($login === false) {
            arta_error('حساب ساخته شد؛ ورود خودکار ممکن نشد. با رمز تازه وارد شو.');
        }
        arta_json(['authenticated' => true, 'username' => $username, 'csrf' => $login['csrf']], 201);
    }

    if ($method === 'POST' && $path === '/api/admin/login') {
        $body = arta_body();
        $username = trim((string) ($body['username'] ?? ''));
        $password = (string) ($body['password'] ?? '');
        simorgh_check_login_rate('admin|' . $username);
        $login = simorgh_admin_login($username, $password);
        if ($login === false) {
            arta_error('نام کاربری یا رمز مدیریت درست نیست.', 401);
        }
        simorgh_clear_login_rate('admin|' . $username);
        arta_json(['authenticated' => true, 'username' => $username, 'csrf' => $login['csrf']]);
    }

    if ($method === 'POST' && $path === '/api/admin/agent-login') {
        $body = arta_body();
        $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) ($body['agent_id'] ?? ''));
        $token = trim((string) ($body['agent_token'] ?? $body['token'] ?? ''));
        simorgh_check_login_rate('admin-agent|' . $agentId);
        $login = simorgh_agent_login_admin($agentId, $token);
        simorgh_clear_login_rate('admin-agent|' . $agentId);
        arta_json([
            'authenticated' => true,
            'username' => $login['username'],
            'agent_id' => $login['agent_id'],
            'role' => 'agent_manager',
            'csrf' => $login['csrf'],
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/logout') {
        simorgh_require_admin_csrf();
        simorgh_admin_logout();
        arta_json(['ok' => true]);
    }

    if ($method === 'GET' && $path === '/api/admin/me') {
        $context = simorgh_admin_context();
        if (!$context) {
            arta_json(['authenticated' => false]);
        }
        arta_json([
            'authenticated' => true,
            'username' => $context['session']['username'],
            'csrf' => $context['session']['csrf'],
            'role' => ($context['auth_type'] ?? '') === 'agent' ? 'agent_manager' : 'admin',
            'agent_id' => $context['session']['agent_id'] ?? null,
            'auth_type' => $context['auth_type'] ?? 'password',
        ]);
    }

    if (!str_starts_with($path, '/api/admin/')) {
        return false;
    }

    // Everything below is admin-only.
    simorgh_require_admin();

    if ($method === 'GET' && $path === '/api/admin/dashboard') {
        $identity = simorgh_store_read('identity');
        $chat = simorgh_store_read('chat');
        $agents = simorgh_agents_public();
        $billing = simorgh_store_read('billing');
        $content = simorgh_store_read('content');
        $today = strtotime(gmdate('Y-m-d'));
        $messagesToday = count(array_filter($chat['messages'], function ($message) use ($today) {
            return ($message['role'] ?? '') === 'user' && (strtotime((string) ($message['created_at'] ?? '')) ?: 0) >= $today;
        }));
        arta_json([
            'stats' => [
                'users' => count($identity['users']),
                'active_users' => count(array_filter($identity['users'], fn($user) => ($user['status'] ?? 'active') === 'active')),
                'blocked_users' => count(array_filter($identity['users'], fn($user) => ($user['status'] ?? '') === 'blocked')),
                'conversations' => count($chat['conversations']),
                'messages_today' => $messagesToday,
                'agents_total' => count($agents),
                'agents_online' => count(array_filter($agents, fn($agent) => $agent['online'])),
                'pending_receipts' => count(array_filter($billing['subscriptions'], fn($item) => ($item['status'] ?? '') === 'receipt_submitted')),
                'content_items' => count($content['items']),
                'open_tickets' => count(array_filter($identity['tickets'], fn($ticket) => ($ticket['status'] ?? '') === 'open')),
            ],
            'agents' => $agents,
            'recent_users' => array_slice(array_values($identity['users']), -8),
        ]);
    }

    if ($method === 'GET' && $path === '/api/admin/users') {
        $identity = simorgh_store_read('identity');
        $chat = simorgh_store_read('chat');
        $state = arta_read_state();
        $users = [];
        foreach ($identity['users'] as $user) {
            $user = simorgh_public_user($user);
            $userId = (string) $user['id'];
            $conversationCount = count(array_filter($chat['conversations'], fn($item) => ($item['user_id'] ?? '') === $userId));
            $messageCount = count(array_filter($chat['messages'], fn($item) => ($item['user_id'] ?? '') === $userId && ($item['role'] ?? '') === 'user'));
            $tickets = array_values(array_filter($identity['tickets'], fn($item) => ($item['user_id'] ?? '') === $userId));
            $user['conversation_count'] = $conversationCount;
            $user['message_count'] = $messageCount;
            $user['ticket_count'] = count($tickets);
            $user['open_tickets'] = count(array_filter($tickets, fn($item) => ($item['status'] ?? '') === 'open'));
            $user['concurrent_messages'] = count(array_filter($state['requests'], fn($item) => ($item['user_id'] ?? '') === $userId && in_array(($item['status'] ?? ''), ['pending', 'claimed'], true)));
            $users[] = $user;
        }
        usort($users, fn($a, $b) => strcmp((string) ($b['created_at'] ?? ''), (string) ($a['created_at'] ?? '')));
        arta_json(['users' => $users]);
    }

    if (($method === 'PATCH' || $method === 'POST') && preg_match('#^/api/admin/users/([a-f0-9]{8,32})$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $updated = simorgh_store_mutate('identity', function (array &$store) use ($matches, $body) {
            $user = $store['users'][$matches[1]] ?? null;
            if (!$user) {
                return null;
            }
            if (isset($body['status']) && in_array($body['status'], ['active', 'blocked'], true)) {
                $user['status'] = $body['status'];
            }
            if (isset($body['plan']) && in_array($body['plan'], ['free', 'pro_max'], true)) {
                $user['plan'] = $body['plan'];
                $user['plan_expires_at'] = $body['plan_expires_at'] ?? null;
            }
            if (array_key_exists('limit_overrides', $body) && is_array($body['limit_overrides'])) {
                $overrides = [];
                foreach (simorgh_model_catalog() as $modelId => $model) {
                    $value = $body['limit_overrides'][$modelId] ?? null;
                    if ($value !== null && $value !== '' && is_numeric($value)) {
                        $overrides[$modelId] = max(0, min(10000, (int) $value));
                    }
                }
                $user['limit_overrides'] = $overrides;
            }
            $store['users'][$user['id']] = $user;
            return $user;
        });
        if (!$updated) {
            arta_error('کاربر پیدا نشد.', 404);
        }
        simorgh_admin_audit('user_update', ['user_id' => $updated['id'], 'changes' => array_keys($body)]);
        arta_json(['user' => simorgh_public_user($updated)]);
    }

    if ($method === 'GET' && $path === '/api/admin/tickets') {
        $identity = simorgh_store_read('identity');
        $tickets = array_values($identity['tickets']);
        foreach ($tickets as &$ticket) {
            $ticket['user'] = isset($identity['users'][$ticket['user_id']]) ? simorgh_public_user($identity['users'][$ticket['user_id']]) : null;
        }
        unset($ticket);
        usort($tickets, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json(['tickets' => $tickets]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/tickets/([a-f0-9]{8,32})/respond$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $response = trim((string) ($body['response'] ?? ''));
        if ($response === '') {
            arta_error('متن پاسخ لازم است.');
        }
        $response = function_exists('mb_substr') ? mb_substr($response, 0, 6000) : substr($response, 0, 6000);
        $ticket = simorgh_store_mutate('identity', function (array &$store) use ($matches, $response) {
            $ticket = $store['tickets'][$matches[1]] ?? null;
            if (!$ticket) {
                return null;
            }
            $ticket['admin_response'] = $response;
            $ticket['status'] = 'answered';
            $ticket['updated_at'] = arta_now();
            $store['tickets'][$matches[1]] = $ticket;
            return $ticket;
        });
        if (!$ticket) {
            arta_error('درخواست پیدا نشد.', 404);
        }
        simorgh_notify('پاسخ پشتیبانی سیمرغ', $response, [$ticket['user_id']], '');
        simorgh_admin_audit('ticket_response', ['ticket_id' => $ticket['id'], 'user_id' => $ticket['user_id']]);
        arta_json(['ticket' => $ticket]);
    }

    if ($method === 'POST' && $path === '/api/admin/broadcast') {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $title = trim((string) ($body['title'] ?? ''));
        $message = trim((string) ($body['message'] ?? ''));
        if ($title === '' || $message === '') {
            arta_error('عنوان و متن پیام همگانی لازم است.');
        }
        $userIds = is_array($body['user_ids'] ?? null) ? $body['user_ids'] : [];
        $notification = simorgh_notify($title, $message, $userIds, (string) ($body['url'] ?? ''));
        simorgh_admin_audit('broadcast', ['notification_id' => $notification['id'], 'targets' => count($userIds)]);
        arta_json(['notification' => $notification], 201);
    }

    // Agent registry, management and meetings.
    if ($method === 'GET' && $path === '/api/admin/dispatcher') {
        simorgh_require_admin();
        $agents = simorgh_agents_public();
        arta_json([
            'dispatcher' => simorgh_dispatcher_status(),
            'workers' => array_map(function ($agent) {
                return [
                    'id' => $agent['id'],
                    'name' => $agent['name'],
                    'online' => $agent['online'],
                    'status' => $agent['status'],
                    'capacity' => (int) ($agent['capacity'] ?? 1),
                    'active_jobs' => (int) ($agent['active_jobs'] ?? 0),
                    'last_heartbeat' => $agent['last_heartbeat'] ?? null,
                    'version' => $agent['version'] ?? '',
                    'metadata' => $agent['metadata'] ?? [],
                ];
            }, $agents),
            'heartbeat_ttl' => SIMORGH_AGENT_HEARTBEAT_TTL,
            'lease_seconds' => SIMORGH_REQUEST_LEASE_SECONDS,
            'max_attempts' => SIMORGH_REQUEST_MAX_ATTEMPTS,
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/dispatcher/tick') {
        simorgh_require_admin_csrf();
        arta_json(['dispatcher' => simorgh_dispatch_requests()]);
    }

    if ($method === 'GET' && $path === '/api/admin/agents') {
        $store = simorgh_store_read('agents');
        $commands = array_values($store['commands']);
        usort($commands, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        $agents = simorgh_agents_public();
        $leaderboard = array_map(function ($agent) {
            return [
                'id' => $agent['id'],
                'name' => $agent['name'],
                'online' => $agent['online'],
                'completed_day' => (int) ($agent['stats']['completed_day'] ?? 0),
                'completed_month' => (int) ($agent['stats']['completed_month'] ?? 0),
                'completed_total' => (int) ($agent['stats']['completed_total'] ?? 0),
                'meetings' => (int) ($agent['stats']['meetings'] ?? 0),
                'average_response_seconds' => $agent['stats']['average_response_seconds'] ?? null,
            ];
        }, $agents);
        $dayRanking = $leaderboard;
        usort($dayRanking, fn($a, $b) => ($b['completed_day'] <=> $a['completed_day']) ?: ($b['completed_total'] <=> $a['completed_total']));
        $monthRanking = $leaderboard;
        usort($monthRanking, fn($a, $b) => ($b['completed_month'] <=> $a['completed_month']) ?: ($b['completed_total'] <=> $a['completed_total']));
        arta_json([
            'agents' => $agents,
            'commands' => array_slice($commands, 0, 200),
            'leaderboard' => $leaderboard,
            'best_day' => ($dayRanking[0]['completed_day'] ?? 0) > 0 ? $dayRanking[0] : null,
            'best_month' => ($monthRanking[0]['completed_month'] ?? 0) > 0 ? $monthRanking[0] : null,
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/agents') {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $agent = simorgh_agent_register([
            'agent_id' => $body['id'] ?? $body['agent_id'] ?? '',
            'name' => $body['name'] ?? '',
            'capacity' => $body['capacity'] ?? 2,
            'version' => $body['version'] ?? 'manual',
            'is_manager' => !empty($body['is_manager']) || !empty($body['manager']),
            'bridge_enabled' => !empty($body['bridge_enabled']),
        ], true);
        $token = simorgh_agent_issue_token((string) $agent['id']);
        simorgh_admin_audit('agent_create', ['agent_id' => $agent['id'], 'manager' => simorgh_agent_is_manager($agent)]);
        arta_json(['agent' => $agent, 'agent_token' => $token, 'message' => 'توکن ایجنت فقط یک بار نمایش داده می‌شود.'], 201);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/agents/([a-zA-Z0-9_-]{1,80})$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $agentId = $matches[1];
        $removed = simorgh_store_mutate('agents', function (array &$store) use ($agentId) {
            if (empty($store['agents'][$agentId])) {
                return false;
            }
            $store['agents'][$agentId]['removed_at'] = arta_now();
            $store['agents'][$agentId]['status'] = 'offline';
            return true;
        });
        if (!$removed) {
            arta_error('ایجنت پیدا نشد.', 404);
        }
        simorgh_admin_audit('agent_remove', ['agent_id' => $agentId]);
        arta_json(['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/agents/([a-zA-Z0-9_-]{1,80})/access$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $manager = !empty($body['manager']);
        $agent = simorgh_agent_set_manager($matches[1], $manager);
        if (!$agent) {
            arta_error('ایجنت پیدا نشد.', 404);
        }
        if (array_key_exists('bridge_enabled', $body)) {
            $agentId = $matches[1];
            $bridgeEnabled = !empty($body['bridge_enabled']);
            simorgh_store_mutate('agents', function (array &$store) use ($agentId, $bridgeEnabled) {
                if (!empty($store['agents'][$agentId])) {
                    $store['agents'][$agentId]['bridge_enabled'] = $bridgeEnabled;
                }
            });
            $agent['bridge_enabled'] = $bridgeEnabled;
        }
        simorgh_admin_audit('agent_admin_access', ['agent_id' => $matches[1], 'manager' => $manager]);
        arta_json(['agent' => $agent]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/agents/([a-zA-Z0-9_-]{1,80})/token$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $token = simorgh_agent_issue_token($matches[1]);
        simorgh_admin_audit('agent_token_rotate', ['agent_id' => $matches[1]]);
        arta_json(['agent_id' => $matches[1], 'agent_token' => $token, 'message' => 'توکن تازه فقط یک بار نمایش داده می‌شود.']);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/agents/([a-zA-Z0-9_-]{1,80})/commands$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $content = trim((string) ($body['content'] ?? $body['message'] ?? ''));
        if ($content === '') {
            arta_error('متن دستور یا پیام لازم است.');
        }
        $command = simorgh_agent_command($matches[1], (string) ($body['type'] ?? 'message'), $content, is_array($body['payload'] ?? null) ? $body['payload'] : []);
        simorgh_admin_audit('agent_command', ['agent_id' => $matches[1], 'command_id' => $command['id'], 'type' => $command['type']]);
        arta_json(['command' => $command], 201);
    }

    if ($method === 'GET' && $path === '/api/admin/meetings') {
        $store = simorgh_store_read('agents');
        $meetings = array_values($store['meetings']);
        usort($meetings, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json(['meetings' => $meetings]);
    }

    if ($method === 'POST' && $path === '/api/admin/meetings') {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $meeting = simorgh_create_meeting(
            trim((string) ($body['title'] ?? 'جلسهٔ فوری سیمرغ')),
            (string) ($body['type'] ?? 'all') === 'single' ? 'single' : 'all',
            is_array($body['agent_ids'] ?? null) ? $body['agent_ids'] : [],
            trim((string) ($body['message'] ?? ''))
        );
        simorgh_admin_audit('meeting_create', ['meeting_id' => $meeting['id'], 'type' => $meeting['type']]);
        arta_json(['meeting' => $meeting], 201);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/meetings/([a-f0-9]{8,32})$#', $path, $matches)) {
        $store = simorgh_store_read('agents');
        $meeting = $store['meetings'][$matches[1]] ?? null;
        if (!$meeting) {
            arta_error('جلسه پیدا نشد.', 404);
        }
        arta_json(['meeting' => $meeting]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/meetings/([a-f0-9]{8,32})/messages$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $content = trim((string) ($body['content'] ?? ''));
        if ($content === '') {
            arta_error('متن جلسه خالی است.');
        }
        $message = simorgh_meeting_add_message($matches[1], 'admin', $content);
        if (!$message) {
            arta_error('جلسه پیدا نشد.', 404);
        }
        $store = simorgh_store_read('agents');
        $meeting = $store['meetings'][$matches[1]];
        $targets = ($meeting['type'] ?? 'all') === 'all'
            ? array_map(fn($agent) => $agent['id'], simorgh_agents_public())
            : ($meeting['agent_ids'] ?? []);
        foreach ($targets as $agentId) {
            simorgh_agent_command($agentId, 'meeting_message', $content, ['meeting_id' => $matches[1], 'urgent' => true]);
        }
        arta_json(['message' => $message, 'targets' => array_values($targets)], 201);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/meetings/([a-f0-9]{8,32})/close$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $meeting = simorgh_store_mutate('agents', function (array &$store) use ($matches) {
            $meeting = $store['meetings'][$matches[1]] ?? null;
            if (!$meeting) {
                return null;
            }
            $meeting['status'] = 'closed';
            $meeting['closed_at'] = arta_now();
            $store['meetings'][$meeting['id']] = $meeting;
            return $meeting;
        });
        if (!$meeting) {
            arta_error('جلسه پیدا نشد.', 404);
        }
        $closeTargets = ($meeting['type'] ?? 'all') === 'all'
            ? array_map(fn($agent) => $agent['id'], simorgh_agents_public())
            : ($meeting['agent_ids'] ?? []);
        foreach ($closeTargets as $agentId) {
            simorgh_agent_command($agentId, 'meeting_closed', '', ['meeting_id' => $meeting['id']]);
        }
        arta_json(['meeting' => $meeting]);
    }

    // Billing administration.
    if ($method === 'GET' && $path === '/api/admin/subscriptions') {
        $billing = simorgh_store_read('billing');
        $requests = array_values($billing['subscriptions']);
        usort($requests, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        foreach ($requests as &$request) {
            $request['receipt'] = !empty($request['receipt_id']) ? ($billing['receipts'][$request['receipt_id']] ?? null) : null;
            unset($request['receipt']['path']);
        }
        unset($request);
        arta_json(['requests' => $requests, 'settings' => simorgh_settings()]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/subscriptions/([a-f0-9]{8,32})/review$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $decision = (string) ($body['decision'] ?? '');
        if (!in_array($decision, ['approve', 'reject'], true)) {
            arta_error('تصمیم بررسی معتبر نیست.');
        }
        $request = simorgh_store_mutate('billing', function (array &$store) use ($matches, $decision) {
            $request = $store['subscriptions'][$matches[1]] ?? null;
            if (!$request) {
                return null;
            }
            $request['status'] = $decision === 'approve' ? 'approved' : 'rejected';
            $request['reviewed_at'] = arta_now();
            $request['updated_at'] = arta_now();
            $store['subscriptions'][$request['id']] = $request;
            return $request;
        });
        if (!$request) {
            arta_error('درخواست اشتراک پیدا نشد.', 404);
        }
        if ($decision === 'approve') {
            $settings = simorgh_settings();
            $days = (int) (($settings['plans'][$request['plan']]['days'] ?? 30));
            simorgh_store_mutate('identity', function (array &$store) use ($request, $days): void {
                $user = $store['users'][$request['user_id']] ?? null;
                if ($user) {
                    $user['plan'] = $request['plan'];
                    $user['plan_expires_at'] = gmdate('Y-m-d\TH:i:s\Z', time() + max(1, $days) * 86400);
                    $store['users'][$user['id']] = $user;
                }
            });
            simorgh_notify('اشتراک سیمرغ فعال شد', 'پلن ' . ($settings['plans'][$request['plan']]['name'] ?? $request['plan']) . ' برای حساب تو فعال شد.', [$request['user_id']]);
        }
        simorgh_admin_audit('subscription_review', ['request_id' => $request['id'], 'decision' => $decision]);
        arta_json(['request' => $request]);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/receipts/([a-f0-9]{8,32})$#', $path, $matches)) {
        $billing = simorgh_store_read('billing');
        $receipt = $billing['receipts'][$matches[1]] ?? null;
        if (!$receipt || !is_file((string) $receipt['path'])) {
            arta_error('رسید پیدا نشد.', 404);
        }
        arta_serve_file((string) $receipt['path'], (string) $receipt['name']);
    }

    if ($method === 'GET' && $path === '/api/admin/settings') {
        $settings = simorgh_settings();
        $settings['worker_brain'] = simorgh_worker_brain_public();
        arta_json(['settings' => $settings]);
    }

    if (($method === 'POST' || $method === 'PATCH') && $path === '/api/admin/settings') {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $settings = simorgh_store_mutate('admin', function (array &$store) use ($body) {
            $current = array_merge(simorgh_store_defaults('admin')['settings'], $store['settings']);
            if (isset($body['limits']) && is_array($body['limits'])) {
                foreach (simorgh_model_catalog() as $modelId => $model) {
                    if (array_key_exists($modelId, $body['limits'])) {
                        $current['limits'][$modelId] = max(0, min(10000, (int) $body['limits'][$modelId]));
                    }
                }
            }
            if (isset($body['plans']['pro_max']) && is_array($body['plans']['pro_max'])) {
                $plan = $body['plans']['pro_max'];
                $current['plans']['pro_max'] = [
                    'name' => 'سیمرغ ۱ Pro Max',
                    'price' => max(0, (int) ($plan['price'] ?? 0)),
                    'days' => max(1, min(365, (int) ($plan['days'] ?? 30))),
                ];
            }
            if (array_key_exists('payment_card', $body)) {
                $current['payment_card'] = preg_replace('/\D+/', '', (string) $body['payment_card']);
            }
            if (array_key_exists('payment_card_holder', $body)) {
                $current['payment_card_holder'] = function_exists('mb_substr')
                    ? mb_substr(trim((string) $body['payment_card_holder']), 0, 120)
                    : substr(trim((string) $body['payment_card_holder']), 0, 120);
            }
            if (array_key_exists('google_client_id', $body)) {
                $current['google_client_id'] = trim((string) $body['google_client_id']);
            }
            if (array_key_exists('content_autopilot', $body)) {
                $current['content_autopilot'] = (bool) $body['content_autopilot'];
            }
            if (array_key_exists('gofile_token', $body)) {
                $current['gofile_token'] = trim((string) $body['gofile_token']);
            }
            if (array_key_exists('gofile_folder_id', $body)) {
                $current['gofile_folder_id'] = trim((string) $body['gofile_folder_id']);
            }
            if (array_key_exists('subscriptions_enabled', $body)) {
                $current['subscriptions_enabled'] = (bool) $body['subscriptions_enabled'];
            }
            if (!empty($current['subscriptions_enabled'])) {
                $card = (string) ($current['payment_card'] ?? '');
                if (strlen($card) < 16 || strlen($card) > 19) {
                    arta_error('برای فعال‌کردن اشتراک، شمارهٔ کارت مقصد باید ۱۶ تا ۱۹ رقم باشد.', 422);
                }
                if ((int) ($current['plans']['pro_max']['price'] ?? 0) <= 0) {
                    arta_error('برای فعال‌کردن فروش، قیمت Pro Max را مشخص کن.', 422);
                }
            }
            $store['settings'] = $current;
            return $current;
        });
        if (isset($body['worker_brain']) && is_array($body['worker_brain'])) {
            simorgh_worker_brain_update($body['worker_brain']);
        }
        simorgh_admin_audit('settings_update', ['keys' => array_keys($body)]);
        $settings['worker_brain'] = simorgh_worker_brain_public();
        arta_json(['settings' => $settings]);
    }

    // Content and notification studio.
    if (($method === 'POST' || $method === 'PATCH') && preg_match('#^/api/admin/content/([a-f0-9]{8,32})$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $item = simorgh_store_mutate('content', function (array &$store) use ($matches, $body) {
            $item = $store['items'][$matches[1]] ?? null;
            if (!$item) {
                return null;
            }
            foreach (['title', 'prompt', 'file_id', 'url', 'gofile_url', 'status', 'notes'] as $key) {
                if (array_key_exists($key, $body)) {
                    $item[$key] = $body[$key];
                }
            }
            $item['updated_at'] = arta_now();
            $store['items'][$item['id']] = $item;
            return $item;
        });
        if (!$item) {
            arta_error('محتوا پیدا نشد.', 404);
        }
        simorgh_admin_audit('content_update', ['content_id' => $item['id'], 'keys' => array_keys($body)]);
        arta_json(['item' => $item]);
    }

    if ($method === 'GET' && $path === '/api/admin/content') {
        $store = simorgh_store_read('content');
        $items = array_values($store['items']);
        usort($items, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json(['items' => $items]);
    }

    if ($method === 'POST' && $path === '/api/admin/content') {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $item = simorgh_content_create(
            (string) ($body['type'] ?? 'poster'),
            trim((string) ($body['title'] ?? '')),
            trim((string) ($body['prompt'] ?? ''))
        );
        arta_json(['item' => $item], 201);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/content/([a-f0-9]{8,32})/produce$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $store = simorgh_store_read('content');
        $item = $store['items'][$matches[1]] ?? null;
        if (!$item) {
            arta_error('محتوا پیدا نشد.', 404);
        }
        $agentId = trim((string) ($body['agent_id'] ?? ''));
        $targetAgent = $agentId !== '' ? $agentId : '*';
        $prompt = trim((string) ($body['prompt'] ?? $item['prompt']));
        $command = simorgh_agent_command($targetAgent, 'content_produce', $prompt, [
            'content_id' => $item['id'],
            'content_type' => $item['type'],
            'title' => $item['title'],
            'prompt' => $prompt,
            'autonomous' => false,
        ]);
        simorgh_store_mutate('content', function (array &$store) use ($matches, $agentId): void {
            $store['items'][$matches[1]]['status'] = 'producing';
            $store['items'][$matches[1]]['assigned_agent'] = $agentId !== '' ? $agentId : 'همهٔ ایجنت‌های آماده';
            $store['items'][$matches[1]]['updated_at'] = arta_now();
        });
        simorgh_admin_audit('content_produce', ['content_id' => $item['id'], 'agent_id' => $targetAgent]);
        arta_json(['command' => $command, 'item' => simorgh_store_read('content')['items'][$item['id']]], 201);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/content/([a-f0-9]{8,32})/gofile$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $store = simorgh_store_read('content');
        $item = $store['items'][$matches[1]] ?? null;
        if (!$item) {
            arta_error('محتوا پیدا نشد.', 404);
        }
        $url = trim((string) ($item['url'] ?? ''));
        $fileId = trim((string) ($item['file_id'] ?? ''));
        $local = '';
        if ($fileId !== '') {
            $state = arta_read_state();
            $record = $state['files'][$fileId] ?? null;
            if ($record && is_file((string) ($record['path'] ?? ''))) {
                $local = (string) $record['path'];
            }
        }
        if ($local === '' && $url !== '') {
            $relative = ltrim((string) parse_url($url, PHP_URL_PATH), '/');
            $base = trim((string) ARTA_PUBLIC_BASE, '/');
            if ($base !== '' && str_starts_with($relative, $base . '/')) {
                $relative = substr($relative, strlen($base) + 1);
            }
            $candidate = __DIR__ . '/' . $relative;
            if (is_file($candidate)) {
                $local = $candidate;
            }
        }
        if ($local === '') {
            arta_error('فایل محتوا روی سرور پیدا نشد؛ ابتدا فایل را به استودیو اضافه کن.', 422);
        }
        $upload = simorgh_gofile_upload($local, (string) ($item['title'] ?: basename($local)), arta_content_type($local));
        $updated = simorgh_store_mutate('content', function (array &$store) use ($matches, $upload): array {
            $item = $store['items'][$matches[1]];
            $item['gofile_url'] = $upload['url'];
            $item['gofile_data'] = $upload['data'];
            $item['status'] = 'ready';
            $item['updated_at'] = arta_now();
            $store['items'][$matches[1]] = $item;
            return $item;
        });
        simorgh_admin_audit('content_gofile', ['content_id' => $item['id'], 'url' => $upload['url']]);
        arta_json(['item' => $updated, 'gofile_url' => $upload['url']]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/content/([a-f0-9]{8,32})/publish$#', $path, $matches)) {
        simorgh_require_admin_csrf();
        $body = arta_body();
        $store = simorgh_store_read('content');
        $item = $store['items'][$matches[1]] ?? null;
        if (!$item) {
            arta_error('محتوا پیدا نشد.', 404);
        }
        $notification = simorgh_notify(
            trim((string) ($body['title'] ?? $item['title'])) ?: 'خبر تازهٔ سیمرغ',
            trim((string) ($body['message'] ?? $item['prompt'])),
            is_array($body['user_ids'] ?? null) ? $body['user_ids'] : [],
            (string) ($item['gofile_url'] ?: $item['url'] ?: '')
        );
        simorgh_store_mutate('content', function (array &$store) use ($matches): void {
            $store['items'][$matches[1]]['status'] = 'published';
            $store['items'][$matches[1]]['published_at'] = arta_now();
        });
        arta_json(['notification' => $notification]);
    }

    if ($method === 'GET' && $path === '/api/admin/audit') {
        $store = simorgh_store_read('admin');
        arta_json(['audit' => array_reverse($store['audit'])]);
    }

    return false;
}
