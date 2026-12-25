<?php
declare(strict_types=1);

function abrin_esc(string $s): string {
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function abrin_fmt_ram(int $mb): string {
    return $mb >= 1024 ? ((int)($mb / 1024) . ' گیگابایت') : ($mb . ' مگابایت');
}

function abrin_fmt_toman(int $n): string {
    return number_format($n);
}

function abrin_render_seo(string $pathname): array {
    $db = abrin_read();
    $s = $db['settings'];
    $brand = (string)($s['brand_name'] ?? 'ابرین');
    $brandEn = (string)($s['brand_name_en'] ?? 'AbrinCloud');
    $domain = rtrim((string)($s['domain'] ?? abrin_origin()), '/');
    $clean = $pathname === '/' ? '/' : rtrim($pathname, '/');
    if ($clean === '') {
        $clean = '/';
    }
    $canonical = $domain . $clean;
    $ogImage = $domain . '/hero-datacenter.png';
    $logoUrl = $domain . '/logo-abrin.svg';

    $plans = array_values(array_filter($db['vps_plans'], static fn(array $p): bool => !empty($p['is_active'])));
    usort($plans, static fn(array $a, array $b): int => ((int)($a['sort_order'] ?? 0)) <=> ((int)($b['sort_order'] ?? 0)));

    $faqs = array_values(array_filter($db['faqs'], static fn(array $f): bool => !empty($f['is_active'])));
    usort($faqs, static fn(array $a, array $b): int => ((int)($a['sort_order'] ?? 0)) <=> ((int)($b['sort_order'] ?? 0)));

    $posts = array_values(array_filter($db['blog_posts'], static fn(array $b): bool => !empty($b['is_published'])));
    usort($posts, static fn(array $a, array $b): int => strcmp((string)($b['published_at'] ?? ''), (string)($a['published_at'] ?? '')));

    $title = (string)($s['seo_title'] ?? "خرید VPS | سرور مجازی آمریکا — {$brand}");
    $description = (string)($s['seo_description'] ?? '');
    $keywords = (string)($s['seo_keywords'] ?? 'خرید vps, خرید سرور مجازی آمریکا');
    $robots = 'index, follow, max-image-preview:large, max-snippet:-1';
    $ogType = 'website';
    $h1 = 'خرید VPS آمریکا با ۵۰٪ تخفیف در تعرفه‌های جدید';
    $intro = $description;
    $postHtml = '';
    $extraSchemas = [];

    $noindex = ['/dashboard', '/login', '/register', '/admin', '/onboarding'];
    $isNoindex = false;
    foreach ($noindex as $p) {
        if ($clean === $p || str_starts_with($clean, $p . '/')) {
            $isNoindex = true;
            break;
        }
    }

    if ($isNoindex) {
        $robots = 'noindex, nofollow';
        $title = "ناحیه کاربری | {$brand}";
    } elseif ($clean === '/vps-usa') {
        $title = "خرید VPS آمریکا (سرور مجازی US-East) ارزان و پرسرعت | {$brand}";
        $description = 'خرید VPS آمریکا با زیرساخت ابری اوهایو، آی‌پی اختصاصی ثابت IPv4 و IPv6، هارد SSD و ترافیک تا ۶ ترابایت؛ سیستم‌عامل لینوکس و ویندوز با ۵۰٪ تخفیف در ' . $brand . '.';
        $h1 = 'خرید VPS آمریکا با آی‌پی اختصاصی ثابت و ترافیک تا ۶ ترابایت';
    } elseif ($clean === '/vps-windows') {
        $title = "خرید VPS ویندوز آمریکا (Windows Server 2022/2019/2025) | {$brand}";
        $description = 'خرید سرور مجازی ویندوز آمریکا با ریموت دسکتاپ RDP پرسرعت، دسترسی کامل Administrator، مناسب ترید و متاتریدر؛ پرداخت ریالی و ۵۰٪ تخفیف تعرفه‌ها.';
        $h1 = 'خرید VPS ویندوز آمریکا با ریموت دسکتاپ پرسرعت (RDP)';
    } elseif ($clean === '/vps-linux') {
        $title = "خرید VPS لینوکس آمریکا (Ubuntu, Debian, AlmaLinux) | {$brand}";
        $description = 'خرید VPS لینوکس آمریکا با دسترسی Root کامل؛ نصب Ubuntu 24.04، Debian 12، AlmaLinux 9 و Rocky Linux 9 روی هارد SSD برای میزبانی سایت، داکر و ربات.';
        $h1 = 'خرید VPS لینوکس آمریکا برای توسعه‌دهندگان، سایت و داکر';
    } elseif ($clean === '/pricing') {
        $title = "تعرفه و قیمت خرید VPS آمریکا | {$brand}";
        $description = 'لیست قیمت خرید VPS آمریکا از ۵۱۲ مگابایت تا ۱۶ گیگابایت رم با هارد SSD، ترافیک تا ۶ ترابایت و ۵۰٪ کاهش تعرفه؛ پرداخت ریالی بدون هزینه پنهان.';
        $h1 = 'تعرفه‌ها و لیست قیمت خرید VPS آمریکا';
    } elseif ($clean === '/faq') {
        $title = "سوالات متداول خرید VPS و احراز هویت | {$brand}";
        $description = 'پاسخ کامل به سوالات رایج درباره خرید VPS، روش شارژ ریالی کیف پول، احراز هویت، انتخاب پلن و سیستم‌عامل سرور مجازی آمریکا.';
        $h1 = 'سوالات متداول خرید VPS در ابرین';
    } elseif ($clean === '/blog') {
        $title = "مجله و راهنمای خرید VPS و سرور مجازی | {$brand}";
        $description = 'مقالات آموزشی خرید VPS ارزان و حرفه‌ای؛ مقایسه لینوکس و ویندوز، انتخاب پلن مناسب و نکات اقتصادی خرید سرور مجازی آمریکا.';
        $h1 = 'مجله آموزشی و راهنمای خرید VPS';
    } elseif (str_starts_with($clean, '/blog/')) {
        $slug = urldecode(substr($clean, 6));
        $post = null;
        foreach ($posts as $cand) {
            if ((string)($cand['slug'] ?? '') === $slug) {
                $post = $cand;
                break;
            }
        }
        if ($post !== null) {
            $title = !empty($post['meta_title']) ? (string)$post['meta_title'] : ((string)$post['title'] . " | {$brand}");
            $description = !empty($post['meta_description']) ? (string)$post['meta_description'] : (string)($post['excerpt'] ?? '');
            $keywords = !empty($post['keywords']) ? (string)$post['keywords'] : $keywords;
            $ogType = 'article';
            $h1 = (string)$post['title'];
            $intro = (string)($post['excerpt'] ?? '');
            $postHtml = (string)($post['content_html'] ?? '');
            $extraSchemas[] = [
                '@context' => 'https://schema.org',
                '@type' => 'Article',
                'headline' => (string)$post['title'],
                'description' => (string)($post['excerpt'] ?? ''),
                'inLanguage' => 'fa-IR',
                'datePublished' => (string)($post['published_at'] ?? ''),
                'dateModified' => (string)($post['updated_at'] ?? ''),
                'author' => ['@type' => 'Organization', 'name' => $brand],
                'publisher' => ['@type' => 'Organization', 'name' => $brand, 'logo' => ['@type' => 'ImageObject', 'url' => $logoUrl]],
                'mainEntityOfPage' => $canonical,
            ];
        } else {
            $robots = 'noindex, follow';
            $title = "صفحه یافت نشد | {$brand}";
        }
    }

    $prices = array_map(static fn(array $p): int => (int)($p['price_toman'] ?? 0), $plans);
    $minPrice = $prices !== [] ? min($prices) : 775000;
    $maxPrice = $prices !== [] ? max($prices) : 11225000;

    $offers = [];
    foreach ($plans as $p) {
        $offers[] = [
            '@type' => 'Offer',
            'name' => (string)$p['name'] . ' — ' . abrin_fmt_ram((int)$p['ram_mb']) . ' رم',
            'description' => (int)$p['vcpu'] . ' vCPU, ' . (int)$p['ssd_gb'] . ' GB SSD, ' . (int)$p['transfer_tb'] . ' TB Transfer',
            'price' => ((int)$p['price_toman']) * 10,
            'priceCurrency' => 'IRR',
            'availability' => 'https://schema.org/InStock',
            'url' => $domain . '/pricing',
        ];
    }

    $breadcrumbs = [['@type' => 'ListItem', 'position' => 1, 'name' => "خانه — {$brand}", 'item' => $domain . '/']];
    if ($clean !== '/') {
        $breadcrumbs[] = ['@type' => 'ListItem', 'position' => 2, 'name' => $h1, 'item' => $canonical];
    }

    $schemas = [
        [
            '@context' => 'https://schema.org',
            '@type' => 'Organization',
            'name' => "{$brand} ({$brandEn})",
            'alternateName' => [$brandEn, 'Abrin Cloud', 'unlimited313'],
            'url' => $domain,
            'logo' => $logoUrl,
            'email' => (string)($s['support_email'] ?? 'support@unlimited313.site'),
            'sameAs' => array_values(array_filter([
                (string)($s['support_telegram'] ?? ''),
                (string)($s['support_instagram'] ?? ''),
            ], static fn(string $u): bool => $u !== '')),
        ],
        [
            '@context' => 'https://schema.org',
            '@type' => 'WebSite',
            'name' => $brand,
            'url' => $domain,
            'inLanguage' => 'fa-IR',
        ],
        [
            '@context' => 'https://schema.org',
            '@type' => 'Product',
            'name' => "خرید VPS آمریکا — {$brand}",
            'description' => (string)($s['seo_description'] ?? ''),
            'brand' => ['@type' => 'Brand', 'name' => $brand],
            'offers' => [
                '@type' => 'AggregateOffer',
                'priceCurrency' => 'IRR',
                'lowPrice' => $minPrice * 10,
                'highPrice' => $maxPrice * 10,
                'offerCount' => count($plans),
                'availability' => 'https://schema.org/InStock',
                'offers' => $offers,
            ],
        ],
        ['@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => $breadcrumbs],
    ];
    foreach ($extraSchemas as $es) {
        $schemas[] = $es;
    }

    if ($faqs !== [] && ($clean === '/' || $clean === '/faq' || str_starts_with($clean, '/vps-'))) {
        $faqEntities = [];
        foreach ($faqs as $f) {
            $faqEntities[] = [
                '@type' => 'Question',
                'name' => (string)$f['question'],
                'acceptedAnswer' => ['@type' => 'Answer', 'text' => (string)$f['answer']],
            ];
        }
        $schemas[] = ['@context' => 'https://schema.org', '@type' => 'FAQPage', 'mainEntity' => $faqEntities];
    }

    $encodedSchemas = json_encode($schemas, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $jsonLd = str_replace('<', '\\u003c', is_string($encodedSchemas) ? $encodedSchemas : '[]');

    $headParts = [
        '<title>' . abrin_esc($title) . '</title>',
        '<meta name="description" content="' . abrin_esc($description) . '" />',
        '<meta name="keywords" content="' . abrin_esc($keywords) . '" />',
        '<meta name="robots" content="' . abrin_esc($robots) . '" />',
        '<link rel="canonical" href="' . abrin_esc($canonical) . '" />',
        '<meta property="og:locale" content="fa_IR" />',
        '<meta property="og:type" content="' . abrin_esc($ogType) . '" />',
        '<meta property="og:site_name" content="' . abrin_esc($brand) . '" />',
        '<meta property="og:title" content="' . abrin_esc($title) . '" />',
        '<meta property="og:description" content="' . abrin_esc($description) . '" />',
        '<meta property="og:url" content="' . abrin_esc($canonical) . '" />',
        '<meta property="og:image" content="' . abrin_esc($ogImage) . '" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        '<meta name="twitter:title" content="' . abrin_esc($title) . '" />',
        '<meta name="twitter:description" content="' . abrin_esc($description) . '" />',
        '<meta name="twitter:image" content="' . abrin_esc($ogImage) . '" />',
    ];
    if (!empty($s['seo_gsc_verification'])) {
        $headParts[] = '<meta name="google-site-verification" content="' . abrin_esc((string)$s['seo_gsc_verification']) . '" />';
    }
    if (!empty($s['seo_ga_id']) && preg_match('/^[A-Za-z0-9\-]{4,30}$/', (string)$s['seo_ga_id'])) {
        $ga = abrin_esc((string)$s['seo_ga_id']);
        $headParts[] = '<script async src="https://www.googletagmanager.com/gtag/js?id=' . $ga . '"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag("js",new Date());gtag("config","' . $ga . '");</script>';
    }
    $headParts[] = '<script type="application/ld+json">' . $jsonLd . '</script>';
    if (!empty($s['custom_head_html']) && !$isNoindex) {
        $headParts[] = (string)$s['custom_head_html'];
    }

    $rowsHtml = '';
    foreach ($plans as $p) {
        $rowsHtml .= '<tr><td>' . abrin_esc((string)$p['name']) . '</td><td>' . abrin_esc(abrin_fmt_ram((int)$p['ram_mb'])) . '</td><td>' . (int)$p['vcpu'] . ' vCPU</td><td>' . (int)$p['ssd_gb'] . ' GB SSD</td><td>' . (int)$p['transfer_tb'] . ' TB</td><td>' . abrin_fmt_toman((int)$p['price_toman']) . ' تومان</td></tr>';
    }
    $faqsHtml = '';
    foreach ($faqs as $f) {
        $faqsHtml .= '<h3>' . abrin_esc((string)$f['question']) . '</h3><p>' . abrin_esc((string)$f['answer']) . '</p>';
    }
    $postsHtml = '';
    foreach ($posts as $p) {
        $postsHtml .= '<li><a href="/blog/' . rawurlencode((string)$p['slug']) . '">' . abrin_esc((string)$p['title']) . '</a></li>';
    }

    $body = '<div data-ssr-seo="true" style="font-family:system-ui,sans-serif;direction:rtl;max-width:1100px;margin:0 auto;padding:32px 20px">'
        . '<header><a href="/">' . abrin_esc($brand) . '</a><nav><a href="/pricing">تعرفه خرید VPS</a> <a href="/vps-usa">VPS آمریکا</a> <a href="/vps-windows">VPS ویندوز</a> <a href="/vps-linux">VPS لینوکس</a> <a href="/blog">مقالات</a> <a href="/faq">سوالات متداول</a> <a href="/register">ثبت‌نام</a></nav></header>'
        . '<main><h1>' . abrin_esc($h1) . '</h1><p>' . abrin_esc($intro) . '</p>'
        . ($postHtml !== '' ? '<article>' . $postHtml . '</article>' : '')
        . '<section><h2>لیست تعرفه‌های خرید VPS آمریکا</h2><table><thead><tr><th>پلن</th><th>رم</th><th>CPU</th><th>SSD</th><th>ترافیک</th><th>قیمت</th></tr></thead><tbody>' . $rowsHtml . '</tbody></table></section>'
        . '<section><h2>سوالات متداول</h2>' . $faqsHtml . '</section>'
        . '<section><h2>مقالات راهنمای خرید VPS</h2><ul>' . $postsHtml . '</ul></section>'
        . '</main></div>';

    return ['head' => implode("\n    ", $headParts), 'body' => $body, 'robots' => $robots];
}
