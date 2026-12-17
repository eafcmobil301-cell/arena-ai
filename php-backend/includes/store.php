<?php
declare(strict_types=1);

class AbrinHttpError extends RuntimeException {
    public array $payload;
    public int $statusCode;

    public function __construct(array $payload, int $statusCode = 400) {
        parent::__construct((string)($payload['message'] ?? $payload['error'] ?? 'Error'), $statusCode);
        $this->payload = $payload;
        $this->statusCode = $statusCode;
    }
}

function abrin_init_storage(): void {
    static $ready = false;
    if ($ready) {
        return;
    }
    if (!is_dir(ABRIN_UPLOADS)) {
        @mkdir(ABRIN_UPLOADS, 0750, true);
    }
    $ht = ABRIN_STORAGE . '/.htaccess';
    if (!is_file($ht)) {
        $deny = "Options -Indexes\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n<IfModule mod_php.c>\n  php_flag engine off\n</IfModule>\n";
        @file_put_contents($ht, $deny);
    }
    if (!is_file(ABRIN_STORAGE . '/index.html')) {
        @file_put_contents(ABRIN_STORAGE . '/index.html', '');
    }
    if (!is_file(ABRIN_UPLOADS . '/index.html')) {
        @file_put_contents(ABRIN_UPLOADS . '/index.html', '');
    }
    $ready = true;
}

function abrin_default_data(): array {
    $seedFile = ABRIN_ROOT . '/includes/seed-data.json';
    if (!is_file($seedFile)) {
        throw new RuntimeException('Missing includes/seed-data.json');
    }
    $raw = file_get_contents($seedFile);
    if ($raw === false) {
        throw new RuntimeException('Unable to read includes/seed-data.json');
    }
    $decoded = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($decoded)) {
        throw new RuntimeException('Invalid seed-data.json');
    }
    return $decoded;
}

function abrin_ensure_tables(array $data): array {
    $lists = [
        'users', 'user_sessions', 'admin_users', 'admin_sessions',
        'stored_files', 'kyc_submissions', 'vps_plans', 'os_images',
        'wallet_deposits', 'wallet_transactions', 'vps_orders',
        'tickets', 'ticket_messages', 'faqs', 'blog_posts', 'audit_logs',
        'coupons', 'notifications',
    ];
    foreach ($lists as $t) {
        if (!isset($data[$t]) || !is_array($data[$t])) {
            $data[$t] = [];
        }
    }
    if (!isset($data['settings']) || !is_array($data['settings'])) {
        $data['settings'] = [];
    }
    if (!isset($data['_seq']) || !is_array($data['_seq'])) {
        $data['_seq'] = [];
    }
    return $data;
}

function abrin_decode_data_file(): array {
    $path = ABRIN_DATA_FILE;
    if (!is_file($path)) {
        return abrin_ensure_tables(abrin_default_data());
    }
    $raw = file_get_contents($path);
    if ($raw !== false && $raw !== '') {
        try {
            $decoded = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
            if (is_array($decoded)) {
                return abrin_ensure_tables($decoded);
            }
        } catch (Throwable $e) {
            // Fall through to backup recovery
        }
    }
    if (is_file(ABRIN_DATA_BAK)) {
        $bak = file_get_contents(ABRIN_DATA_BAK);
        if ($bak !== false && $bak !== '') {
            $decoded = json_decode($bak, true, 512, JSON_THROW_ON_ERROR);
            if (is_array($decoded)) {
                return abrin_ensure_tables($decoded);
            }
        }
    }
    return abrin_ensure_tables(abrin_default_data());
}

function abrin_write_data_file(array $data): void {
    $encoded = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    $pid = function_exists('getmypid') ? (int)getmypid() : 0;
    $tmp = ABRIN_DATA_FILE . '.tmp.' . $pid . '.' . bin2hex(random_bytes(4));
    $written = file_put_contents($tmp, $encoded, LOCK_EX);
    if ($written === false) {
        @unlink($tmp);
        throw new RuntimeException('Unable to write data file to _storage/. Check folder permissions.');
    }
    if (is_file(ABRIN_DATA_FILE)) {
        @copy(ABRIN_DATA_FILE, ABRIN_DATA_BAK);
    }
    if (!@rename($tmp, ABRIN_DATA_FILE)) {
        $fallback = file_put_contents(ABRIN_DATA_FILE, $encoded, LOCK_EX);
        @unlink($tmp);
        if ($fallback === false) {
            throw new RuntimeException('Unable to save data file in _storage/.');
        }
    }
    @chmod(ABRIN_DATA_FILE, 0640);
}

function abrin_read(): array {
    abrin_init_storage();
    if (!is_file(ABRIN_DATA_FILE)) {
        abrin_tx(static function (array &$db): void {
            // Auto-creates _storage/abrin-data.json on first request
        });
    }
    $fp = fopen(ABRIN_LOCK_FILE, 'c+');
    if ($fp === false) {
        return abrin_decode_data_file();
    }
    try {
        flock($fp, LOCK_SH);
        return abrin_decode_data_file();
    } finally {
        flock($fp, LOCK_UN);
        fclose($fp);
    }
}

function abrin_tx(callable $fn): mixed {
    abrin_init_storage();
    $fp = fopen(ABRIN_LOCK_FILE, 'c+');
    if ($fp === false) {
        throw new RuntimeException('Unable to open lock file in _storage/. Check folder permissions.');
    }
    try {
        if (!flock($fp, LOCK_EX)) {
            throw new RuntimeException('Unable to acquire storage lock.');
        }
        $data = abrin_decode_data_file();
        $result = $fn($data);
        abrin_write_data_file($data);
        return $result;
    } finally {
        flock($fp, LOCK_UN);
        fclose($fp);
    }
}

function abrin_next_id(array &$db, string $table): int {
    $cur = (int)($db['_seq'][$table] ?? 0);
    if (isset($db[$table]) && is_array($db[$table])) {
        foreach ($db[$table] as $row) {
            $rid = (int)($row['id'] ?? 0);
            if ($rid > $cur) {
                $cur = $rid;
            }
        }
    }
    $next = $cur + 1;
    $db['_seq'][$table] = $next;
    return $next;
}

function abrin_index_by_id(array $rows, int|string $id): int {
    foreach ($rows as $i => $row) {
        if (isset($row['id']) && (string)$row['id'] === (string)$id) {
            return (int)$i;
        }
    }
    return -1;
}

function abrin_map_by_id(array $rows): array {
    $map = [];
    foreach ($rows as $row) {
        if (isset($row['id'])) {
            $map[(string)$row['id']] = $row;
        }
    }
    return $map;
}
