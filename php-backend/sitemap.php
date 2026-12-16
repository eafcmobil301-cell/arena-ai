<?php
declare(strict_types=1);
require_once __DIR__ . '/includes/bootstrap.php';

$s = abrin_settings();
$domain = rtrim($s['domain'] ?? abrin_origin(), '/');
$today = gmdate('Y-m-d');
$posts = abrin_db()->query('SELECT slug, updated_at FROM blog_posts WHERE is_published = 1 ORDER BY published_at DESC')->fetchAll();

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
foreach ($statics as [$u, $pri, $freq]) {
    echo '  <url><loc>' . htmlspecialchars($domain . $u, ENT_XML1) . "</loc><lastmod>{$today}</lastmod><changefreq>{$freq}</changefreq><priority>{$pri}</priority></url>\n";
}
foreach ($posts as $p) {
    $mod = substr((string)($p['updated_at'] ?: $today), 0, 10);
    echo '  <url><loc>' . htmlspecialchars($domain . '/blog/' . rawurlencode($p['slug']), ENT_XML1) . "</loc><lastmod>{$mod}</lastmod><changefreq>monthly</changefreq><priority>0.75</priority></url>\n";
}
echo "</urlset>\n";
