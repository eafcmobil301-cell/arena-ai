#!/usr/bin/env php
<?php
declare(strict_types=1);

/**
 * Simorgh Worker brain adapter for OpenAI-compatible providers.
 *
 * Reads provider credentials from a protected JSON file outside public_html.
 * The Connector sends {messages, request, agent} on stdin; this process prints
 * only the real model answer on stdout. It never fabricates an answer.
 */

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "CLI only\n");
    exit(1);
}

function brain_fail(string $message, int $code = 1): void
{
    fwrite(STDERR, $message . "\n");
    exit($code);
}

function brain_setting(array $config, string $key, string $default = ''): string
{
    $value = $config[$key] ?? $default;
    return is_string($value) ? trim($value) : $default;
}

$dataDir = getenv('SIMORGH_DATA_DIR') ?: '/home/unsite/arta-studio-data-3b4707a6';
$path = getenv('SIMORGH_WORKER_BRAIN_CONFIG') ?: $dataDir . '/worker-brain.json';
if (!is_file($path) || !is_readable($path)) {
    brain_fail('worker-brain.json is not configured');
}
$config = json_decode((string) file_get_contents($path), true);
if (!is_array($config)) {
    brain_fail('worker-brain.json is invalid');
}
$apiKey = brain_setting($config, 'api_key');
$allowWithoutKey = !empty($config['allow_without_key']);
if ($apiKey === '' && !$allowWithoutKey) {
    brain_fail('Worker brain API key is not configured');
}
$input = json_decode((string) stream_get_contents(STDIN), true);
if (!is_array($input)) {
    brain_fail('Worker brain input is invalid');
}
$messages = $input['messages'] ?? [];
if (!is_array($messages) || !$messages) {
    brain_fail('Worker brain received no messages');
}
$requestModel = (string) (($input['request']['model'] ?? '') ?: 'simorgh-1');
$modelKey = $requestModel === 'simorgh-1-pro-max' ? 'model_pro_max'
    : ($requestModel === 'simorgh-1-pro' ? 'model_pro' : 'model');
$model = brain_setting($config, $modelKey);
if ($model === '') {
    $model = brain_setting($config, 'model', 'openai/gpt-4o-mini');
}
$url = brain_setting($config, 'base_url', 'https://openrouter.ai/api/v1/chat/completions');
if ($url === '' || !preg_match('#^https://#i', $url)) {
    brain_fail('Worker brain base_url must be HTTPS');
}
$body = [
    'model' => $model,
    'messages' => array_values($messages),
    'temperature' => 0.4,
];
$headers = ['Accept: application/json', 'Content-Type: application/json'];
if ($apiKey !== '') {
    $headers[] = 'Authorization: Bearer ' . $apiKey;
}
if (str_contains($url, 'openrouter.ai')) {
    $headers[] = 'HTTP-Referer: https://unlimited313.site/arta-studio';
    $headers[] = 'X-Title: Simorgh';
}
$payload = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if ($payload === false) {
    brain_fail('Could not encode brain request');
}
$handle = curl_init($url);
if ($handle === false) {
    brain_fail('Could not initialize cURL');
}
curl_setopt_array($handle, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_HTTPHEADER => $headers,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 15,
    CURLOPT_TIMEOUT => 240,
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_SSL_VERIFYHOST => 2,
    CURLOPT_USERAGENT => 'Simorgh-Worker-Brain/1.0',
]);
$raw = curl_exec($handle);
$status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
$error = curl_error($handle);
curl_close($handle);
if ($raw === false) {
    brain_fail('Brain connection failed: ' . $error);
}
$response = json_decode((string) $raw, true);
if (!is_array($response)) {
    brain_fail('Brain returned invalid JSON (HTTP ' . $status . ')');
}
if ($status < 200 || $status >= 300) {
    $message = (string) ($response['error']['message'] ?? $response['detail'] ?? $response['message'] ?? 'Brain HTTP ' . $status);
    brain_fail($message, 2);
}
$answer = '';
$content = $response['choices'][0]['message']['content'] ?? null;
if (is_string($content)) {
    $answer = trim($content);
} elseif (is_array($content)) {
    $parts = [];
    foreach ($content as $part) {
        if (is_string($part)) {
            $parts[] = $part;
        } elseif (is_array($part) && isset($part['text']) && is_string($part['text'])) {
            $parts[] = $part['text'];
        }
    }
    $answer = trim(implode("\n", $parts));
}
if ($answer === '') {
    foreach (['answer', 'response', 'text', 'content'] as $key) {
        if (isset($response[$key]) && is_string($response[$key]) && trim($response[$key]) !== '') {
            $answer = trim($response[$key]);
            break;
        }
    }
}
if ($answer === '') {
    brain_fail('Brain returned no text answer');
}
fwrite(STDOUT, $answer);
exit(0);