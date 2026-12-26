<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';
if (!hash_equals('%%TOKEN%%', (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
$requestId = '%%REQUEST_ID%%';
$state = arta_read_state();
$request = $state['requests'][$requestId] ?? null;
if (!$request) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'request not found']);
    @unlink(__FILE__);
    exit;
}
$result = is_array($request['response']['result'] ?? null) ? $request['response']['result'] : [];
$primary = is_array($result['primary'] ?? null) ? $result['primary'] : [];
$fileId = (string) ($primary['id'] ?? '');
$record = $fileId !== '' ? ($state['files'][$fileId] ?? null) : null;
if (!$record) {
    foreach ($state['files'] as $candidate) {
        if (($candidate['request_id'] ?? '') === $requestId && ($candidate['kind'] ?? '') === 'video') {
            $record = $candidate;
            $fileId = (string) ($candidate['id'] ?? '');
            break;
        }
    }
}
if (!$record || !is_file((string) ($record['path'] ?? ''))) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'stored video artifact not found']);
    @unlink(__FILE__);
    exit;
}
$data = file_get_contents((string) $record['path']);
if ($data === false || $data === '') {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'could not read stored artifact']);
    @unlink(__FILE__);
    exit;
}
$report = [
    'ok' => true,
    'request_id' => $requestId,
    'file_id' => $fileId,
    'name' => (string) ($record['name'] ?? 'artifact.mp4'),
    'size_bytes' => strlen($data),
    'sha256' => hash('sha256', $data),
    'content_base64' => base64_encode($data),
    'secret_exposed' => false,
];
@unlink(__FILE__);
header('Content-Type: application/json; charset=utf-8');
echo json_encode($report, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
