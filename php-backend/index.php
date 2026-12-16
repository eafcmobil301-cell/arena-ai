<?php
declare(strict_types=1);

if (!file_exists(__DIR__ . '/config.php')) {
    header('Location: /setup.php');
    exit;
}

require_once __DIR__ . '/includes/bootstrap.php';
require_once __DIR__ . '/includes/seo.php';

$shellPath = __DIR__ . '/index.html';
if (!file_exists($shellPath)) {
    http_response_code(500);
    echo 'Missing index.html build artifact.';
    exit;
}

$pathname = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$seo = abrin_render_seo($pathname);

if (str_contains($seo['robots'], 'noindex')) {
    header('X-Robots-Tag: noindex, nofollow');
}
header('Content-Type: text/html; charset=utf-8');

$html = file_get_contents($shellPath);
$html = str_replace('<!--SSR_HEAD-->', $seo['head'], $html);
$html = str_replace('<!--SSR_BODY-->', $seo['body'], $html);
echo $html;
