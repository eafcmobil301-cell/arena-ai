#!/usr/bin/env php
<?php
declare(strict_types=1);

/**
 * Bounded cPanel Cron entry point. Exits quietly until a real brain is
 * configured, so an unconfigured Worker never claims and fails user Jobs.
 */

if (PHP_SAPI !== 'cli') {
    exit(1);
}
$configName = 'worker-01.json';
foreach ($argv as $index => $value) {
    if ($value === '--config' && isset($argv[$index + 1])) {
        $configName = basename((string) $argv[$index + 1]);
    }
}
$configPath = __DIR__ . '/' . $configName;
if (!is_file($configPath)) {
    fwrite(STDERR, "Worker config not found\n");
    exit(1);
}
$config = json_decode((string) file_get_contents($configPath), true);
if (!is_array($config)) {
    fwrite(STDERR, "Worker config is invalid\n");
    exit(1);
}
$dataDir = getenv('SIMORGH_DATA_DIR') ?: '/home/unsite/arta-studio-data-3b4707a6';
$brainConfig = getenv('SIMORGH_WORKER_BRAIN_CONFIG') ?: $dataDir . '/worker-brain.json';
if (($config['brain'] ?? '') === 'command' && str_contains((string) ($config['brain_command'] ?? ''), 'worker-brain.php')) {
    $brain = is_file($brainConfig) ? json_decode((string) file_get_contents($brainConfig), true) : [];
    $hasKey = is_array($brain) && trim((string) ($brain['api_key'] ?? '')) !== '';
    $allowWithoutKey = is_array($brain) && !empty($brain['allow_without_key']);
    if (!$hasKey && !$allowWithoutKey) {
        exit(0);
    }
}
$lockPath = __DIR__ . '/' . preg_replace('/[^a-zA-Z0-9_.-]/', '-', pathinfo($configName, PATHINFO_FILENAME)) . '.lock';
$lock = fopen($lockPath, 'c');
if ($lock === false) {
    fwrite(STDERR, "Worker lock could not be opened\n");
    exit(1);
}
if (!flock($lock, LOCK_EX | LOCK_NB)) {
    exit(0);
}
$argv = ['connector.php', '--config', $configPath];
$_SERVER['argv'] = $argv;
require __DIR__ . '/connector.php';