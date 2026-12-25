import { useEffect, useState } from 'react';
import { Save, Plus, Trash2, ExternalLink } from 'lucide-react';
import { adminFetch, AdminApiError } from '../lib/api';

interface Faq { id: number; question: string; answer: string; sort_order: number; is_active: number; }
interface Post { id?: number; slug: string; title: string; excerpt: string; content_html: string; meta_title: string; meta_description: string; keywords: string; reading_minutes: number; is_published: number | boolean; }

export function ContentSeoPage({ notify }: { notify: (t: string, ok?: boolean) => void }) {
  const [sub, setSub] = useState<'seo' | 'faqs' | 'blog'>('seo');
  const [s, setS] = useState<Record<string, string>>({});
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [newFaq, setNewFaq] = useState({ question: '', answer: '' });
  const [posts, setPosts] = useState<Post[]>([]);
  const [editPost, setEditPost] = useState<Post | null>(null);

  const load = () => {
    adminFetch<{ settings: Record<string, string> }>('/api/admin/settings').then((r) => setS(r.settings)).catch(() => {});
    adminFetch<{ faqs: Faq[] }>('/api/admin/faqs').then((r) => setFaqs(r.faqs)).catch(() => {});
    adminFetch<{ posts: Post[] }>('/api/admin/blog').then((r) => setPosts(r.posts)).catch(() => {});
  };
  useEffect(load, []);

  const saveSeo = async () => {
    try {
      await adminFetch('/api/admin/settings', { method: 'PUT', json: { settings: s } });
      notify('تنظیمات سئو و Google OAuth ذخیره شد.');
    } catch (e) { notify(e instanceof AdminApiError ? e.message : 'خطا', false); }
  };

  const addFaq = async () => {
    if (!newFaq.question.trim()) return;
    await adminFetch('/api/admin/faqs', { method: 'POST', json: newFaq });
    setNewFaq({ question: '', answer: '' });
    notify('سوال اضافه شد.');
    load();
  };

  const savePost = async () => {
    if (!editPost) return;
    if (editPost.id) await adminFetch(`/api/admin/blog/${editPost.id}`, { method: 'PUT', json: editPost });
    else await adminFetch('/api/admin/blog', { method: 'POST', json: editPost });
    notify('مقاله ذخیره و به نقشه سایت (sitemap.xml) اضافه شد.');
    setEditPost(null);
    load();
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-950">سئو، گوگل OAuth، مقالات و سوالات متداول</h1>
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold">
          {[['seo', 'تنظیمات سئو و گوگل'], ['blog', 'مقالات وبلاگ'], ['faqs', 'سوالات متداول']].map(([id, label]) => (
            <button key={id} onClick={() => setSub(id as 'seo' | 'faqs' | 'blog')} className={`px-3 py-1.5 rounded-lg cursor-pointer ${sub === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{label}</button>
          ))}
        </div>
      </div>

      {sub === 'seo' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><label className="font-bold block mb-1">نام برند (فارسی)</label><input value={s.brand_name || ''} onChange={(e) => setS({ ...s, brand_name: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
            <div><label className="font-bold block mb-1">دامنه اصلی (بدون پوشه برای سئو)</label><input value={s.domain || ''} onChange={(e) => setS({ ...s, domain: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
            <div className="sm:col-span-2"><label className="font-bold block mb-1">عنوان سئو (Title Tag — صفحه اصلی)</label><input value={s.seo_title || ''} onChange={(e) => setS({ ...s, seo_title: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
            <div className="sm:col-span-2"><label className="font-bold block mb-1">توضیحات متا (Meta Description)</label><textarea rows={2} value={s.seo_description || ''} onChange={(e) => setS({ ...s, seo_description: e.target.value })} className="w-full rounded-xl border border-slate-300 p-3" /></div>
            <div className="sm:col-span-2"><label className="font-bold block mb-1">کلمات کلیدی هدف (با ویرگول جدا کنید)</label><input value={s.seo_keywords || ''} onChange={(e) => setS({ ...s, seo_keywords: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
            <div><label className="font-bold block mb-1">کد تأیید Google Search Console</label><input value={s.seo_gsc_verification || ''} onChange={(e) => setS({ ...s, seo_gsc_verification: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left" /></div>
            <div><label className="font-bold block mb-1">شناسه Google Analytics 4 (GA4)</label><input value={s.seo_ga_id || ''} onChange={(e) => setS({ ...s, seo_ga_id: e.target.value })} placeholder="G-XXXXXXXXXX" className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" /></div>
            <div className="sm:col-span-2"><label className="font-bold block mb-1">نوار اعلان بالای سایت</label><input value={s.announcement_text || ''} onChange={(e) => setS({ ...s, announcement_text: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
            <div className="sm:col-span-2"><label className="font-bold block mb-1">کد سفارشی داخل &lt;head&gt; (اختیاری — مثل گفتینو / کریسپ)</label><textarea rows={2} value={s.custom_head_html || ''} onChange={(e) => setS({ ...s, custom_head_html: e.target.value })} placeholder="<script>...</script>" className="w-full rounded-xl border border-slate-300 p-2.5 ltr text-left font-mono text-[11px]" /></div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">اتصال واقعی ورود با گوگل (Google OAuth 2.0)</h3>
            <p className="text-slate-500">آدرس Redirect URI که باید در Google Cloud Console ثبت کنید: <code className="ltr bg-slate-100 px-2 py-0.5 rounded font-mono">https://unlimited313.site/api/auth/google/callback</code></p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="font-bold block mb-1">Google Client ID</label><input value={s.google_client_id || ''} onChange={(e) => setS({ ...s, google_client_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" /></div>
              <div><label className="font-bold block mb-1">Google Client Secret</label><input type="password" value={s.google_client_secret || ''} onChange={(e) => setS({ ...s, google_client_secret: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 ltr text-left font-mono" /></div>
            </div>
            <label className="flex items-center gap-2 font-bold cursor-pointer">
              <input type="checkbox" checked={s.google_demo_enabled !== '0'} onChange={(e) => setS({ ...s, google_demo_enabled: e.target.checked ? '1' : '0' })} />
              فعال بودن پنجره انتخاب حساب آزمایشی تا پیش از وارد کردن کلیدهای گوگل
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button onClick={saveSeo} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 text-white px-5 py-2.5 text-sm font-extrabold cursor-pointer"><Save className="h-4 w-4" /> ذخیره</button>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-4 py-2.5 font-bold text-slate-700"><ExternalLink className="h-3.5 w-3.5" /> sitemap.xml</a>
            <a href="/robots.txt" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-4 py-2.5 font-bold text-slate-700"><ExternalLink className="h-3.5 w-3.5" /> robots.txt</a>
          </div>
        </div>
      )}

      {sub === 'blog' && (
        <div className="space-y-4">
          <button onClick={() => setEditPost({ slug: '', title: '', excerpt: '', content_html: '<h2>تیتر</h2><p>متن مقاله...</p>', meta_title: '', meta_description: '', keywords: 'خرید vps', reading_minutes: 4, is_published: true })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2.5 text-xs font-extrabold cursor-pointer"><Plus className="h-4 w-4" /> مقاله جدید</button>
          {editPost && (
            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input value={editPost.title} onChange={(e) => setEditPost({ ...editPost, title: e.target.value })} placeholder="عنوان مقاله (H1)" className="rounded-xl border border-slate-300 px-3 py-2" />
                <input value={editPost.slug} onChange={(e) => setEditPost({ ...editPost, slug: e.target.value })} placeholder="slug-url-english" className="rounded-xl border border-slate-300 px-3 py-2 ltr text-left" />
                <input value={editPost.excerpt} onChange={(e) => setEditPost({ ...editPost, excerpt: e.target.value })} placeholder="خلاصه کوتاه" className="sm:col-span-2 rounded-xl border border-slate-300 px-3 py-2" />
                <textarea rows={6} value={editPost.content_html} onChange={(e) => setEditPost({ ...editPost, content_html: e.target.value })} placeholder="محتوای HTML مقاله" className="sm:col-span-2 rounded-xl border border-slate-300 p-3 font-mono" />
              </div>
              <div className="flex gap-2">
                <button onClick={savePost} className="rounded-xl bg-emerald-600 text-white px-5 py-2 font-bold cursor-pointer">ذخیره مقاله</button>
                <button onClick={() => setEditPost(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-bold cursor-pointer">انصراف</button>
              </div>
            </div>
          )}
          <div className="space-y-2.5">
            {posts.map((p) => (
              <div key={p.id} className="rounded-2xl bg-white border border-slate-200 p-4 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-extrabold text-slate-900">{p.title}</div>
                  <div className="text-slate-400 ltr text-right">/blog/{p.slug}</div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setEditPost(p)} className="rounded-lg border border-slate-200 px-3 py-1.5 font-bold cursor-pointer">ویرایش</button>
                  <button onClick={async () => { await adminFetch(`/api/admin/blog/${p.id}`, { method: 'DELETE' }); load(); }} className="rounded-lg border border-rose-200 text-rose-600 px-2.5 py-1.5 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {sub === 'faqs' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3 text-xs">
            <input value={newFaq.question} onChange={(e) => setNewFaq({ ...newFaq, question: e.target.value })} placeholder="سوال جدید..." className="w-full rounded-xl border border-slate-300 px-3 py-2" />
            <textarea rows={2} value={newFaq.answer} onChange={(e) => setNewFaq({ ...newFaq, answer: e.target.value })} placeholder="پاسخ..." className="w-full rounded-xl border border-slate-300 p-3" />
            <button onClick={addFaq} className="rounded-xl bg-emerald-600 text-white px-4 py-2 font-bold cursor-pointer">افزودن سوال</button>
          </div>
          {faqs.map((f) => (
            <div key={f.id} className="rounded-2xl bg-white border border-slate-200 p-4 flex items-start justify-between gap-3 text-xs">
              <div><div className="font-extrabold text-slate-900">{f.question}</div><p className="text-slate-600 mt-1">{f.answer}</p></div>
              <button onClick={async () => { await adminFetch(`/api/admin/faqs/${f.id}`, { method: 'DELETE' }); load(); }} className="text-rose-600 p-1.5 hover:bg-rose-50 rounded-lg cursor-pointer"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
