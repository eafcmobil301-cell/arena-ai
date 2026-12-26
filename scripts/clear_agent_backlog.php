<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';
if (!hash_equals('%%TOKEN%%', (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
$targets = json_decode('%%TARGETS_JSON%%', true);
$keep = json_decode('%%KEEP_JSON%%', true);
if (!is_array($targets) || !$targets) {
    $targets = [];
}
if (!is_array($keep)) {
    $keep = [];
}
$result = arta_mutate_state(function (array &$state) use ($targets, $keep): array {
    $failed = [];
    $kept = [];
    $inspected = [];
    foreach ($keep as $inspectId) {
        if (empty($state['requests'][$inspectId])) {
            continue;
        }
        $item = $state['requests'][$inspectId];
        $inspected[] = [
            'request_id' => $inspectId,
            'status' => (string) ($item['status'] ?? ''),
            'assigned_agent_id' => (string) ($item['assigned_agent_id'] ?? ''),
            'pinned_agent_id' => (string) ($item['pinned_agent_id'] ?? ''),
            'route' => (string) ($item['route'] ?? ''),
        ];
    }
    foreach ($state['requests'] as $requestId => $request) {
        $assigned = (string) ($request['assigned_agent_id'] ?? '');
        if (!in_array($assigned, $targets, true) || ($request['route'] ?? '') !== 'assistant') {
            continue;
        }
        $status = (string) ($request['status'] ?? '');
        if (!in_array($status, ['pending', 'claimed'], true)) {
            continue;
        }
        if (in_array($requestId, $keep, true)) {
            $kept[] = ['request_id' => $requestId, 'agent_id' => $assigned, 'status' => $status];
            continue;
        }
        $state['requests'][$requestId]['status'] = 'failed';
        $state['requests'][$requestId]['error'] = 'stale backlog cleared by manager before live test';
        $failed[] = ['request_id' => $requestId, 'agent_id' => $assigned, 'previous_status' => $status];
    }
    $agentStore = simorgh_store_read('agents');
    $agentInfo = [];
    foreach ($targets as $targetId) {
        $agent = $agentStore['agents'][$targetId] ?? [];
        $agentInfo[] = [
            'id' => $targetId,
            'bridge_enabled' => !empty($agent['bridge_enabled']),
            'last_heartbeat' => (string) ($agent['last_heartbeat'] ?? ''),
            'active_jobs' => (int) ($agent['active_jobs'] ?? 0),
            'capacity' => (int) ($agent['capacity'] ?? 0),
        ];
    }
    $failedIds = array_column($failed, 'request_id');
    foreach ($state['jobs'] as $jobId => $job) {
        if (!in_array((string) ($job['request_id'] ?? ''), $failedIds, true)) {
            continue;
        }
        if (in_array((string) ($job['status'] ?? ''), ['completed', 'failed'], true)) {
            continue;
        }
        $state['jobs'][$jobId]['status'] = 'failed';
        $state['jobs'][$jobId]['error'] = 'stale backlog cleared by manager before live test';
    }
    return ['failed_count' => count($failed), 'failed' => $failed, 'kept' => $kept, 'inspected' => $inspected, 'agents' => $agentInfo];
});
@unlink(__FILE__);
header('Content-Type: application/json; charset=utf-8');
echo json_encode(['ok' => true, 'result' => $result, 'secret_exposed' => false], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);