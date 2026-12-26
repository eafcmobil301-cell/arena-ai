<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';
if (!hash_equals('%%TOKEN%%', (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
$meetingId = '%%MEETING%%';
$targets = json_decode('%%TARGETS_JSON%%', true);
if (!is_array($targets) || !$targets) {
    $targets = ['arena-github-agent-01', 'arena-github-agent-02'];
}
$agentStore = simorgh_store_read('agents');
$commands = array_values($agentStore['commands'] ?? []);
usort($commands, fn($a, $b) => strcmp((string) ($b['created_at'] ?? ''), (string) ($a['created_at'] ?? '')));
$selected = [];
foreach ($commands as $command) {
    $agentId = (string) ($command['agent_id'] ?? '');
    if (isset($selected[$agentId]) || !in_array($agentId, $targets, true)) {
        continue;
    }
    if (($command['status'] ?? '') !== 'pending' || ($command['payload']['meeting_id'] ?? '') !== $meetingId) {
        continue;
    }
    if (!in_array((string) ($command['type'] ?? ''), ['meeting', 'meeting_message'], true)) {
        continue;
    }
    $selected[$agentId] = $command;
}
$created = [];
arta_mutate_state(function (array &$state) use ($selected, $meetingId, &$created): void {
    foreach ($state['requests'] as $request) {
        if (($request['rescued_command_id'] ?? '') !== '') {
            $created[$request['rescued_command_id']] = $request['id'];
        }
    }
    foreach ($selected as $agentId => $command) {
        $commandId = (string) $command['id'];
        if (isset($created[$commandId])) {
            continue;
        }
        $requestId = arta_id();
        $jobId = arta_id();
        $now = arta_now();
        $state['requests'][$requestId] = [
            'id' => $requestId,
            'message' => (string) ($command['content'] ?? ''),
            'status' => 'pending',
            'created_at' => $now,
            'claimed_at' => null,
            'answered_at' => null,
            'response' => null,
            'route' => 'assistant',
            'assigned_agent_id' => $agentId,
            'pinned_agent_id' => $agentId,
            'user_meeting_id' => $meetingId,
            'rescued_command_id' => $commandId,
            'conversation_id' => '',
            'context' => [],
            'job_id' => $jobId,
            'model' => 'simorgh-1',
        ];
        $state['jobs'][$jobId] = [
            'id' => $jobId,
            'request_id' => $requestId,
            'kind' => 'agent-bridge',
            'title' => 'جلسهٔ زندهٔ سیمرغ',
            'status' => 'running',
            'progress' => 0.08,
            'message' => 'پیام جلسه به ایجنت منتقل شد.',
            'created_at' => $now,
            'updated_at' => $now,
            'logs' => [],
            'result' => null,
            'error' => null,
        ];
        $created[$commandId] = $requestId;
    }
});
if ($selected) {
    simorgh_store_mutate('agents', function (array &$store) use ($selected, $created): void {
        foreach ($selected as $command) {
            $id = (string) $command['id'];
            if (empty($store['commands'][$id])) {
                continue;
            }
            $store['commands'][$id]['status'] = 'completed';
            $store['commands'][$id]['completed_at'] = arta_now();
            $store['commands'][$id]['transport_request_id'] = $created[$id] ?? null;
        }
    });
}
@unlink(__FILE__);
header('Content-Type: application/json; charset=utf-8');
echo json_encode(['meeting_id' => $meetingId, 'request_ids' => $created], JSON_UNESCAPED_UNICODE);
