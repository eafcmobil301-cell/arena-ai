<?php
declare(strict_types=1);

// Simorgh thread relay.
//
// A Simorgh conversation (thread) is mapped to one Arena Agent conversation.
// Messages from the same thread run strictly in order, while different
// threads run in parallel (bounded by the caller's `max` on claim).
//
// Endpoints (all require X-Simorgh-Agent-Key):
//   POST /api/relay/jobs                       {thread_id, text}      -> queue a message
//   GET  /api/relay/jobs/{id}                                         -> job status and reply
//   GET  /api/relay/threads/{thread_id}                               -> thread jobs + arena_url
//   GET  /api/relay/claim?worker=ID&max=N                             -> worker takes runnable jobs
//   POST /api/relay/jobs/{id}/result           {worker, status, reply, error, arena_url}

const ARTA_RELAY_STALE_SECONDS = 1500;
const ARTA_RELAY_MAX_ATTEMPTS = 3;
const ARTA_RELAY_MAX_TEXT = 8000;
const ARTA_RELAY_KEEP_JOBS = 500;

function arta_relay_path(): string
{
    $directory = arta_data_dir() . '/relay';
    if (!is_dir($directory)) {
        @mkdir($directory, 0750, true);
    }
    return $directory . '/queue.json';
}

// Runs $callback with the queue locked and persists the modified state.
function arta_relay_mutate(callable $callback)
{
    $handle = @fopen(arta_relay_path(), 'c+');
    if (!$handle) {
        throw new RuntimeException('صف پیام سیمرغ در دسترس نیست.');
    }
    try {
        if (!@flock($handle, LOCK_EX)) {
            throw new RuntimeException('قفل صف پیام سیمرغ در دسترس نیست.');
        }
        $raw = stream_get_contents($handle);
        $decoded = $raw ? json_decode($raw, true) : [];
        $state = is_array($decoded) ? $decoded : [];
        $state['jobs'] = isset($state['jobs']) && is_array($state['jobs']) ? array_values($state['jobs']) : [];
        $state['threads'] = isset($state['threads']) && is_array($state['threads']) ? $state['threads'] : [];
        $result = $callback($state);
        arta_relay_prune($state);
        $encoded = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
        rewind($handle);
        ftruncate($handle, 0);
        fwrite($handle, $encoded === false ? '{}' : $encoded);
        fflush($handle);
        return $result;
    } finally {
        @flock($handle, LOCK_UN);
        fclose($handle);
    }
}

function arta_relay_prune(array &$state): void
{
    $jobs = $state['jobs'];
    if (count($jobs) <= ARTA_RELAY_KEEP_JOBS) {
        return;
    }
    // Drop the oldest finished jobs only; never drop queued or running ones.
    $excess = count($jobs) - ARTA_RELAY_KEEP_JOBS;
    $kept = [];
    foreach ($jobs as $job) {
        $finished = in_array($job['status'] ?? '', ['done', 'error'], true);
        if ($excess > 0 && $finished) {
            $excess--;
            continue;
        }
        $kept[] = $job;
    }
    $state['jobs'] = $kept;
}

// Requeues jobs whose worker went silent, or fails them after too many attempts.
function arta_relay_expire_stale(array &$state): void
{
    $now = time();
    foreach ($state['jobs'] as &$job) {
        if (($job['status'] ?? '') !== 'running') {
            continue;
        }
        $claimed = strtotime((string) ($job['claimed_at'] ?? '')) ?: 0;
        if ($now - $claimed <= ARTA_RELAY_STALE_SECONDS) {
            continue;
        }
        if ((int) ($job['attempts'] ?? 0) >= ARTA_RELAY_MAX_ATTEMPTS) {
            $job['status'] = 'error';
            $job['error'] = 'Worker پاسخ نداد و تلاش‌ها تمام شد.';
        } else {
            $job['status'] = 'queued';
        }
        $job['claimed_by'] = null;
        $job['updated_at'] = arta_now();
    }
    unset($job);
}

function arta_relay_public(array $job): array
{
    return [
        'id' => $job['id'],
        'thread_id' => $job['thread_id'],
        'status' => $job['status'],
        'reply' => $job['reply'] ?? null,
        'error' => $job['error'] ?? null,
        'arena_url' => $job['arena_url'] ?? null,
        'created_at' => $job['created_at'],
        'updated_at' => $job['updated_at'],
    ];
}

function arta_relay_valid_id(string $value): string
{
    return preg_match('/^[a-zA-Z0-9_.:-]{1,80}$/', $value) === 1 ? $value : '';
}

function arta_relay_arena_url(string $value): ?string
{
    if ($value === '') {
        return null;
    }
    return str_starts_with($value, 'https://arena.ai/') && strlen($value) <= 300 ? $value : null;
}

