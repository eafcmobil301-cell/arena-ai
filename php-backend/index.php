<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/bootstrap.php';
require_once __DIR__ . '/includes/seo.php';

$shellPath = __DIR__ . '/index.html';
if (!is_file($shellPath)) {
    http_response_code(500);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Missing index.html build artifact.';
    exit;
}

$pathname = (string)(parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/');
try {
    $seo = abrin_render_seo($pathname);
} catch (Throwable $e) {
    $seo = ['head' => '<title>ابرین (AbrinCloud)</title>', 'body' => '', 'robots' => 'index, follow'];
}

if (str_contains((string)$seo['robots'], 'noindex')) {
    header('X-Robots-Tag: noindex, nofollow');
}
header('Content-Type: text/html; charset=utf-8');

$html = (string)file_get_contents($shellPath);
$html = str_replace('<!--SSR_HEAD-->', (string)$seo['head'], $html);
$html = str_replace('<!--SSR_BODY-->', (string)$seo['body'], $html);
echo $html;
