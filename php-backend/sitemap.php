<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/bootstrap.php';

$db = abrin_read();
$s = $db['settings'];
$domain = rtrim((string)($s['domain'] ?? abrin_origin()), '/');
$today = gmdate('Y-m-d');
$posts = array_values(array_filter($db['blog_posts'], static fn(array $b): bool => !empty($b['is_published'])));
usort($posts, static fn(array $a, array $b): int => strcmp((string)($b['published_at'] ?? ''), (string)($a['published_at'] ?? '')));

header('Content-Type: application/xml; charset=utf-8');
echo "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
echo "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
$statics = [
    ['/', '1.0', 'daily'],
    ['/pricing', '0.95', 'daily'],
    ['/vps-usa', '0.95', 'weekly'],
    ['/vps-windows', '0.9', 'weekly'],
    ['/vps-linux', '0.9', 'weekly'],
    ['/faq', '0.8', 'weekly'],
    ['/blog', '0.8', 'weekly'],
];
foreach ($statics as $item) {
    echo '  <url><loc>' . htmlspecialchars($domain . $item[0], ENT_XML1) . "</loc><lastmod>{$today}</lastmod><changefreq>{$item[2]}</changefreq><priority>{$item[1]}</priority></url>\n";
}
foreach ($posts as $p) {
    $mod = substr((string)($p['updated_at'] ?: $today), 0, 10);
    echo '  <url><loc>' . htmlspecialchars($domain . '/blog/' . rawurlencode((string)$p['slug']), ENT_XML1) . "</loc><lastmod>{$mod}</lastmod><changefreq>monthly</changefreq><priority>0.75</priority></url>\n";
}
echo "</urlset>\n";
