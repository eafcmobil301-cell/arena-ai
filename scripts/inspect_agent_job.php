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
$assignedAgent = (string) ($request['assigned_agent_id'] ?? '');
$agentStore = simorgh_store_read('agents');
$agentStatus = null;
$relevantAgents = [];
foreach ($agentStore['agents'] as $agentId => $agent) {
    if (!is_array($agent)) {
        continue;
    }
    $heartbeat = (string) ($agent['last_heartbeat'] ?? '');
    $heartbeatTs = strtotime($heartbeat) ?: 0;
    $online = $heartbeatTs > 0 && (time() - $heartbeatTs) <= SIMORGH_AGENT_HEARTBEAT_TTL;
    if ($assignedAgent !== '' && $agentId !== $assignedAgent) {
        continue;
    }
    if ($assignedAgent === '' && !in_array((string) $agentId, ['arena-github-agent-03', 'arena-github-agent-04'], true)) {
        continue;
    }
    $row = [
        'id' => (string) $agentId,
        'online' => $online,
        'bridge_enabled' => !empty($agent['bridge_enabled']),
        'last_heartbeat' => $heartbeat,
        'heartbeat_age_seconds' => $heartbeatTs > 0 ? time() - $heartbeatTs : null,
        'capacity' => $agent['capacity'] ?? null,
        'active_jobs' => $agent['active_jobs'] ?? null,
        'version' => $agent['version'] ?? null,
    ];
    $relevantAgents[] = $row;
    if ((string) $agentId === $assignedAgent) {
        $agentStatus = $row;
    }
}
$result = is_array($job['result'] ?? null) ? $job['result'] : [];
$answer = (string) ($result['answer'] ?? '');
$artifacts = is_array($result['artifacts'] ?? null) ? $result['artifacts'] : [];
$storedResponse = is_array($request['response'] ?? null) ? $request['response'] : [];
$storedAnswer = (string) ($storedResponse['answer'] ?? '');
$storedResult = is_array($storedResponse['result'] ?? null) ? $storedResponse['result'] : [];
$report = [
    'ok' => ($request['status'] ?? '') === 'completed' && ($job['status'] ?? '') === 'completed',
    'request_id' => $requestId,
    'job_id' => $jobId,
    'before' => $before,
    'repaired' => $changed,
    'after' => [
        'request_status' => $request['status'] ?? null,
        'request_assigned_agent_id' => $request['assigned_agent_id'] ?? null,
        'request_pinned_agent_id' => $request['pinned_agent_id'] ?? null,
        'request_conversation_id' => $request['conversation_id'] ?? null,
        'request_user_meeting_id' => $request['user_meeting_id'] ?? null,
        'request_created_at' => $request['created_at'] ?? null,
        'request_updated_at' => $request['updated_at'] ?? null,
        'job_status' => $job['status'] ?? null,
        'job_progress' => $job['progress'] ?? null,
        'job_stage' => $job['stage'] ?? null,
        'job_message' => $job['message'] ?? null,
        'job_error' => $job['error'] ?? null,
        'job_assigned_agent_id' => $job['assigned_agent_id'] ?? null,
        'job_updated_at' => $job['updated_at'] ?? null,
        'job_has_result' => !empty($job['result']),
        'job_answer_excerpt' => substr($answer, 0, 12000),
        'request_message_excerpt' => substr((string) ($request['message'] ?? ''), 0, 12000),
        'request_response_answer_excerpt' => substr($storedAnswer, 0, 20000),
        'request_response_result_json_excerpt' => substr(json_encode($storedResult, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 0, 16000),
        'job_result_keys' => array_keys($result),
        'job_result_json_excerpt' => substr(json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 0, 16000),
        'job_artifact_count' => count($artifacts),
        'job_artifact_names' => array_values(array_map(static fn($item) => is_array($item) ? (string) ($item['name'] ?? '') : '', $artifacts)),
    ],
    'assigned_agent' => $agentStatus,
    'relevant_agents' => $relevantAgents,
    'secret_exposed' => false,
];
@unlink(__FILE__);
header('Content-Type: application/json; charset=utf-8');
echo json_encode($report, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
