<?php
declare(strict_types=1);

/**
 * Token-gated, bounded Web entry point for the real cPanel Worker.
 *
 * Shared hosting may throttle Cron, so the app wakes this endpoint over
 * loopback HTTPS after dispatching a Job. The external LLM is still called by
 * the same authenticated connector; this file never fabricates an answer.
 */
ignore_user_abort(true);
set_time_limit(180);

$dataDir = getenv('ARTA_DATA_DIRECTORY') ?: '/home/unsite/arta-studio-data-3b4707a6';
$key = trim((string) @file_get_contents($dataDir . '/agent-key'));
$token = (string) ($_GET['token'] ?? '');
$window = (string) floor(time() / 30);
$previous = (string) (floor(time() / 30) - 1);
$valid = $key !== '' && $token !== '' && (
    hash_equals(hash_hmac('sha256', $window, $key), $token)
    || hash_equals(hash_hmac('sha256', $previous, $key), $token)
);
if (!$valid) {
    http_response_code(403);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"detail":"forbidden"}';
    exit;
}
if (isset($_GET['probe']) && $_GET['probe'] === 'brain') {
    $body = json_encode([
        'model' => 'openai',
        'messages' => [['role' => 'user', 'content' => 'Reply with exactly: OK']],
        'temperature' => 0,
    ], JSON_UNESCAPED_SLASHES);
    $ch = curl_init('https://text.pollinations.ai/openai');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 15,
        CURLOPT_TIMEOUT => 60,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $error = curl_error($ch);
    curl_close($ch);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'http' => $status,
        'curl_error' => $error,
        'body_preview' => substr((string) $raw, 0, 1000),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
$connector = '/home/unsite/arta-worker/connector.php';
$config = '/home/unsite/arta-worker/worker-01.json';
if (!is_file($connector) || !is_file($config)) {
    http_response_code(503);
    exit;
}
$lock = @fopen('/home/unsite/arta-worker/worker-web.lock', 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
    http_response_code(204);
    exit;
}
define('SIMORGH_WORKER_ALLOW_EMBEDDED', true);
$argv = ['connector.php', '--config', $config];
$_SERVER['argv'] = $argv;
require $connector;
