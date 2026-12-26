<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';
if (!hash_equals('%%TOKEN%%', (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
$requestId = '%%REQUEST_ID%%';
$repair = '%%REPAIR%%' === '1';
$state = arta_read_state();
if ($requestId === '__ALL__') {
    $countStale = static function (array $state): int {
        $count = 0;
        foreach ($state['jobs'] as $job) {
            $rid = (string) ($job['request_id'] ?? '');
            if ($rid !== '' && ($state['requests'][$rid]['status'] ?? '') === 'completed' && ($job['status'] ?? '') !== 'completed') {
                $count++;
            }
        }
        return $count;
    };
    $staleBefore = $countStale($state);
    $repaired = 0;
    if ($repair && $staleBefore > 0) {
        arta_mutate_state(function (array &$state) use (&$repaired): void {
            foreach ($state['jobs'] as $jobId => $job) {
                $rid = (string) ($job['request_id'] ?? '');
                if ($rid === '' || ($state['requests'][$rid]['status'] ?? '') !== 'completed' || ($job['status'] ?? '') === 'completed') {
                    continue;
                }
                $response = is_array($state['requests'][$rid]['response'] ?? null) ? $state['requests'][$rid]['response'] : [];
                $job['status'] = 'completed';
                $job['progress'] = 1.0;
                $job['stage'] = 'completed';
                $job['message'] = 'پاسخ و خروجی آماده شد.';
                $job['result'] = is_array($response['result'] ?? null) ? $response['result'] : ($job['result'] ?? null);
                $job['error'] = null;
                $job['updated_at'] = arta_now();
                $state['jobs'][$jobId] = $job;
                $repaired++;
            }
        });
        $state = arta_read_state();
    }
    $report = [
        'ok' => true,
        'mode' => 'all-completed-requests',
        'stale_before' => $staleBefore,
        'repaired' => $repaired,
        'stale_after' => $countStale($state),
        'secret_exposed' => false,
    ];
    @unlink(__FILE__);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($report, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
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
$before = [
    'request_status' => $request['status'] ?? null,
    'job_status' => $job['status'] ?? null,
    'job_progress' => $job['progress'] ?? null,
    'job_stage' => $job['stage'] ?? null,
    'job_has_result' => !empty($job['result']),
];
$changed = false;
if ($repair && ($request['status'] ?? '') === 'completed' && ($job['status'] ?? '') !== 'completed') {
    $response = is_array($request['response'] ?? null) ? $request['response'] : [];
    $result = is_array($response['result'] ?? null) ? $response['result'] : ($job['result'] ?? null);
    arta_mutate_state(function (array &$state) use ($jobId, $requestId, $result, &$changed): void {
        if (empty($state['jobs'][$jobId]) || ($state['requests'][$requestId]['status'] ?? '') !== 'completed') {
            return;
        }
        $job = $state['jobs'][$jobId];
        $job['status'] = 'completed';
        $job['progress'] = 1.0;
        $job['stage'] = 'completed';
        $job['message'] = 'پاسخ و خروجی آماده شد.';
        $job['result'] = $result;
        $job['error'] = null;
        $job['updated_at'] = arta_now();
        $state['jobs'][$jobId] = $job;
        $changed = true;
    });
}
$state = arta_read_state();
$request = $state['requests'][$requestId] ?? $request;
$job = $state['jobs'][$jobId] ?? $job;
$report = [
    'ok' => ($request['status'] ?? '') === 'completed' && ($job['status'] ?? '') === 'completed',
    'request_id' => $requestId,
    'job_id' => $jobId,
    'before' => $before,
    'repaired' => $changed,
    'after' => [
        'request_status' => $request['status'] ?? null,
        'job_status' => $job['status'] ?? null,
        'job_progress' => $job['progress'] ?? null,
        'job_stage' => $job['stage'] ?? null,
        'job_has_result' => !empty($job['result']),
    ],
    'secret_exposed' => false,
];
@unlink(__FILE__);
header('Content-Type: application/json; charset=utf-8');
echo json_encode($report, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
