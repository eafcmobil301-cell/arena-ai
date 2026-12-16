export function escHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRam(mb) {
  return mb >= 1024 ? `${mb / 1024} گیگابایت` : `${mb} مگابایت`;
}

export function formatToman(n) {
  return new Intl.NumberFormat('fa-IR').format(Math.round(Number(n) || 0));
}

export function getSettingsMap(db) {
  const rows = db.prepare('SELECT `key`, value FROM settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

export function renderSeoPayload(db, pathname) {
  const s = getSettingsMap(db);
  const brand = s.brand_name || 'ابرین';
  const brandEn = s.brand_name_en || 'AbrinCloud';
  const domain = (s.domain || 'https://unlimited313.site').replace(/\/+$/, '');
  const cleanPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const canonical = `${domain}${cleanPath === '/' ? '/' : cleanPath}`;
  const ogImage = `${domain}/hero-datacenter.png`;
  const logoUrl = `${domain}/logo-abrin.svg`;

  const plans = db.prepare('SELECT * FROM vps_plans WHERE is_active = 1 ORDER BY sort_order ASC').all();
  const faqs = db.prepare('SELECT * FROM faqs WHERE is_active = 1 ORDER BY sort_order ASC').all();
  const posts = db.prepare('SELECT * FROM blog_posts WHERE is_published = 1 ORDER BY published_at DESC').all();

  let title = s.seo_title || `خرید VPS آمریکا | ${brand} (${brandEn})`;
  let description = s.seo_description || '';
  let keywords = s.seo_keywords || 'خرید vps, خرید سرور مجازی آمریکا';
  let robots = 'index, follow, max-image-preview:large, max-snippet:-1';
  let ogType = 'website';
  let h1 = 'خرید VPS آمریکا با ۵۰٪ قیمت کمتر از میانگین رقبای ابری';
  let intro = description;
  let extraSchemas = [];
  let postHtml = '';

  const noindexPrefixes = ['/dashboard', '/login', '/register', '/admin', '/onboarding'];
  if (noindexPrefixes.some((p) => cleanPath === p || cleanPath.startsWith(p + '/'))) {
    robots = 'noindex, nofollow';
    title = `ناحیه کاربری | ${brand}`;
  } else if (cleanPath === '/vps-usa') {
    title = `خرید VPS آمریکا (سرور مجازی US-East) ارزان و پرسرعت | ${brand}`;
    description = 'خرید سرور مجازی آمریکا با زیرساخت ابری اوهایو، IPv4 و IPv6 اختصاصی، هارد SSD، ترافیک تا ۶ ترابایت و سیستم‌عامل لینوکس و ویندوز با نصف قیمت رقبای ابری.';
    h1 = 'خرید VPS آمریکا با آی‌پی اختصاصی ثابت و ترافیک تا ۶ ترابایت';
    intro = description;
  } else if (cleanPath === '/vps-windows') {
    title = `خرید VPS ویندوز آمریکا (Windows Server 2022/2019/2025) | ${brand}`;
    description = 'خرید سرور مجازی ویندوز آمریکا با دسترسی کامل Administrator و ریموت دسکتاپ (RDP)، مناسب ترید، مرورگر، متاتریدر و نرم‌افزارهای ویندوزی با ۵۰٪ قیمت کمتر.';
    h1 = 'خرید VPS ویندوز آمریکا با ریموت دسکتاپ پرسرعت (RDP)';
    intro = description;
  } else if (cleanPath === '/vps-linux') {
    title = `خرید VPS لینوکس آمریکا (Ubuntu, Debian, AlmaLinux) | ${brand}`;
    description = 'خرید سرور مجازی لینوکس آمریکا با دسترسی Root کامل، نصب Ubuntu 24.04، Debian 12، AlmaLinux 9 و Rocky Linux 9 با هارد SSD و نصف قیمت بازار ابری.';
    h1 = 'خرید VPS لینوکس آمریکا برای توسعه‌دهندگان، سایت و داکر';
    intro = description;
  } else if (cleanPath === '/pricing') {
    title = `تعرفه و قیمت خرید VPS آمریکا (مقایسه با رقبا) | ${brand}`;
    description = 'مشاهده لیست کامل قیمت و تعرفه خرید سرور مجازی آمریکا از ۵۱۲ مگابایت تا ۱۶ گیگابایت رم در ابرین — دقیقاً نصف میانگین شرکت‌های ابری به‌روز ایران.';
    h1 = 'تعرفه‌ها و لیست قیمت خرید VPS آمریکا';
    intro = description;
  } else if (cleanPath === '/faq') {
    title = `سوالات متداول خرید VPS و احراز هویت | ${brand}`;
    description = 'پاسخ کامل به تمام سوالات درباره خرید سرور مجازی آمریکا، روش شارژ کیف پول کارت‌به‌کارت، احراز هویت، ویندوز و لینوکس در ابرین.';
    h1 = 'سوالات متداول خرید VPS در ابرین';
    intro = description;
  } else if (cleanPath === '/blog') {
    title = `مجله و راهنمای خرید VPS و سرور مجازی | ${brand}`;
    description = 'مقالات آموزشی، مقایسه تخصصی VPS لینوکس و ویندوز و راهنمای انتخاب بهترین سرور مجازی آمریکا.';
    h1 = 'مجله آموزشی و راهنمای خرید VPS';
    intro = description;
  } else if (cleanPath.startsWith('/blog/')) {
    const slug = decodeURIComponent(cleanPath.slice('/blog/'.length));
    const post = db.prepare('SELECT * FROM blog_posts WHERE slug = ? AND is_published = 1').get(slug);
    if (post) {
      title = post.meta_title || `${post.title} | ${brand}`;
      description = post.meta_description || post.excerpt;
      keywords = post.keywords || keywords;
      ogType = 'article';
      h1 = post.title;
      intro = post.excerpt;
      postHtml = post.content_html;
      extraSchemas.push({
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: post.title,
        description: post.excerpt,
        inLanguage: 'fa-IR',
        datePublished: post.published_at,
        dateModified: post.updated_at,
        author: { '@type': 'Organization', name: brand },
        publisher: {
          '@type': 'Organization',
          name: brand,
          logo: { '@type': 'ImageObject', url: logoUrl },
        },
        mainEntityOfPage: canonical,
      });
    } else {
      robots = 'noindex, follow';
      title = `صفحه یافت نشد | ${brand}`;
    }
  }

  const minPrice = plans.length ? Math.min(...plans.map((p) => p.price_toman)) : 1550000;
  const maxPrice = plans.length ? Math.max(...plans.map((p) => p.price_toman)) : 22450000;

  const schemas = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: `${brand} (${brandEn})`,
      alternateName: brandEn,
      url: domain,
      logo: logoUrl,
      email: s.support_email || 'support@unlimited313.site',
      sameAs: s.support_telegram ? [s.support_telegram] : [],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: brand,
      alternateName: brandEn,
      url: domain,
      inLanguage: 'fa-IR',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: `خرید VPS آمریکا — ${brand}`,
      description: s.seo_description,
      brand: { '@type': 'Brand', name: brand },
      category: 'Cloud Hosting & Virtual Private Server',
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: 'IRR',
        lowPrice: minPrice * 10,
        highPrice: maxPrice * 10,
        offerCount: plans.length,
        availability: 'https://schema.org/InStock',
        offers: plans.map((p) => ({
          '@type': 'Offer',
          name: `${p.name} — ${formatRam(p.ram_mb)} رم`,
          description: `${p.vcpu} vCPU, ${p.ssd_gb} GB SSD, ${p.transfer_tb} TB Transfer`,
          price: p.price_toman * 10,
          priceCurrency: 'IRR',
          availability: 'https://schema.org/InStock',
          url: `${domain}/pricing`,
        })),
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: `خانه — ${brand}`, item: `${domain}/` },
        ...(cleanPath !== '/'
          ? [{ '@type': 'ListItem', position: 2, name: h1, item: canonical }]
          : []),
      ],
    },
    ...extraSchemas,
  ];

  if (faqs.length && (cleanPath === '/' || cleanPath === '/faq' || cleanPath.startsWith('/vps-'))) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: { '@type': 'Answer', text: f.answer },
      })),
    });
  }

  const head = [
    `<title>${escHtml(title)}</title>`,
    `<meta name="description" content="${escHtml(description)}" />`,
    `<meta name="keywords" content="${escHtml(keywords)}" />`,
    `<meta name="robots" content="${escHtml(robots)}" />`,
    `<meta name="author" content="${escHtml(brand)} (${escHtml(brandEn)})" />`,
    `<link rel="canonical" href="${escHtml(canonical)}" />`,
    `<meta property="og:locale" content="fa_IR" />`,
    `<meta property="og:type" content="${escHtml(ogType)}" />`,
    `<meta property="og:site_name" content="${escHtml(brand)}" />`,
    `<meta property="og:title" content="${escHtml(title)}" />`,
    `<meta property="og:description" content="${escHtml(description)}" />`,
    `<meta property="og:url" content="${escHtml(canonical)}" />`,
    `<meta property="og:image" content="${escHtml(ogImage)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escHtml(title)}" />`,
    `<meta name="twitter:description" content="${escHtml(description)}" />`,
    `<meta name="twitter:image" content="${escHtml(ogImage)}" />`,
    s.seo_gsc_verification
      ? `<meta name="google-site-verification" content="${escHtml(s.seo_gsc_verification)}" />`
      : '',
    `<script type="application/ld+json">${JSON.stringify(schemas).replace(/</g, '\\u003c')}</script>`,
  ]
    .filter(Boolean)
    .join('\n    ');

  // Semantic crawler-readable HTML replaced seamlessly once React mounts
  const body = `
    <div data-ssr-seo="true" style="font-family:system-ui,sans-serif;direction:rtl;max-width:1100px;margin:0 auto;padding:32px 20px;color:#0f172a">
      <header style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding-bottom:16px">
        <a href="/" style="font-weight:800;font-size:20px;text-decoration:none;color:#0f172a">${escHtml(brand)} (${escHtml(brandEn)})</a>
        <nav aria-label="منوی اصلی" style="display:flex;gap:16px;font-size:14px">
          <a href="/pricing">تعرفه خرید VPS</a>
          <a href="/vps-usa">VPS آمریکا</a>
          <a href="/vps-windows">VPS ویندوز</a>
          <a href="/vps-linux">VPS لینوکس</a>
          <a href="/blog">آموزش و راهنما</a>
          <a href="/faq">سوالات متداول</a>
          <a href="/register">ثبت‌نام / ورود</a>
        </nav>
      </header>
      <main>
        <h1>${escHtml(h1)}</h1>
        <p>${escHtml(intro)}</p>
        ${postHtml ? `<article>${postHtml}</article>` : ''}
        <section>
          <h2>لیست تعرفه‌های خرید VPS آمریکا (لینوکس و ویندوز)</h2>
          <table>
            <thead><tr><th>پلن</th><th>رم</th><th>پردازنده</th><th>حافظه SSD</th><th>ترافیک</th><th>قیمت ماهانه (تومان)</th></tr></thead>
            <tbody>
              ${plans
                .map(
                  (p) =>
                    `<tr><td>${escHtml(p.name)}</td><td>${escHtml(formatRam(p.ram_mb))}</td><td>${p.vcpu} vCPU</td><td>${p.ssd_gb} GB SSD</td><td>${p.transfer_tb} TB</td><td>${formatToman(p.price_toman)} تومان</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        </section>
        <section>
          <h2>سوالات متداول خرید سرور مجازی</h2>
          ${faqs.map((f) => `<h3>${escHtml(f.question)}</h3><p>${escHtml(f.answer)}</p>`).join('')}
        </section>
        <section>
          <h2>مقالات راهنمای خرید VPS</h2>
          <ul>${posts.map((p) => `<li><a href="/blog/${encodeURIComponent(p.slug)}">${escHtml(p.title)}</a></li>`).join('')}</ul>
        </section>
      </main>
    </div>
  `.trim();

  return { head, body, robots };
}

export function renderSitemapXml(db) {
  const s = getSettingsMap(db);
  const domain = (s.domain || 'https://unlimited313.site').replace(/\/+$/, '');
  const now = new Date().toISOString().slice(0, 10);
  const staticUrls = [
    { loc: '/', priority: '1.0', changefreq: 'daily' },
    { loc: '/pricing', priority: '0.95', changefreq: 'daily' },
    { loc: '/vps-usa', priority: '0.95', changefreq: 'weekly' },
    { loc: '/vps-windows', priority: '0.9', changefreq: 'weekly' },
    { loc: '/vps-linux', priority: '0.9', changefreq: 'weekly' },
    { loc: '/faq', priority: '0.8', changefreq: 'weekly' },
    { loc: '/blog', priority: '0.8', changefreq: 'weekly' },
  ];
  const posts = db.prepare('SELECT slug, updated_at FROM blog_posts WHERE is_published = 1 ORDER BY published_at DESC').all();
  const entries = [
    ...staticUrls.map(
      (u) =>
        `  <url><loc>${escHtml(domain + u.loc)}</loc><lastmod>${now}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
    ),
    ...posts.map(
      (p) =>
        `  <url><loc>${escHtml(domain + '/blog/' + encodeURIComponent(p.slug))}</loc><lastmod>${String(p.updated_at || now).slice(0, 10)}</lastmod><changefreq>monthly</changefreq><priority>0.75</priority></url>`
    ),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

export function renderRobotsTxt(db) {
  const s = getSettingsMap(db);
  const domain = (s.domain || 'https://unlimited313.site').replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin/',
    'Disallow: /api/',
    'Disallow: /dashboard/',
    'Disallow: /login',
    'Disallow: /register',
    'Disallow: /_storage/',
    'Disallow: /setup.php',
    '',
    `Sitemap: ${domain}/sitemap.xml`,
    '',
  ].join('\n');
}
