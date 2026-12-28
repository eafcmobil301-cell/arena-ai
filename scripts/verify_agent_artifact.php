<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';
if (!hash_equals('%%TOKEN%%', (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
$requestId = '%%REQUEST_ID%%';
$expectedSha = strtolower('%%EXPECTED_SHA%%');
$expectedBytes = (int) '%%EXPECTED_BYTES%%';
$state = arta_read_state();
$request = $state['requests'][$requestId] ?? null;
if (!$request) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'request not found']);
    @unlink(__FILE__);
    exit;
}
$jobId = (string) ($request['job_id'] ?? '');
$job = $state['jobs'][$jobId] ?? [];
$result = is_array($job['result'] ?? null) ? $job['result'] : [];
$artifact = is_array($result['primary'] ?? null) ? $result['primary'] : [];
$fileId = (string) ($artifact['id'] ?? '');
$record = $state['files'][$fileId] ?? null;
if (!$record && $fileId === '') {
    foreach ($state['files'] as $candidate) {
        if (($candidate['request_id'] ?? '') === $requestId) {
            $record = $candidate;
            $fileId = (string) ($candidate['id'] ?? '');
        }
    }
}
if (!$record || !is_file((string) ($record['path'] ?? ''))) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'stored artifact not found', 'request_id' => $requestId, 'job_id' => $jobId]);
    @unlink(__FILE__);
    exit;
}
$path = (string) $record['path'];
$diskBytes = (int) filesize($path);
$diskSha = (string) hash_file('sha256', $path);
$userId = (string) ($record['user_id'] ?? '');
$token = bin2hex(random_bytes(32));
$sessionHash = hash('sha256', $token);
$now = time();
simorgh_store_mutate('identity', function (array &$store) use ($sessionHash, $userId, $now): void {
    $store['sessions'][$sessionHash] = [
        'user_id' => $userId,
        'csrf' => bin2hex(random_bytes(24)),
        'created_at' => $now,
        'expires_at' => $now + 300,
        'last_seen' => $now,
    ];
});
$url = 'https://unlimited313.site' . ARTA_PUBLIC_BASE . '/api/files/' . rawurlencode($fileId);
$http = 0;
$body = '';
$contentType = '';
if (function_exists('curl_init')) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 15,
        CURLOPT_TIMEOUT => 120,
        CURLOPT_COOKIE => SIMORGH_SESSION_COOKIE . '=' . $token,
    ]);
    $body = (string) curl_exec($ch);
    $http = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $contentType = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    curl_close($ch);
}
simorgh_store_mutate('identity', function (array &$store) use ($sessionHash): void {
    unset($store['sessions'][$sessionHash]);
});
$httpBytes = strlen($body);
$httpSha = $httpBytes > 0 ? hash('sha256', $body) : '';
$ok = $http === 200
    && $diskBytes === $expectedBytes
    && $httpBytes === $expectedBytes
    && hash_equals($expectedSha, $diskSha)
    && hash_equals($expectedSha, $httpSha);
$report = [
    'ok' => $ok,
    'request_id' => $requestId,
    'job_id' => $jobId,
    'job_status' => $job['status'] ?? null,
    'file_id' => $fileId,
    'name' => $record['name'] ?? null,
    'stored_bytes' => $diskBytes,
    'stored_sha256' => $diskSha,
    'http_status' => $http,
    'http_bytes' => $httpBytes,
    'http_sha256' => $httpSha,
    'content_type' => $contentType,
    'expected_bytes' => $expectedBytes,
    'expected_sha256' => $expectedSha,
    'secret_exposed' => false,
];
@unlink(__FILE__);
header('Content-Type: application/json; charset=utf-8');
echo json_encode($report, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
