<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';
if (!hash_equals('%%TOKEN%%', (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
$userId = '%%USER_ID%%';
$agentId = '%%AGENT_ID%%';
$conversationId = '%%CONVERSATION_ID%%';
$message = '%%MESSAGE_B64%%';
$message = base64_decode($message, true);
if (!is_string($message) || trim($message) === '') {
    http_response_code(400);
    exit('invalid message');
}
$identity = simorgh_store_read('identity');
$user = $identity['users'][$userId] ?? null;
if (!$user || !empty($user['blocked_at'])) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'target user unavailable']);
    @unlink(__FILE__);
    exit;
}
if ($conversationId !== '') {
    $conversation = simorgh_conversation_for_user($conversationId, $userId);
    if (!$conversation) {
        http_response_code(404);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['ok' => false, 'error' => 'conversation not found for user']);
        @unlink(__FILE__);
        exit;
    }
    $sent = simorgh_send_user_message($user, $conversationId, trim($message), [], 'assistant', $agentId);
    $result = [
        'ok' => true,
        'user_id' => $userId,
        'agent_id' => $agentId,
        'conversation_id' => $conversationId,
        'request_id' => $sent['request_id'] ?? null,
        'job_id' => ($sent['job']['id'] ?? null),
        'secret_exposed' => false,
    ];
    @unlink(__FILE__);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
$store = simorgh_store_read('agents');
$meetings = array_values(array_filter($store['meetings'] ?? [], function ($meeting) use ($userId, $agentId) {
    return ($meeting['scope'] ?? '') === 'user'
        && ($meeting['user_id'] ?? '') === $userId
        && ($meeting['status'] ?? '') === 'active'
        && ($meeting['meeting_kind'] ?? '') === 'agent'
        && in_array($agentId, $meeting['agent_ids'] ?? [], true);
}));
usort($meetings, fn($a, $b) => strcmp((string) ($b['updated_at'] ?? $b['created_at'] ?? ''), (string) ($a['updated_at'] ?? $a['created_at'] ?? '')));
$meeting = $meetings[0] ?? null;
if (!$meeting) {
    $meeting = simorgh_create_user_meeting($user, 'agent', $agentId);
}
$posted = simorgh_user_meeting_post($user, (string) $meeting['id'], trim($message));
$result = [
    'ok' => true,
    'user_id' => $userId,
    'agent_id' => $agentId,
    'meeting_id' => $meeting['id'],
    'conversation_id' => $meeting['agent_conversation_id'] ?? null,
    'request_id' => $posted['request_id'] ?? null,
    'job_id' => ($posted['job']['id'] ?? null),
    'secret_exposed' => false,
];
@unlink(__FILE__);
header('Content-Type: application/json; charset=utf-8');
echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