function arta_relay_handle(string $method, string $path): void
{
    if (!arta_authorized()) {
        arta_error('کلید Agent معتبر نیست.', 401);
    }

    if ($method === 'POST' && $path === '/api/relay/jobs') {
        $body = arta_body();
        $threadId = arta_relay_valid_id((string) ($body['thread_id'] ?? ''));
        $text = trim((string) ($body['text'] ?? ''));
        if ($threadId === '') {
            arta_error('شناسهٔ گفتگو معتبر نیست.', 422);
        }
        if ($text === '' || mb_strlen($text) > ARTA_RELAY_MAX_TEXT) {
            arta_error('متن پیام باید بین ۱ تا ۸۰۰۰ کاراکتر باشد.', 422);
        }
        $job = arta_relay_mutate(function (array &$state) use ($threadId, $text): array {
            $now = arta_now();
            $job = [
                'id' => arta_id(),
                'thread_id' => $threadId,
                'text' => $text,
                'status' => 'queued',
                'attempts' => 0,
                'claimed_by' => null,
                'claimed_at' => null,
                'reply' => null,
                'error' => null,
                'arena_url' => $state['threads'][$threadId] ?? null,
                'created_at' => $now,
                'updated_at' => $now,
            ];
            $state['jobs'][] = $job;
            return $job;
        });
        arta_json(['job' => arta_relay_public($job)], 201);
    }

    if ($method === 'GET' && preg_match('#^/api/relay/jobs/([a-f0-9]{8,32})$#', $path, $m)) {
        $job = arta_relay_mutate(function (array &$state) use ($m) {
            arta_relay_expire_stale($state);
            foreach ($state['jobs'] as $item) {
                if (($item['id'] ?? '') === $m[1]) {
                    return $item;
                }
            }
            return null;
        });
        if (!$job) {
            arta_error('کار پیدا نشد.', 404);
        }
        arta_json(['job' => arta_relay_public($job)]);
    }

    if ($method === 'GET' && preg_match('#^/api/relay/threads/([a-zA-Z0-9_-]{1,80})$#', $path, $m)) {
        $result = arta_relay_mutate(function (array &$state) use ($m): array {
            arta_relay_expire_stale($state);
            $jobs = array_values(array_filter($state['jobs'], fn($item) => ($item['thread_id'] ?? '') === $m[1]));
            return [
                'thread_id' => $m[1],
                'arena_url' => $state['threads'][$m[1]] ?? null,
                'jobs' => array_map('arta_relay_public', $jobs),
            ];
        });
        arta_json($result);
    }

    if ($method === 'GET' && $path === '/api/relay/claim') {
        $worker = arta_relay_valid_id((string) ($_GET['worker'] ?? ''));
        $max = max(1, min(5, (int) ($_GET['max'] ?? 1)));
        if ($worker === '') {
            arta_error('شناسهٔ Worker لازم است.', 422);
        }
        $claimed = arta_relay_mutate(function (array &$state) use ($worker, $max): array {
            arta_relay_expire_stale($state);
            $busyThreads = [];
            $runningTotal = 0;
            foreach ($state['jobs'] as $item) {
                if (($item['status'] ?? '') === 'running') {
                    $busyThreads[$item['thread_id']] = true;
                    $runningTotal++;
                }
            }
            $slots = $max - $runningTotal;
            // A worker may already hold jobs; never give it more than `max` total.
            $ownRunning = 0;
            foreach ($state['jobs'] as $item) {
                if (($item['status'] ?? '') === 'running' && ($item['claimed_by'] ?? '') === $worker) {
                    $ownRunning++;
                }
            }
            $slots = min($slots, $max - $ownRunning);
            $out = [];
            $now = arta_now();
            foreach ($state['jobs'] as &$item) {
                if ($slots <= 0) {
                    break;
                }
                if (($item['status'] ?? '') !== 'queued') {
                    continue;
                }
                $thread = $item['thread_id'];
                if (isset($busyThreads[$thread])) {
                    continue; // Strict FIFO inside one thread.
                }
                // Only the oldest queued job of a thread may start.
                $item['status'] = 'running';
                $item['claimed_by'] = $worker;
                $item['claimed_at'] = $now;
                $item['attempts'] = (int) ($item['attempts'] ?? 0) + 1;
                $item['updated_at'] = $now;
                $busyThreads[$thread] = true;
                $slots--;
                $out[] = [
                    'id' => $item['id'],
                    'thread_id' => $thread,
                    'text' => $item['text'],
                    'arena_url' => $state['threads'][$thread] ?? null,
                    'attempt' => $item['attempts'],
                ];
            }
            unset($item);
            return $out;
        });
        arta_json(['jobs' => $claimed]);
    }

    if ($method === 'POST' && preg_match('#^/api/relay/jobs/([a-f0-9]{8,32})/result$#', $path, $m)) {
        $body = arta_body();
        $worker = arta_relay_valid_id((string) ($body['worker'] ?? ''));
        $status = (string) ($body['status'] ?? '');
        if (!in_array($status, ['done', 'error', 'running'], true)) {
            arta_error('وضعیت نامعتبر است.', 422);
        }
        $arenaUrl = arta_relay_arena_url((string) ($body['arena_url'] ?? ''));
        $reply = mb_substr((string) ($body['reply'] ?? ''), 0, 60000);
        $error = mb_substr((string) ($body['error'] ?? ''), 0, 2000);
        $result = arta_relay_mutate(function (array &$state) use ($m, $worker, $status, $arenaUrl, $reply, $error) {
            foreach ($state['jobs'] as &$item) {
                if (($item['id'] ?? '') !== $m[1]) {
                    continue;
                }
                // Only the worker that claimed the job may report on it.
                if (($item['claimed_by'] ?? null) !== $worker || ($item['status'] ?? '') !== 'running') {
                    unset($item);
                    return 'conflict';
                }
                $item['status'] = $status;
                $item['reply'] = $status === 'done' ? $reply : ($item['reply'] ?? null);
                $item['error'] = $status === 'error' ? $error : null;
                $item['updated_at'] = arta_now();
                if ($arenaUrl !== null) {
                    $item['arena_url'] = $arenaUrl;
                    $state['threads'][$item['thread_id']] = $arenaUrl;
                }
                unset($item);
                return 'ok';
            }
            unset($item);
            return 'missing';
        });
        if ($result === 'missing') {
            arta_error('کار پیدا نشد.', 404);
        }
        if ($result === 'conflict') {
            arta_error('این کار توسط Worker دیگری در دست است.', 409);
        }
        arta_json(['ok' => true]);
    }

    arta_error('نشانی پیدا نشد.', 404);
}

