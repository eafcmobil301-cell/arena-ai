<?php
declare(strict_types=1);
// Local integration-test brain only. Not a production model and not a source
// of autonomous knowledge. Reads Connector JSON on stdin and returns a stable
// answer that can be verified in the same conversation.
$raw = stream_get_contents(STDIN);
$payload = json_decode((string) $raw, true);
$last = '';
if (is_array($payload)) {
    foreach (($payload['messages'] ?? []) as $message) {
        if (($message['role'] ?? '') === 'user') {
            $last = (string) ($message['content'] ?? '');
        }
    }
}
echo 'پاسخ آزمایشی Worker برای: ' . $last;
