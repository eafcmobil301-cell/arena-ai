export function updateDocumentSeo({
  title,
  description,
  canonicalPath,
  domain = 'https://unlimited313.site',
  noindex = false,
}: {
  title: string;
  description?: string;
  canonicalPath?: string;
  domain?: string;
  noindex?: boolean;
}) {
  document.title = title;
  const setMeta = (selector: string, attr: string, val: string, content: string) => {
    let el = document.querySelector(selector);
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, val);
      document.head.appendChild(el);
    }
    el.setAttribute('content', content);
  };
  if (description) {
    setMeta('meta[name="description"]', 'name', 'description', description);
    setMeta('meta[property="og:description"]', 'property', 'og:description', description);
  }
  setMeta('meta[property="og:title"]', 'property', 'og:title', title);
  setMeta('meta[name="robots"]', 'name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');
  if (canonicalPath) {
    const clean = domain.replace(/\/+$/, '') + (canonicalPath === '/' ? '/' : canonicalPath.replace(/\/+$/, ''));
    let link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', clean);
  }
}
