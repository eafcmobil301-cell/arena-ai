<?php
declare(strict_types=1);

// No database setup is required anymore! Redirect cleanly.
require_once __DIR__ . '/includes/bootstrap.php';

$db = abrin_read();
$target = count($db['admin_users']) === 0 ? '/admin/' : '/';
header('X-Robots-Tag: noindex, nofollow');
header('Location: ' . $target, true, 302);
exit;
