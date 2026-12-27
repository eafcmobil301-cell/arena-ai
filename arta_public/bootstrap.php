<?php
declare(strict_types=1);

define('ARTA_PUBLIC_BASE', getenv('ARTA_PUBLIC_BASE') ?: '/arta-studio');
define('ARTA_PUBLIC_ORIGIN', getenv('ARTA_PUBLIC_ORIGIN') ?: 'https://unlimited313.site');
define('ARTA_DATA_DIRECTORY', getenv('ARTA_DATA_DIRECTORY') ?: '/home/unsite/arta-studio-data-3b4707a6');
define('ARTA_MAX_UPLOAD_BYTES', 67108864);

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');
header('Referrer-Policy: strict-origin-when-cross-origin');

function arta_now(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

function arta_id(): string
{
    return bin2hex(random_bytes(8));
}

function arta_data_dir(): string
{
    $directory = ARTA_DATA_DIRECTORY;
    if (!is_dir($directory)) {
        @mkdir($directory, 0750, true);
    }
    foreach (['uploads'] as $child) {
        if (!is_dir($directory . '/' . $child)) {
            @mkdir($directory . '/' . $child, 0750, true);
        }
    }
    return $directory;
}

function arta_state_path(): string
{
    return arta_data_dir() . '/state.json';
}

function arta_default_state(): array
{
    return [
        'last_heartbeat' => null,
        'requests' => [],
        'jobs' => [],
        'files' => [],
        'web_nonces' => [],
    ];
}

function arta_normalize_state(array $state): array
{
    foreach (arta_default_state() as $key => $value) {
        if (!array_key_exists($key, $state)) {
            $state[$key] = $value;
        }
    }
    foreach (['requests', 'jobs', 'files', 'web_nonces'] as $key) {
        if (!is_array($state[$key])) {
            $state[$key] = [];
        }
    }
    return $state;
}

function arta_read_state(): array
{
    $handle = @fopen(arta_state_path(), 'c+');
    if (!$handle) {
        return arta_default_state();
    }
    try {
        @flock($handle, LOCK_SH);
        $raw = stream_get_contents($handle);
        $decoded = $raw ? json_decode($raw, true) : [];
        return arta_normalize_state(is_array($decoded) ? $decoded : []);
    } finally {
        @flock($handle, LOCK_UN);
        fclose($handle);
    }
}

function arta_mutate_state(callable $callback)
{
    $handle = @fopen(arta_state_path(), 'c+');
    if (!$handle) {
        throw new RuntimeException('ذخیره‌سازی سیمرغ در دسترس نیست.');
    }
    try {
        if (!@flock($handle, LOCK_EX)) {
            throw new RuntimeException('قفل ذخیره‌سازی سیمرغ در دسترس نیست.');
        }
        $raw = stream_get_contents($handle);
        $decoded = $raw ? json_decode($raw, true) : [];
        $state = arta_normalize_state(is_array($decoded) ? $decoded : []);
        $result = $callback($state);
        $encoded = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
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

function arta_json($payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function arta_error(string $message, int $status = 400): void
{
    arta_json(['detail' => $message], $status);
}

function arta_body(): array
{
    $raw = file_get_contents('php://input');
    $decoded = $raw ? json_decode($raw, true) : [];
    return is_array($decoded) ? $decoded : [];
}

function arta_agent_key(): string
{
    $path = arta_data_dir() . '/agent-key';
    $key = is_file($path) ? trim((string) file_get_contents($path)) : '';
    return $key;
}

function arta_authorized(): bool
{
    $expected = arta_agent_key();
    // Simorgh-native authentication with compatibility for installed Workers.
    $candidate = (string) ($_SERVER['HTTP_X_SIMORGH_AGENT_KEY'] ?? ($_SERVER['HTTP_X_ARTA_AGENT_KEY'] ?? ''));
    return $expected !== '' && $candidate !== '' && hash_equals($expected, $candidate);
}

function arta_require_agent(): void
{
    if (!arta_authorized()) {
        arta_error('کلید Agent معتبر نیست.', 401);
    }
    // A removed or permanently revoked fleet identity must not be able to
    // keep using the shared transport key with its old Agent ID.
    $candidate = (string) ($_SERVER['HTTP_X_SIMORGH_AGENT_ID'] ?? ($_GET['agent_id'] ?? ''));
    $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', $candidate);
    if ($agentId === '' || !function_exists('simorgh_store_read')) {
        return;
    }
    $store = simorgh_store_read('agents');
    if (simorgh_agent_revocation($store, $agentId) !== null) {
        arta_error('دسترسی این ایجنت برای همیشه لغو شده است.', 403);
    }
    if (!empty($store['agents'][$agentId]['removed_at'])) {
        arta_error('این ایجنت حذف شده است.', 403);
    }
}

function arta_bridge_agent_id(array $payload = []): string
{
    $candidate = (string) ($payload['agent_id'] ?? ($_SERVER['HTTP_X_SIMORGH_AGENT_ID'] ?? ($_GET['agent_id'] ?? '')));
    $agentId = preg_replace('/[^a-zA-Z0-9_-]/', '', $candidate);
    return $agentId !== '' ? $agentId : 'simorgh-tool-agent';
}

function arta_bridge_touch_agent(array $payload = []): array
{
    $agentId = arta_bridge_agent_id($payload);
    $store = simorgh_store_read('agents');
    if (simorgh_agent_revocation($store, $agentId) !== null) {
        arta_error('دسترسی این ایجنت برای همیشه لغو شده است.', 403);
    }
    if (!empty($store['agents'][$agentId]['removed_at'])) {
        arta_error('این ایجنت حذف شده است.', 403);
    }
    $body = $payload;
    $body['agent_id'] = $agentId;
    $body['bridge_enabled'] = true;
    if (!isset($body['name']) || trim((string) $body['name']) === '') {
        $body['name'] = $agentId;
    }
    return simorgh_agent_register($body);
}

function arta_online(array $state, int $ttl = 30): bool
{
    $stamp = $state['last_heartbeat'] ?? null;
    if (!$stamp) {
        return false;
    }
    $time = strtotime((string) $stamp);
    return $time !== false && (time() - $time) <= $ttl;
}

function arta_bridge_request_is_assistant(array $request): bool
{
    // Legacy Simorgh bridge requests had no route and always belonged to the
    // connected assistant.  Worker requests are explicitly marked "worker".
    return (string) ($request['route'] ?? 'assistant') === 'assistant';
}

function arta_bridge_assistant_requests(array $requests, string $status = ''): array
{
    return array_values(array_filter($requests, function ($item) use ($status): bool {
        if (!is_array($item) || !arta_bridge_request_is_assistant($item)) {
            return false;
        }
        return $status === '' || (string) ($item['status'] ?? '') === $status;
    }));
}

function arta_bridge_status(array $state): array
{
    $requests = array_values($state['requests']);
    $assistantRequests = arta_bridge_assistant_requests($requests);
    return [
        'online' => arta_online($state),
        'last_heartbeat' => $state['last_heartbeat'] ?? null,
        'pending' => count(array_filter($requests, fn($item) => ($item['status'] ?? '') === 'pending')),
        'claimed' => count(array_filter($requests, fn($item) => ($item['status'] ?? '') === 'claimed')),
        'completed' => count(array_filter($requests, fn($item) => ($item['status'] ?? '') === 'completed')),
        'assistant_pending' => count(array_filter($assistantRequests, fn($item) => ($item['status'] ?? '') === 'pending')),
        'assistant_claimed' => count(array_filter($assistantRequests, fn($item) => ($item['status'] ?? '') === 'claimed')),
        'mode' => 'tool-executing-agent',
    ];
}

function arta_public_job(array $job): array
{
    unset($job['request_id'], $job['payload']);
    if (($job['display_mode'] ?? 'technical') === 'clean' && function_exists('simorgh_clean_job')) {
        $job = simorgh_clean_job($job);
    }
    return $job;
}

function arta_file_public(array $record): array
{
    return [
        'id' => $record['id'],
        'name' => $record['name'],
        'kind' => $record['kind'],
        'source' => $record['source'] ?? 'upload',
        'created_at' => $record['created_at'],
        'size_bytes' => $record['size_bytes'],
        'url' => ARTA_PUBLIC_BASE . '/api/files/' . $record['id'],
        'media' => $record['media'] ?? [],
    ];
}

function arta_file_kind(string $extension): string
{
    if (in_array($extension, ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'], true)) {
        return 'video';
    }
    if (in_array($extension, ['mp3', 'wav', 'm4a', 'aac', 'ogg'], true)) {
        return 'audio';
    }
    if (in_array($extension, ['jpg', 'jpeg', 'png', 'webp'], true)) {
        return 'image';
    }
    if ($extension === 'srt') {
        return 'subtitle';
    }
    return 'other';
}

function arta_content_type(string $path): string
{
    $extension = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    $types = [
        'mp4' => 'video/mp4',
        'mov' => 'video/quicktime',
        'mkv' => 'video/x-matroska',
        'webm' => 'video/webm',
        'avi' => 'video/x-msvideo',
        'm4v' => 'video/x-m4v',
        'mp3' => 'audio/mpeg',
        'wav' => 'audio/wav',
        'm4a' => 'audio/mp4',
        'aac' => 'audio/aac',
        'ogg' => 'audio/ogg',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png' => 'image/png',
        'webp' => 'image/webp',
        'srt' => 'application/x-subrip',
        'apk' => 'application/vnd.android.package-archive',
    ];
    return $types[$extension] ?? 'application/octet-stream';
}

function arta_serve_file(string $path, string $downloadName): void
{
    if (!is_file($path)) {
        arta_error('فایل پیدا نشد.', 404);
    }
    $size = filesize($path);
    $start = 0;
    $end = $size - 1;
    $status = 200;
    $range = (string) ($_SERVER['HTTP_RANGE'] ?? '');
    if (preg_match('/^bytes=(\d*)-(\d*)$/', trim($range), $matches)) {
        if ($matches[1] === '' && $matches[2] !== '') {
            $length = min((int) $matches[2], $size);
            $start = max(0, $size - $length);
        } else {
            $start = (int) $matches[1];
            if ($matches[2] !== '') {
                $end = min((int) $matches[2], $size - 1);
            }
        }
        if ($start >= $size || $end < $start) {
            header('Content-Range: bytes */' . $size);
            http_response_code(416);
            exit;
        }
        $status = 206;
    }
    $length = $end - $start + 1;
    http_response_code($status);
    header('Content-Type: ' . arta_content_type($path));
    header('Content-Length: ' . $length);
    header('Accept-Ranges: bytes');
    header('Cache-Control: private, max-age=3600');
    header('Content-Disposition: inline; filename="' . addslashes($downloadName) . '"');
    header('X-Content-Type-Options: nosniff');
    if ($status === 206) {
        header('Content-Range: bytes ' . $start . '-' . $end . '/' . $size);
    }
    $handle = fopen($path, 'rb');
    if ($handle === false) {
        arta_error('خواندن فایل ممکن نشد.', 500);
    }
    fseek($handle, $start);
    $remaining = $length;
    while ($remaining > 0 && !feof($handle)) {
        $chunk = fread($handle, min(1048576, $remaining));
        if ($chunk === false || $chunk === '') {
            break;
        }
        echo $chunk;
        $remaining -= strlen($chunk);
        flush();
    }
    fclose($handle);
    exit;
}

function arta_base64url_decode(string $value): string
{
    $value = strtr($value, '-_', '+/');
    $padding = strlen($value) % 4;
    if ($padding) {
        $value .= str_repeat('=', 4 - $padding);
    }
    $decoded = base64_decode($value, true);
    return $decoded === false ? '' : $decoded;
}

function arta_web_payload(): array
{
    if (!function_exists('openssl_private_decrypt') || !function_exists('openssl_decrypt')) {
        arta_error('رمزنگاری وب در هاست فعال نیست.', 500);
    }
    $encoded = (string) ($_GET['payload'] ?? '');
    if ($encoded === '' || strlen($encoded) > 30000) {
        arta_error('بستهٔ وب معتبر نیست.', 400);
    }
    $packet = json_decode(arta_base64url_decode($encoded), true);
    if (!is_array($packet)) {
        arta_error('بستهٔ وب قابل خواندن نیست.', 400);
    }
    foreach (['key', 'iv', 'data', 'mac'] as $field) {
        if (!isset($packet[$field]) || !is_string($packet[$field])) {
            arta_error('بستهٔ وب ناقص است.', 400);
        }
    }
    $privatePem = @file_get_contents(arta_data_dir() . '/web-private.pem');
    $privateKey = $privatePem ? openssl_pkey_get_private($privatePem) : false;
    if (!$privateKey) {
        arta_error('کلید وب سرور در دسترس نیست.', 500);
    }
    $encryptedKey = base64_decode($packet['key'], true);
    $iv = base64_decode($packet['iv'], true);
    $ciphertext = base64_decode($packet['data'], true);
    $mac = base64_decode($packet['mac'], true);
    if ($encryptedKey === false || $iv === false || $ciphertext === false || $mac === false) {
        arta_error('بستهٔ وب نامعتبر است.', 400);
    }
    $aesKey = '';
    if (!openssl_private_decrypt($encryptedKey, $aesKey, $privateKey, OPENSSL_PKCS1_OAEP_PADDING)) {
        arta_error('گشودن بستهٔ وب ممکن نشد.', 403);
    }
    $expectedMac = hash_hmac('sha256', $iv . $ciphertext, $aesKey, true);
    if (!hash_equals($expectedMac, $mac)) {
        arta_error('امضای بستهٔ وب معتبر نیست.', 403);
    }
    $plain = openssl_decrypt($ciphertext, 'AES-256-CBC', $aesKey, OPENSSL_RAW_DATA, $iv);
    $payload = $plain === false ? null : json_decode($plain, true);
    if (!is_array($payload)) {
        arta_error('محتوای بستهٔ وب معتبر نیست.', 400);
    }
    $timestamp = (int) ($payload['ts'] ?? 0);
    $nonce = (string) ($payload['nonce'] ?? '');
    if (abs(time() - $timestamp) > 300 || !preg_match('/^[a-f0-9]{16,64}$/', $nonce)) {
        arta_error('بستهٔ وب منقضی شده است.', 403);
    }
    $fresh = arta_mutate_state(function (array &$state) use ($nonce, $timestamp): bool {
        $now = time();
        $nonces = is_array($state['web_nonces'] ?? null) ? $state['web_nonces'] : [];
        foreach ($nonces as $key => $value) {
            if ((int) $value < $now - 600) {
                unset($nonces[$key]);
            }
        }
        if (isset($nonces[$nonce])) {
            $state['web_nonces'] = $nonces;
            return false;
        }
        $nonces[$nonce] = $timestamp;
        $state['web_nonces'] = $nonces;
        return true;
    });
    if (!$fresh) {
        arta_error('بستهٔ وب قبلاً استفاده شده است.', 403);
    }
    return $payload;
}

require_once __DIR__ . '/platform.php';
require_once __DIR__ . '/routes_platform.php';
require_once __DIR__ . '/studio.php';
