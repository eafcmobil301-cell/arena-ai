import { useEffect, useState } from 'react';
import { ArrowRight, Clock, ChevronDown, CheckCircle2 } from 'lucide-react';
import { PublicHeader } from '../components/layout/PublicHeader';
import { PublicFooter } from '../components/layout/PublicFooter';
import { PricingSection } from '../components/PricingSection';
import { Link } from '../lib/router';
import { useApp } from '../lib/auth';
import { apiFetch, type BlogPost } from '../lib/api';
import { formatJalali, toFa } from '../lib/format';
import { updateDocumentSeo } from '../lib/seo';

export function SeoLandingPage({ mode, slug }: { mode: 'pricing' | 'vps-usa' | 'vps-windows' | 'vps-linux' | 'faq' | 'blog' | 'post'; slug?: string }) {
  const { settings, faqs, posts } = useApp();
  const [post, setPost] = useState<BlogPost | null>(null);
  const [loadingPost, setLoadingPost] = useState(mode === 'post');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const brand = settings?.brand_name || 'ابرین';

  useEffect(() => {
    if (mode !== 'post' || !slug) return;
    setLoadingPost(true);
    apiFetch<{ post: BlogPost }>(`/api/blog/${encodeURIComponent(slug)}`)
      .then((r) => setPost(r.post))
      .catch(() => setPost(null))
      .finally(() => setLoadingPost(false));
  }, [mode, slug]);

  useEffect(() => {
    const map: Record<string, { title: string; desc: string; path: string }> = {
      pricing: { title: `تعرفه و قیمت خرید VPS آمریکا | ${brand}`, desc: 'لیست کامل قیمت خرید سرور مجازی آمریکا از ۵۱۲ مگابایت تا ۱۶ گیگابایت رم با ۵۰٪ کاهش قیمت در تعرفه‌های جدید.', path: '/pricing' },
      'vps-usa': { title: `خرید VPS آمریکا (US-East) ارزان و پرسرعت | ${brand}`, desc: 'سرور مجازی آمریکا با SSD، ترافیک تا ۶ ترابایت و Dual-stack IPv4/IPv6.', path: '/vps-usa' },
      'vps-windows': { title: `خرید VPS ویندوز آمریکا (Windows Server 2022/2019/2025) | ${brand}`, desc: 'سرور مجازی ویندوز آمریکا با ریموت دسکتاپ RDP و ۵۰٪ کاهش قیمت در تعرفه‌های جدید.', path: '/vps-windows' },
      'vps-linux': { title: `خرید VPS لینوکس آمریکا (Ubuntu, Debian, AlmaLinux) | ${brand}`, desc: 'سرور مجازی لینوکس آمریکا با دسترسی Root کامل و هارد SSD.', path: '/vps-linux' },
      faq: { title: `سوالات متداول خرید VPS | ${brand}`, desc: 'پاسخ کامل سوالات درباره خرید VPS، احراز هویت و شارژ کیف پول.', path: '/faq' },
      blog: { title: `مجله و راهنمای خرید VPS | ${brand}`, desc: 'مقالات تخصصی درباره سرور مجازی، ویندوز و لینوکس.', path: '/blog' },
    };
    if (mode === 'post' && post) {
      updateDocumentSeo({ title: post.meta_title || `${post.title} | ${brand}`, description: post.meta_description || post.excerpt, canonicalPath: `/blog/${post.slug}` });
    } else if (map[mode]) {
      updateDocumentSeo({ title: map[mode].title, description: map[mode].desc, canonicalPath: map[mode].path });
    }
  }, [mode, post, brand]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F9FC]">
      <PublicHeader darkHero={mode.startsWith('vps-')} />

      <main className="flex-1">
        {(mode === 'vps-usa' || mode === 'vps-windows' || mode === 'vps-linux') && (
          <>
            <section className="bg-[#070B12] text-white py-16 sm:py-20 bg-arch-grid border-b border-white/10">
              <div className="max-w-5xl mx-auto px-4 sm:px-6 text-center">
                <span className="inline-flex rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 px-3.5 py-1 text-xs font-bold">
                  {mode === 'vps-windows' ? 'Windows Server 2025 / 2022 / 2019' : mode === 'vps-linux' ? 'Ubuntu • Debian • AlmaLinux • Rocky' : 'US-East (Ohio) • Dual-stack SSD'}
                </span>
                <h1 className="mt-5 text-3xl sm:text-5xl font-black leading-tight">
                  {mode === 'vps-windows'
                    ? 'خرید VPS ویندوز آمریکا با ریموت دسکتاپ روان'
                    : mode === 'vps-linux'
                    ? 'خرید VPS لینوکس آمریکا با دسترسی کامل Root'
                    : 'خرید VPS آمریکا با آی‌پی اختصاصی ثابت'}
                </h1>
                <p className="mt-4 text-slate-300 max-w-2xl mx-auto leading-relaxed">
                  {mode === 'vps-windows'
                    ? 'مناسب ترید، متاتریدر، مرورگر دسکتاپ و نرم‌افزارهای ویندوزی با دسترسی کامل Administrator و ۵۰٪ تخفیف روی تعرفه‌های جدید.'
                    : mode === 'vps-linux'
                    ? 'ایده‌آل برای توسعه‌دهندگان، میزبانی سایت، داکر، Node.js، Python و ربات‌ها با اتصال SSH سریع و ترافیک تا ۶ ترابایت.'
                    : 'زیرساخت ابری آمریکا با حافظه SSD، ۲ تا ۴ هسته پردازنده، IPv4 و IPv6 ثابت و پشتیبانی از هر دو سیستم‌عامل لینوکس و ویندوز.'}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-4 text-xs text-slate-300">
                  {['۵۰٪ تخفیف تعرفه‌های جدید', 'آی‌پی تمیز با احراز هویت', 'ترافیک تا ۶ ترابایت', 'پشتیبانی تیکتی ۲۴ ساعته'].map((b) => (
                    <span key={b} className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" /> {b}
                    </span>
                  ))}
                </div>
              </div>
            </section>
            <PricingSection initialOs={mode === 'vps-windows' ? 'windows' : mode === 'vps-linux' ? 'linux' : 'all'} />
          </>
        )}

        {mode === 'pricing' && (
          <div className="pt-6">
            <PricingSection />
          </div>
        )}

        {mode === 'faq' && (
          <section className="py-16 max-w-3xl mx-auto px-4 sm:px-6">
            <h1 className="text-3xl sm:text-4xl font-black text-slate-950 text-center">سوالات متداول خرید VPS</h1>
            <p className="mt-3 text-slate-600 text-center text-sm">پاسخ کامل درباره تعرفه‌ها، احراز هویت، شارژ کیف پول و پشتیبانی {brand}.</p>
            <div className="mt-10 space-y-3">
              {faqs.map((faq, i) => {
                const isOpen = openFaq === i;
                return (
                  <div key={faq.id} className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                    <button
                      onClick={() => setOpenFaq(isOpen ? null : i)}
                      className="w-full flex items-center justify-between gap-4 px-6 py-4.5 text-right font-bold text-slate-950 cursor-pointer"
                    >
                      <span>{faq.question}</span>
                      <ChevronDown className={`h-5 w-5 text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180 text-emerald-600' : ''}`} />
                    </button>
                    {isOpen && <div className="px-6 pb-5 pt-3 border-t border-slate-100 text-sm text-slate-600 leading-[1.9]">{faq.answer}</div>}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {mode === 'blog' && (
          <section className="py-16 max-w-6xl mx-auto px-4 sm:px-6">
            <h1 className="text-3xl sm:text-4xl font-black text-slate-950">مجله آموزشی و راهنمای خرید VPS</h1>
            <p className="mt-2.5 text-slate-600 text-sm">آموزش‌های کاربردی برای انتخاب، راه‌اندازی و استفاده بهینه از سرور مجازی آمریکا.</p>
            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
              {posts.map((p) => (
                <Link key={p.id} to={`/blog/${p.slug}`} className="group rounded-3xl border border-slate-200 bg-white hover:border-emerald-400 hover:shadow-lg transition-all p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-3 text-xs text-slate-500 mb-3">
                      <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-emerald-600" /> {toFa(p.reading_minutes)} دقیقه</span>
                      <span>{formatJalali(p.published_at, false)}</span>
                    </div>
                    <h2 className="text-lg font-extrabold text-slate-950 group-hover:text-emerald-700 leading-snug">{p.title}</h2>
                    <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">{p.excerpt}</p>
                  </div>
                  <span className="mt-5 text-xs font-bold text-emerald-700">ادامه مطلب ←</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {mode === 'post' && (
          <article className="py-14 max-w-3xl mx-auto px-4 sm:px-6">
            <Link to="/blog" className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline mb-6">
              <ArrowRight className="h-3.5 w-3.5" /> بازگشت به لیست مقالات
            </Link>
            {loadingPost ? (
              <div className="rounded-3xl bg-white border border-slate-200 p-10 text-center text-slate-500">در حال بارگذاری مقاله...</div>
            ) : !post ? (
              <div className="rounded-3xl bg-white border border-slate-200 p-10 text-center text-slate-600">مقاله مورد نظر یافت نشد.</div>
            ) : (
              <div className="rounded-3xl bg-white border border-slate-200 p-7 sm:p-11">
                <div className="flex items-center gap-4 text-xs text-slate-500 mb-4">
                  <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-emerald-600" /> {toFa(post.reading_minutes)} دقیقه مطالعه</span>
                  <span>{formatJalali(post.published_at, false)}</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-black text-slate-950 leading-snug">{post.title}</h1>
                <p className="mt-4 text-slate-600 text-base leading-relaxed pb-6 border-b border-slate-100">{post.excerpt}</p>
                <div className="seo-prose mt-6" dangerouslySetInnerHTML={{ __html: post.content_html || '' }} />
                <div className="mt-10 pt-6 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <span className="text-sm font-bold text-slate-800">آماده خرید VPS آمریکا با ۵۰٪ تخفیف هستید؟</span>
                  <Link to="/pricing" className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-5 py-2.5 text-sm font-extrabold">
                    مشاهده تعرفه‌ها
                  </Link>
                </div>
              </div>
            )}
          </article>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
