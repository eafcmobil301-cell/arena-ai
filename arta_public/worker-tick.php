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
if (isset($_GET['probe']) && in_array($_GET['probe'], ['brain', 'candidates'], true)) {
    $candidates = [
        'pollinations_cached' => [
            'url' => 'https://text.pollinations.ai/openai',
            'body' => ['model' => 'openai', 'messages' => [['role' => 'user', 'content' => 'Reply with exactly: OK']], 'temperature' => 0],
            'headers' => ['Content-Type: application/json'],
        ],
        'pollinations_fresh' => [
            'url' => 'https://text.pollinations.ai/openai',
            'body' => ['model' => 'openai', 'messages' => [['role' => 'user', 'content' => 'Give one short tip for saving electricity at home.']], 'temperature' => 0.4],
            'headers' => ['Content-Type: application/json'],
        ],
        'llm7_fast' => [
            'url' => 'https://api.llm7.io/v1/chat/completions',
            'body' => ['model' => 'fast', 'messages' => [['role' => 'user', 'content' => 'Give one short tip for saving electricity at home.']], 'temperature' => 0.4],
            'headers' => ['Content-Type: application/json', 'Authorization: Bearer unused'],
        ],
        'llm7_codestral' => [
            'url' => 'https://api.llm7.io/v1/chat/completions',
            'body' => ['model' => 'codestral-latest', 'messages' => [['role' => 'user', 'content' => 'Give one short tip for saving electricity at home.']], 'temperature' => 0.4],
            'headers' => ['Content-Type: application/json', 'Authorization: Bearer unused'],
        ],
        'llm7_mistral' => [
            'url' => 'https://api.llm7.io/v1/chat/completions',
            'body' => ['model' => 'mistral-Nemo-Instruct-2407', 'messages' => [['role' => 'user', 'content' => 'Give one short tip for saving electricity at home.']], 'temperature' => 0.4],
            'headers' => ['Content-Type: application/json', 'Authorization: Bearer unused'],
        ],
        'huggingface' => [
            'url' => 'https://api-inference.huggingface.co/models/HuggingFaceH4/zephyr-7b-beta',
            'body' => ['inputs' => 'Give one short tip for saving electricity at home.'],
            'headers' => ['Content-Type: application/json'],
        ],
    ];
    $multi = curl_multi_init();
    $handles = [];
    foreach ($candidates as $name => $candidate) {
        $handle = curl_init($candidate['url']);
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($candidate['body'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            CURLOPT_HTTPHEADER => $candidate['headers'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => 24,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);
        curl_multi_add_handle($multi, $handle);
        $handles[$name] = $handle;
    }
    do {
        $status = curl_multi_exec($multi, $running);
        if ($running) {
            curl_multi_select($multi, 1.0);
        }
    } while ($running && $status === CURLM_OK);
    $result = [];
    foreach ($handles as $name => $handle) {
        $raw = curl_multi_getcontent($handle);
        $result[$name] = [
            'http' => (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE),
            'curl_error' => curl_error($handle),
            'body_preview' => substr(trim((string) preg_replace('/\s+/', ' ', (string) $raw)), 0, 700),
        ];
        curl_multi_remove_handle($multi, $handle);
        curl_close($handle);
    }
    curl_multi_close($multi);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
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