// ---- Web chat routes (Simorgh session, no agent key in the browser) --------

function arta_relay_enqueue(string $threadId, string $text, ?string $owner): array
{
    return arta_relay_mutate(function (array &$state) use ($threadId, $text, $owner): array {
        $now = arta_now();
        $job = [
            'id' => arta_id(),
            'thread_id' => $threadId,
            'text' => $text,
            'status' => 'queued',
            'attempts' => 0,
            'claimed_by' => null,
            'claimed_at' => null,
            'reply' => null,
            'error' => null,
            'owner' => $owner,
            'arena_url' => $state['threads'][$threadId] ?? null,
            'created_at' => $now,
            'updated_at' => $now,
        ];
        $state['jobs'][] = $job;
        return $job;
    });
}

// POST /api/conversations/{id}/arena        {content}  -> queue a message for Arena
// GET  /api/conversations/{id}/arena/{job}            -> status and reply
function arta_relay_web_handle(string $method, string $path): void
{
    $user = simorgh_require_user();
    if (!preg_match('#^/api/conversations/([a-f0-9]{8,32})/arena(?:/([a-f0-9]{8,32}))?$#', $path, $m)) {
        arta_error('نشانی پیدا نشد.', 404);
    }
    $conversationId = $m[1];
    $jobId = $m[2] ?? '';
    if (!simorgh_conversation_for_user($conversationId, (string) $user['id'])) {
        arta_error('گفت‌وگو پیدا نشد.', 404);
    }

    if ($method === 'POST' && $jobId === '') {
        simorgh_require_csrf();
        $body = arta_body();
        $text = trim((string) ($body['content'] ?? ''));
        if ($text === '' || mb_strlen($text) > ARTA_RELAY_MAX_TEXT) {
            arta_error('متن پیام باید بین ۱ تا ۸۰۰۰ کاراکتر باشد.', 422);
        }
        $job = arta_relay_enqueue($conversationId, $text, (string) $user['id']);
        arta_json(['job' => arta_relay_public($job)], 201);
    }

    if ($method === 'GET' && $jobId !== '') {
        $job = arta_relay_mutate(function (array &$state) use ($jobId, $conversationId, $user) {
            arta_relay_expire_stale($state);
            foreach ($state['jobs'] as $item) {
                if (($item['id'] ?? '') === $jobId
                    && ($item['thread_id'] ?? '') === $conversationId
                    && ($item['owner'] ?? null) === (string) $user['id']) {
                    return $item;
                }
            }
            return null;
        });
        if (!$job) {
            arta_error('کار پیدا نشد.', 404);
        }
        arta_json(['job' => arta_relay_public($job)]);
    }

    arta_error('نشانی پیدا نشد.', 404);
}
