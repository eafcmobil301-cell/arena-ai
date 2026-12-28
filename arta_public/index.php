<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
if ($method === 'OPTIONS') {
    header('Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, X-ARTA-Agent-Key, X-Simorgh-Agent-Key, X-Simorgh-Agent-Id, X-Simorgh-Agent-Token, Range');
    header('Access-Control-Max-Age: 600');
    http_response_code(204);
    exit;
}

$uriPath = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
$base = ARTA_PUBLIC_BASE;
if ($uriPath === $base || str_starts_with($uriPath, $base . '/')) {
    $path = substr($uriPath, strlen($base));
} else {
    $path = $uriPath;
}
$path = '/' . ltrim($path, '/');

try {
    if (preg_match('#^/api/conversations/[a-f0-9]{8,32}/arena(?:/[a-f0-9]{8,32})?$#', $path)) {
        require_once __DIR__ . '/relay.php';
        arta_relay_web_handle($method, $path);
        exit;
    }

    if (simorgh_handle_platform_routes($method, $path)) {
        exit;
    }

    if ($path === '/' || $path === '/index.php') {
        header('Content-Type: text/html; charset=utf-8');
        header('Cache-Control: no-store');
        readfile(__DIR__ . '/index.html');
        exit;
    }

    if ($path === '/admin' || $path === '/admin/') {
        header('Content-Type: text/html; charset=utf-8');
        header('Cache-Control: no-store');
        readfile(__DIR__ . '/admin.html');
        exit;
    }

    if (str_starts_with($path, '/api/relay/')) {
        require_once __DIR__ . '/relay.php';
        arta_relay_handle($method, $path);
        exit;
    }

    if (!str_starts_with($path, '/api/')) {
        arta_error('نشانی پیدا نشد.', 404);
    }

    if ($method === 'GET' && $path === '/api/health') {
        $state = arta_read_state();
        $bridge = arta_bridge_status($state);
        $dispatcher = simorgh_dispatcher_status();
        $workersOnline = (int) ($dispatcher['online_workers'] ?? 0) > 0;
        arta_json([
            'ok' => true,
            'app' => 'Simorgh',
            'app_fa' => 'سیمرغ',
            'version' => '2.0-simorgh',
            'ffmpeg' => null,
            'speech' => 'browser-web-speech',
            'search' => ['provider' => 'agent', 'configured' => $bridge['online'] || $workersOnline],
            'brain' => [
                'configured' => true,
                'provider' => 'simorgh-agent-bridge',
                'model' => 'simorgh-1',
                'online' => $bridge['online'] || $workersOnline,
            ],
            'agent_bridge' => $bridge,
            'dispatcher' => $dispatcher,
            'media_search' => ['enabled' => false, 'provider' => 'agent'],
            'director' => true,
            'public_base' => ARTA_PUBLIC_BASE,
            'web_crypto' => function_exists('openssl_private_decrypt') && function_exists('openssl_decrypt'),
        ]);
    }

    // Lightweight, read-only heartbeat status for a small set of Agent IDs.
    // This intentionally exposes no tokens, messages, jobs, or user data; it
    // lets a user-owned browser companion reconnect only its own workers.
    if ($method === 'GET' && $path === '/api/agents/status') {
        $rawIds = (string) ($_GET['ids'] ?? '');
        $ids = array_values(array_unique(array_filter(array_map(
            static fn($id) => trim($id),
            explode(',', $rawIds)
        ), static fn($id) => (bool) preg_match('/^[a-zA-Z0-9_-]{1,80}$/', $id))));
        $ids = array_slice($ids, 0, 40);
        $store = simorgh_store_read('agents');
        $agents = [];
        foreach ($ids as $agentId) {
            $agent = $store['agents'][$agentId] ?? null;
            $online = is_array($agent)
                && empty($agent['removed_at'])
                && simorgh_agent_is_online($agent);
            $agents[] = [
                'id' => $agentId,
                'online' => $online,
                'status' => $online
                    ? (((int) ($agent['active_jobs'] ?? 0)) > 0 ? 'busy' : 'online')
                    : 'offline',
            ];
        }
        arta_json(['agents' => $agents]);
    }

    if ($method === 'GET' && $path === '/api/tools') {
        arta_json(['tools' => []]);
    }

    if ($method === 'GET' && $path === '/api/agent-bridge/status') {
        arta_json(arta_bridge_status(arta_read_state()));
    }

    if ($method === 'GET' && $path === '/api/agent-bridge/web') {
        $payload = arta_web_payload();
        $expectedKey = arta_agent_key();
        $candidateKey = (string) ($payload['key'] ?? '');
        if ($expectedKey === '' || !hash_equals($expectedKey, $candidateKey)) {
            arta_error('کلید Agent معتبر نیست.', 401);
        }
        $action = (string) ($payload['action'] ?? '');
        $requestId = (string) ($payload['request_id'] ?? '');

        if ($action === 'heartbeat') {
            $at = arta_now();
            arta_mutate_state(function (array &$state) use ($at): void {
                $state['last_heartbeat'] = $at;
            });
            arta_json(['online' => true, 'at' => $at]);
        }

        if ($action === 'status') {
            arta_json(arta_bridge_status(arta_read_state()));
        }

        if ($action === 'inbox') {
            simorgh_dispatch_requests();
            $state = arta_read_state();
            $pending = arta_bridge_assistant_requests($state['requests'], 'pending');
            usort($pending, fn($a, $b) => strcmp((string) $a['created_at'], (string) $b['created_at']));
            arta_json(['requests' => $pending]);
        }

        if ($action === 'command') {
            $message = trim((string) ($payload['message'] ?? ''));
            if ($message === '') {
                arta_error('پیام خالی است.');
            }
            $message = function_exists('mb_substr') ? mb_substr($message, 0, 4000) : substr($message, 0, 4000);
            $requestId = arta_id();
            $jobId = arta_id();
            $now = arta_now();
            $created = arta_mutate_state(function (array &$state) use ($requestId, $jobId, $message, $now) {
                $state['requests'][$requestId] = [
                    'id' => $requestId,
                    'message' => $message,
                    'file_id' => null,
                    'subtitle_file_id' => null,
                    'status' => 'pending',
                    'created_at' => $now,
                    'claimed_at' => null,
                    'answered_at' => null,
                    'response' => null,
                    'route' => 'assistant',
                ];
                $state['jobs'][$jobId] = [
                    'id' => $jobId,
                    'request_id' => $requestId,
                    'kind' => 'agent-bridge',
                    'title' => 'پاسخ Agent متصل',
                    'status' => 'running',
                    'progress' => 0.08,
                    'message' => 'درخواست برای Agent ارسال شد؛ در حال خواندن و پاسخ…',
                    'created_at' => $now,
                    'updated_at' => $now,
                    'logs' => [
                        ['at' => $now, 'message' => 'پیام کاربر در پل عمومی سیمرغ ثبت شد'],
                    ],
                    'result' => null,
                    'error' => null,
                ];
                return ['request_id' => $requestId, 'job_id' => $jobId];
            });
            arta_json($created);
        }

        if ($action === 'claim') {
            if (!preg_match('/^[a-f0-9]{8,32}$/', $requestId)) {
                arta_error('شناسهٔ درخواست معتبر نیست.');
            }
            $request = arta_mutate_state(function (array &$state) use ($requestId) {
                $item = $state['requests'][$requestId] ?? null;
                if (!$item) {
                    return null;
                }
                if (!arta_bridge_request_is_assistant($item)) {
                    arta_error('این درخواست به Worker متصل تخصیص یافته است.', 409);
                }
                if (($item['status'] ?? '') === 'pending') {
                    $item['status'] = 'claimed';
                    $item['claimed_at'] = arta_now();
                    $state['requests'][$requestId] = $item;
                }
                return $item;
            });
            if (!$request) {
                arta_error('درخواست پیدا نشد.', 404);
            }
            arta_json(['request' => $request]);
        }

        if ($action === 'respond') {
            if (!preg_match('/^[a-f0-9]{8,32}$/', $requestId)) {
                arta_error('شناسهٔ درخواست معتبر نیست.');
            }
            $answer = trim((string) ($payload['answer'] ?? ''));
            $result = $payload['result'] ?? [];
            if ($answer === '') {
                arta_error('پاسخ نمی‌تواند خالی باشد.');
            }
            if (!is_array($result)) {
                $result = [];
            }
            $request = arta_mutate_state(function (array &$state) use ($requestId, $answer, $result) {
                $item = $state['requests'][$requestId] ?? null;
                if (!$item) {
                    return null;
                }
                if (!arta_bridge_request_is_assistant($item)) {
                    arta_error('این درخواست متعلق به Agent Bridge نیست.', 409);
                }
                $item['status'] = 'completed';
                $item['answered_at'] = arta_now();
                $item['response'] = [
                    'answer' => function_exists('mb_substr') ? mb_substr($answer, 0, 30000) : substr($answer, 0, 30000),
                    'result' => $result,
                ];
                $state['requests'][$requestId] = $item;
                return $item;
            });
            if (!$request) {
                arta_error('درخواست پیدا نشد.', 404);
            }
            simorgh_append_assistant_message($requestId, $answer, $result);
            arta_json(['request' => $request]);
        }

        if ($action === 'request') {
            $state = arta_read_state();
            $request = $state['requests'][$requestId] ?? null;
            if (!$request) {
                arta_error('درخواست پیدا نشد.', 404);
            }
            arta_json(['request' => $request]);
        }

        if ($action === 'job') {
            $jobId = (string) ($payload['job_id'] ?? '');
            $state = arta_read_state();
            $job = $state['jobs'][$jobId] ?? null;
            if (!$job) {
                arta_error('اجرا پیدا نشد.', 404);
            }
            arta_json(['job' => arta_public_job($job)]);
        }

        arta_error('کنش وب پشتیبانی نمی‌شود.', 400);
    }

    if ($method === 'POST' && $path === '/api/agent-bridge/heartbeat') {
        arta_require_agent();
        $at = arta_now();
        arta_mutate_state(function (array &$state) use ($at): void {
            $state['last_heartbeat'] = $at;
        });
        $body = arta_body();
        $agent = arta_bridge_touch_agent($body);
        arta_json(['online' => true, 'at' => $at, 'agent' => $agent, 'agent_id' => $agent['id']]);
    }

    if ($method === 'POST' && $path === '/api/agent-bridge/agents/register') {
        arta_require_agent();
        $body = arta_body();
        if (empty($body['agent_id'])) {
            arta_error('شناسهٔ ایجنت لازم است.');
        }
        $body['bridge_enabled'] = true;
        $agent = simorgh_agent_register($body);
        arta_json(['agent' => $agent], 201);
    }

    if ($method === 'GET' && $path === '/api/agent-bridge/commands') {
        arta_require_agent();
        $agentId = (string) ($_GET['agent_id'] ?? '');
        if ($agentId === '') {
            arta_error('شناسهٔ ایجنت لازم است.');
        }
        arta_json(['commands' => simorgh_agent_commands($agentId, !empty($_GET['claim']))]);
    }

    if ($method === 'POST' && preg_match('#^/api/agent-bridge/commands/([a-f0-9]{8,32})/respond$#', $path, $matches)) {
        arta_require_agent();
        $body = arta_body();
        $agentId = (string) ($body['agent_id'] ?? '');
        $response = trim((string) ($body['response'] ?? $body['answer'] ?? ''));
        if ($agentId === '' || $response === '') {
            arta_error('شناسهٔ ایجنت و پاسخ لازم است.');
        }
        $command = simorgh_complete_agent_command($agentId, $matches[1], $response);
        if (!$command) {
            arta_error('دستور پیدا نشد.', 404);
        }
        $meetingId = (string) ($command['payload']['meeting_id'] ?? '');
        if ($meetingId !== '') {
            simorgh_meeting_add_message($meetingId, 'agent', $response, $agentId);
        }
        arta_json(['command' => $command]);
    }

    if ($method === 'GET' && $path === '/api/agent-bridge/inbox') {
        arta_require_agent();
        $agentId = arta_bridge_agent_id();
        $dispatch = simorgh_bridge_dispatch_requests();
        $state = arta_read_state();
        $pending = array_values(array_filter(
            arta_bridge_assistant_requests($state['requests'], 'pending'),
            fn($request) => (string) ($request['assigned_agent_id'] ?? '') === $agentId
        ));
        usort($pending, fn($a, $b) => strcmp((string) $a['created_at'], (string) $b['created_at']));
        $pending = array_map(function ($request) {
            $conversationId = (string) ($request['conversation_id'] ?? '');
            $request['messages'] = $conversationId !== '' ? simorgh_conversation_messages($conversationId) : [];
            $request['history'] = is_array($request['context'] ?? null) ? $request['context'] : [];
            return simorgh_agent_enrich_request($request);
        }, $pending);
        arta_json(['requests' => $pending, 'agent_id' => $agentId, 'dispatch' => $dispatch]);
    }

    if (preg_match('#^/api/agent-bridge/requests/([a-f0-9]{8,32})$#', $path, $matches)) {
        arta_require_agent();
        $requestId = $matches[1];
        $state = arta_read_state();
        $request = $state['requests'][$requestId] ?? null;
        if (!$request) {
            arta_error('درخواست پیدا نشد.', 404);
        }
        if ($method === 'GET') {
            $conversationId = (string) ($request['conversation_id'] ?? '');
            $request['messages'] = $conversationId !== '' ? simorgh_conversation_messages($conversationId) : [];
            $request['history'] = is_array($request['context'] ?? null) ? $request['context'] : [];
            arta_json(['request' => simorgh_agent_enrich_request($request)]);
        }
        arta_error('روش درخواست پشتیبانی نمی‌شود.', 405);
    }

    if ($method === 'POST' && preg_match('#^/api/agent-bridge/requests/([a-f0-9]{8,32})/claim$#', $path, $matches)) {
        arta_require_agent();
        $requestId = $matches[1];
        $body = arta_body();
        $agentId = arta_bridge_agent_id($body);
        simorgh_bridge_dispatch_requests();
        $request = arta_mutate_state(function (array &$state) use ($requestId, $agentId) {
            $item = $state['requests'][$requestId] ?? null;
            if (!$item) {
                return null;
            }
            if (!arta_bridge_request_is_assistant($item)) {
                arta_error('این درخواست به Worker متصل تخصیص یافته است.', 409);
            }
            $assigned = (string) ($item['assigned_agent_id'] ?? '');
            if ($assigned !== '' && $assigned !== $agentId) {
                arta_error('Agent manager این درخواست را به ایجنت دیگری اختصاص داده است.', 409);
            }
            if (($item['status'] ?? '') === 'claimed' && (string) ($item['claimed_by'] ?? '') !== $agentId) {
                arta_error('این درخواست توسط ایجنت دیگری گرفته شده است.', 409);
            }
            if (!in_array(($item['status'] ?? ''), ['pending', 'claimed'], true)) {
                arta_error('این درخواست دیگر در صف اجرا نیست.', 409);
            }
            $item['status'] = 'claimed';
            $item['assigned_agent_id'] = $agentId;
            $item['claimed_by'] = $agentId;
            $item['claimed_at'] = arta_now();
            $item['lease_expires_at'] = gmdate('Y-m-d\TH:i:s\Z', time() + SIMORGH_REQUEST_LEASE_SECONDS);
            $state['requests'][$requestId] = $item;
            return $item;
        });
        if (!$request) {
            arta_error('درخواست پیدا نشد.', 404);
        }
        $conversationId = (string) ($request['conversation_id'] ?? '');
        $request['messages'] = $conversationId !== '' ? simorgh_conversation_messages($conversationId) : [];
        $request['history'] = is_array($request['context'] ?? null) ? $request['context'] : [];
        $request = simorgh_agent_enrich_request($request);
        simorgh_admin_audit('agent_bridge_request_claim', ['agent_id' => $agentId, 'request_id' => $requestId]);
        arta_json(['request' => $request]);
    }

    if ($method === 'POST' && preg_match('#^/api/agent-bridge/requests/([a-f0-9]{8,32})/respond$#', $path, $matches)) {
        arta_require_agent();
        $requestId = $matches[1];
        $body = arta_body();
        $agentId = arta_bridge_agent_id($body);
        $answer = trim((string) ($body['answer'] ?? ''));
        $result = $body['result'] ?? [];
        if ($answer === '') {
            arta_error('پاسخ نمی‌تواند خالی باشد.');
        }
        if (!is_array($result)) {
            $result = [];
        }
        $request = arta_mutate_state(function (array &$state) use ($requestId, $agentId, $answer, $result) {
            $item = $state['requests'][$requestId] ?? null;
            if (!$item) {
                return null;
            }
            if (!arta_bridge_request_is_assistant($item)) {
                arta_error('این درخواست متعلق به Agent Bridge نیست.', 409);
            }
            $assigned = (string) ($item['assigned_agent_id'] ?? '');
            if ($assigned !== '' && $assigned !== $agentId) {
                arta_error('این درخواست توسط Agent manager به ایجنت دیگری داده شده است.', 409);
            }
            if (($item['status'] ?? '') === 'claimed' && (string) ($item['claimed_by'] ?? '') !== $agentId) {
                arta_error('این درخواست در اختیار ایجنت دیگری است.', 409);
            }
            $item['status'] = 'completed';
            $item['assigned_agent_id'] = $agentId;
            $item['claimed_by'] = $agentId;
            $item['answered_at'] = arta_now();
            $item['response'] = [
                'answer' => function_exists('mb_substr') ? mb_substr($answer, 0, 30000) : substr($answer, 0, 30000),
                'result' => simorgh_result_for_display($result, (string) ($item['display_mode'] ?? 'technical')),
            ];
            $state['requests'][$requestId] = $item;
            return $item;
        });
        if (!$request) {
            arta_error('درخواست پیدا نشد.', 404);
        }
        $result = simorgh_result_for_display($result, (string) ($request['display_mode'] ?? 'technical'));
        if (empty($result['stages']) && !empty($request['stages']) && is_array($request['stages'])) {
            $result['stages'] = $request['stages'];
        }
        if (empty($result['activities']) && !empty($request['activities']) && is_array($request['activities'])) {
            $result['activities'] = $request['activities'];
        }
        if (empty($result['preview']) && !empty($request['preview_result']) && is_array($request['preview_result'])) {
            $result['preview'] = $request['preview_result'];
        }
        $storedResponse = is_array($request['response'] ?? null) ? $request['response'] : [];
        $storedResponse['result'] = $result;
        arta_mutate_state(function (array &$state) use ($requestId, $storedResponse): void {
            if (!empty($state['requests'][$requestId])) {
                $state['requests'][$requestId]['response'] = $storedResponse;
            }
        });
        simorgh_append_assistant_message($requestId, $answer, $result);
        arta_json(['request' => $request]);
    }

    if ($method === 'POST' && preg_match('#^/api/agent-bridge/requests/([a-f0-9]{8,32})/progress$#', $path, $matches)) {
        arta_require_agent();
        $body = arta_body();
        $agentId = arta_bridge_agent_id($body);
        $state = arta_read_state();
        $request = $state['requests'][$matches[1]] ?? null;
        if (!$request || !arta_bridge_request_is_assistant($request)) {
            arta_error('درخواست Agent Bridge پیدا نشد.', 404);
        }
        $assigned = (string) ($request['assigned_agent_id'] ?? '');
        if ($assigned !== '' && $assigned !== $agentId) {
            arta_error('این درخواست به ایجنت دیگری اختصاص دارد.', 403);
        }
        $updated = simorgh_record_request_progress($matches[1], $body, $agentId, 'assistant');
        arta_json(['request' => $updated]);
    }

    if ($method === 'POST' && $path === '/api/agent-bridge/artifacts') {
        arta_require_agent();
        $requestId = (string) ($_POST['request_id'] ?? '');
        if (!preg_match('/^[a-f0-9]{8,32}$/', $requestId)) {
            arta_error('شناسهٔ درخواست برای فایل معتبر نیست.');
        }
        $state = arta_read_state();
        $request = $state['requests'][$requestId] ?? null;
        if (!$request) {
            arta_error('درخواست فایل پیدا نشد.', 404);
        }
        if (!arta_bridge_request_is_assistant($request)) {
            arta_error('این درخواست متعلق به Agent Bridge نیست.', 409);
        }
        if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
            arta_error('فایل خروجی Agent ارسال نشد.');
        }
        $upload = $_FILES['file'];
        if (($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            arta_error('آپلود فایل خروجی Agent کامل نشد.');
        }
        $size = (int) ($upload['size'] ?? 0);
        if ($size <= 0 || $size > ARTA_MAX_UPLOAD_BYTES) {
            arta_error('حجم فایل خروجی Agent مجاز نیست.', 413);
        }
        $requestedName = basename(trim((string) ($_POST['name'] ?? '')));
        $original = $requestedName !== '' ? $requestedName : basename((string) ($upload['name'] ?? 'artifact.bin'));
        $extension = strtolower(pathinfo($original, PATHINFO_EXTENSION));
        $allowed = ['mp4','mov','mkv','webm','avi','m4v','mp3','wav','m4a','aac','ogg','jpg','jpeg','png','webp','gif','svg','zip','pdf','json','txt','md','srt'];
        if (!in_array($extension, $allowed, true)) {
            arta_error('پسوند فایل خروجی Agent پشتیبانی نمی‌شود.', 422);
        }
        $kind = trim((string) ($_POST['kind'] ?? ''));
        if (!in_array($kind, ['video', 'audio', 'image', 'subtitle', 'archive', 'document', 'other'], true)) {
            $kind = arta_file_kind($extension);
        }
        $media = [];
        $mediaRaw = (string) ($_POST['media'] ?? '');
        if ($mediaRaw !== '') {
            $decodedMedia = json_decode($mediaRaw, true);
            if (is_array($decodedMedia)) {
                $media = $decodedMedia;
            }
        }
        $id = arta_id();
        $destination = arta_data_dir() . '/uploads/' . $id . '.' . $extension;
        if (!@move_uploaded_file((string) $upload['tmp_name'], $destination)) {
            arta_error('ذخیرهٔ فایل خروجی Agent ممکن نشد.', 500);
        }
        @chmod($destination, 0640);
        $record = [
            'id' => $id,
            'name' => $original,
            'kind' => $kind,
            'source' => 'simorgh-agent-bridge',
            'user_id' => (string) ($request['user_id'] ?? ''),
            'visibility' => 'private',
            'path' => $destination,
            'created_at' => arta_now(),
            'size_bytes' => $size,
            'media' => $media,
            'request_id' => $requestId,
        ];
        arta_mutate_state(function (array &$state) use ($record): void {
            $state['files'][$record['id']] = $record;
        });
        arta_json([
            'file' => arta_file_public($record),
            'request_id' => $requestId,
        ], 201);
    }

    if ($method === 'POST' && $path === '/api/agent/command') {
        $body = arta_body();
        $message = trim((string) ($body['message'] ?? ''));
        if ($message === '') {
            arta_error('پیام خالی است.');
        }
        if (function_exists('mb_substr')) {
            $message = mb_substr($message, 0, 4000);
        } else {
            $message = substr($message, 0, 4000);
        }
        $fileId = isset($body['file_id']) && is_string($body['file_id']) ? $body['file_id'] : null;
        $subtitleId = isset($body['subtitle_file_id']) && is_string($body['subtitle_file_id']) ? $body['subtitle_file_id'] : null;
        $requestId = arta_id();
        $jobId = arta_id();
        $now = arta_now();
        $reply = 'پیامت مستقیم برای Agent متصل رفت؛ همین‌جا پاسخ را می‌گیرد.';
        $displayMode = ($body['display_mode'] ?? 'technical') === 'clean' ? 'clean' : 'technical';
        $job = arta_mutate_state(function (array &$state) use ($requestId, $jobId, $message, $fileId, $subtitleId, $now, $reply, $displayMode) {
            $state['requests'][$requestId] = [
                'id' => $requestId,
                'message' => $message,
                'file_id' => $fileId,
                'subtitle_file_id' => $subtitleId,
                'display_mode' => $displayMode,
                'status' => 'pending',
                'created_at' => $now,
                'claimed_at' => null,
                'answered_at' => null,
                'response' => null,
                'route' => 'assistant',
            ];
            $job = [
                'id' => $jobId,
                'request_id' => $requestId,
                'kind' => 'agent-bridge',
                'title' => 'پاسخ Agent متصل',
                'status' => 'running',
                'progress' => 0.08,
                'message' => 'درخواست برای Agent ارسال شد؛ در حال خواندن و پاسخ…',
                'display_mode' => $displayMode,
                'created_at' => $now,
                'updated_at' => $now,
                'logs' => [
                    ['at' => $now, 'message' => 'پیام کاربر در پل عمومی سیمرغ ثبت شد'],
                ],
                'result' => null,
                'error' => null,
            ];
            $state['jobs'][$jobId] = $job;
            return $job;
        });
        arta_json([
            'plan' => [
                'intent' => 'arena_agent',
                'reply' => $reply,
                'steps' => [
                    ['tool' => 'arena.agent', 'label' => 'خواندن درخواست و پاسخ مستقیم Agent'],
                ],
                'requires_media' => false,
            ],
            'reply' => $reply,
            'job' => arta_public_job($job),
        ]);
    }

    if ($method === 'GET' && $path === '/api/jobs') {
        $user = simorgh_require_user();
        $state = arta_read_state();
        $jobs = array_values(array_filter($state['jobs'], function ($job) use ($state, $user) {
            $ownerId = (string) ($job['user_id'] ?? ($state['requests'][$job['request_id'] ?? '']['user_id'] ?? ''));
            return $ownerId !== '' && hash_equals($ownerId, (string) $user['id']);
        }));
        usort($jobs, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json(['jobs' => array_map('arta_public_job', array_slice($jobs, 0, 30))]);
    }

    if ($method === 'GET' && preg_match('#^/api/jobs/([a-f0-9]{8,32})$#', $path, $matches)) {
        $user = simorgh_require_user();
        $jobId = $matches[1];
        $job = arta_mutate_state(function (array &$state) use ($jobId, $user) {
            $job = $state['jobs'][$jobId] ?? null;
            if (!$job) {
                return null;
            }
            $ownerId = (string) ($job['user_id'] ?? ($state['requests'][$job['request_id'] ?? '']['user_id'] ?? ''));
            if ($ownerId === '' || !hash_equals($ownerId, (string) $user['id'])) {
                return null;
            }
            $requestId = $job['request_id'] ?? '';
            $request = $state['requests'][$requestId] ?? null;
            if ($request && ($request['status'] ?? '') === 'completed') {
                $response = is_array($request['response'] ?? null) ? $request['response'] : [];
                $extra = is_array($response['result'] ?? null) ? $response['result'] : [];
                $answer = (string) ($response['answer'] ?? '');
                $route = (string) ($request['route'] ?? 'assistant');
                $agentId = (string) ($request['claimed_by'] ?? $request['assigned_agent_id'] ?? '');
                $stages = is_array($request['stages'] ?? null) ? $request['stages'] : [];
                if (empty($extra['stages']) && $stages) {
                    $extra['stages'] = $stages;
                }
                if (empty($extra['preview']) && !empty($request['preview_result']) && is_array($request['preview_result'])) {
                    $extra['preview'] = $request['preview_result'];
                }
                $result = array_merge($extra, [
                    'answer' => $answer,
                    'summary' => (string) ($extra['summary'] ?? ''),
                    'bridge' => [
                        'request_id' => $requestId,
                        'agent' => $route === 'assistant' ? 'سیمرغ · Agent Bridge' : 'سیمرغ · Worker',
                        'agent_id' => $agentId,
                        'status' => 'answered',
                        'route' => $route,
                    ],
                ]);
                if ($route === 'assistant' && empty($result['worker_id'])) {
                    $result['worker_id'] = $agentId !== '' ? $agentId : 'simorgh-tool-agent';
                }
                $job['status'] = 'completed';
                $job['progress'] = 1.0;
                $job['message'] = 'انجام شد';
                $job['stage'] = 'completed';
                $job['stages'] = $stages;
                if (!empty($request['preview_result'])) {
                    $job['preview'] = $request['preview_result'];
                }
                $job['result'] = $result;
                $job['updated_at'] = arta_now();
                $logs = $job['logs'] ?? [];
                $last = $logs ? $logs[count($logs) - 1] : null;
                if (!$last || ($last['message'] ?? '') !== 'پاسخ در همان گفت‌وگو ثبت شد') {
                    $logs[] = ['at' => arta_now(), 'message' => 'پاسخ در همان گفت‌وگو ثبت شد', 'stage' => 'completed'];
                }
                $job['logs'] = array_slice($logs, -80);
                $state['jobs'][$jobId] = $job;
            } elseif ($request) {
                $job['status'] = 'running';
                $job['stages'] = is_array($request['stages'] ?? null) ? $request['stages'] : ($job['stages'] ?? []);
                if (!empty($request['preview_result']) && is_array($request['preview_result'])) {
                    $job['preview'] = $request['preview_result'];
                }
                if (($request['status'] ?? '') === 'claimed') {
                    $job['progress'] = max(0.18, (float) ($request['progress'] ?? 0.18));
                    $agentName = (string) ($request['claimed_by'] ?? $request['assigned_agent_id'] ?? 'Agent');
                    $job['message'] = (string) ($request['progress_message'] ?? ('درخواست در اختیار ' . $agentName . ' است؛ در حال انجام…'));
                } else {
                    $job['progress'] = max(0.08, (float) ($request['progress'] ?? 0.08));
                    $job['message'] = (string) ($request['progress_message'] ?? 'در حال انتخاب خلوت‌ترین Agent برای انجام دستور…');
                }
                $job['stage'] = (string) ($request['progress_stage'] ?? ((($request['status'] ?? '') === 'claimed') ? 'reading' : 'assigned'));
                $job['assigned_agent_id'] = (string) ($request['assigned_agent_id'] ?? '');
                $job['updated_at'] = arta_now();
                $state['jobs'][$jobId] = $job;
            } elseif (($job['status'] ?? '') !== 'completed') {
                $job['status'] = 'running';
                $job['progress'] = max(0.08, (float) ($job['progress'] ?? 0.08));
                $job['message'] = 'درخواست ثبت شد؛ در حال بررسی گفت‌وگو…';
                $state['jobs'][$jobId] = $job;
            }
            return $job;
        });
        if (!$job) {
            arta_error('اجرا پیدا نشد.', 404);
        }
        arta_json(['job' => arta_public_job($job)]);
    }

    if ($method === 'GET' && preg_match('#^/api/jobs/([a-f0-9]{8,32})/plan$#', $path, $matches)) {
        $user = simorgh_require_user();
        $state = arta_read_state();
        $job = $state['jobs'][$matches[1]] ?? null;
        $ownerId = $job ? (string) ($job['user_id'] ?? ($state['requests'][$job['request_id'] ?? '']['user_id'] ?? '')) : '';
        if (!$job || $ownerId === '' || !hash_equals($ownerId, (string) $user['id'])) {
            arta_error('اجرا پیدا نشد.', 404);
        }
        arta_json(['plan' => ['intent' => 'arena_agent', 'reply' => '', 'steps' => []]]);
    }

    if ($method === 'POST' && $path === '/api/upload') {
        $adminContext = simorgh_admin_context();
        $uploadAsAdmin = $adminContext !== null
            && (!empty($adminContext['via_agent_headers'])
                || hash_equals((string) ($adminContext['session']['csrf'] ?? ''), (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')));
        if ($uploadAsAdmin) {
            simorgh_require_admin();
            $ownerId = 'admin';
            $visibility = 'public';
        } else {
            $uploadUser = simorgh_require_user();
            simorgh_require_csrf();
            $ownerId = (string) $uploadUser['id'];
            $visibility = 'private';
        }
        if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
            arta_error('فایل ارسال نشد.');
        }
        $upload = $_FILES['file'];
        if (($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            arta_error('آپلود فایل انجام نشد؛ محدودیت حجم PHP هاست را بررسی کنید.');
        }
        $original = basename((string) ($upload['name'] ?? 'upload.bin'));
        $extension = strtolower(pathinfo($original, PATHINFO_EXTENSION));
        $allowed = ['mp4','mov','mkv','webm','avi','m4v','mp3','wav','m4a','aac','ogg','jpg','jpeg','png','webp','srt'];
        if (!in_array($extension, $allowed, true)) {
            arta_error('پسوند فایل پشتیبانی نمی‌شود.');
        }
        $size = (int) ($upload['size'] ?? 0);
        if ($size <= 0) {
            arta_error('فایل خالی است.');
        }
        if ($size > ARTA_MAX_UPLOAD_BYTES) {
            arta_error('حجم فایل از سقف مجاز بیشتر است.', 413);
        }
        $id = arta_id();
        $filename = $id . '.' . $extension;
        $destination = arta_data_dir() . '/uploads/' . $filename;
        if (!@move_uploaded_file((string) $upload['tmp_name'], $destination)) {
            arta_error('ذخیره فایل آپلودشده ممکن نشد.', 500);
        }
        @chmod($destination, 0640);
        $now = arta_now();
        $record = [
            'id' => $id,
            'name' => $original,
            'kind' => arta_file_kind($extension),
            'source' => 'upload',
            'user_id' => $ownerId,
            'visibility' => $visibility,
            'path' => $destination,
            'created_at' => $now,
            'size_bytes' => $size,
            'media' => [],
        ];
        arta_mutate_state(function (array &$state) use ($record): void {
            $state['files'][$record['id']] = $record;
        });
        arta_json(['file' => arta_file_public($record), 'media' => []]);
    }

    if ($method === 'GET' && $path === '/api/files') {
        $user = simorgh_require_user();
        $state = arta_read_state();
        $files = array_values(array_filter($state['files'], function ($record) use ($user) {
            return ($record['user_id'] ?? '') === $user['id'];
        }));
        usort($files, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        arta_json(['files' => array_map('arta_file_public', array_slice($files, 0, 100))]);
    }

    if ($method === 'GET' && preg_match('#^/api/files/([a-f0-9]{8,32})$#', $path, $matches)) {
        $state = arta_read_state();
        $record = $state['files'][$matches[1]] ?? null;
        if (!$record || !is_file((string) $record['path'])) {
            arta_error('فایل پیدا نشد.', 404);
        }
        if (($record['visibility'] ?? 'private') !== 'public') {
            $user = simorgh_current_user();
            $ownerId = (string) ($record['user_id'] ?? '');
            if (!$user || $ownerId === '' || !hash_equals($ownerId, (string) $user['id'])) {
                arta_error('فایل پیدا نشد.', 404);
            }
        }
        arta_serve_file((string) $record['path'], (string) $record['name']);
    }

    if ($method === 'DELETE' && preg_match('#^/api/files/([a-f0-9]{8,32})$#', $path, $matches)) {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $id = $matches[1];
        $record = arta_mutate_state(function (array &$state) use ($id, $user) {
            $record = $state['files'][$id] ?? null;
            if (!$record || ($record['user_id'] ?? '') !== $user['id']) {
                return null;
            }
            unset($state['files'][$id]);
            return $record;
        });
        if (!$record) {
            arta_error('فایل پیدا نشد.', 404);
        }
        $path = (string) ($record['path'] ?? '');
        $uploads = realpath(arta_data_dir() . '/uploads');
        $real = $path ? realpath($path) : false;
        if ($real && $uploads && str_starts_with($real, $uploads . DIRECTORY_SEPARATOR)) {
            @unlink($real);
        }
        arta_json(['ok' => true]);
    }

    if ($method === 'GET' && $path === '/api/brain/status') {
        $bridge = arta_bridge_status(arta_read_state());
        arta_json([
            'configured' => true,
            'provider' => 'simorgh-agent-bridge',
            'model' => 'simorgh-1',
            'online' => $bridge['online'],
        ]);
    }

    if ($method === 'GET' && $path === '/api/search/status') {
        arta_json(['provider' => 'simorgh-agent', 'configured' => true]);
    }

    if ($method === 'GET' && $path === '/api/music/catalog') {
        arta_json(['items' => []]);
    }

    arta_error('این مسیر در پل عمومی سیمرغ فعال نیست.', 404);
} catch (Throwable $error) {
    error_log('Simorgh public bridge: ' . $error->getMessage());
    arta_error('خطای داخلی پل سیمرغ.', 500);
}
