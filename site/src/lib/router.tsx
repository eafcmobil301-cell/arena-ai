import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface RouterCtx {
  path: string;
  search: string;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  query: URLSearchParams;
}

const Ctx = createContext<RouterCtx | null>(null);

function normalize(p: string) {
  if (!p) return '/';
  const [pathname] = p.split('?');
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function RouterProvider({ children }: { children: React.ReactNode }) {
  const [loc, setLoc] = useState(() => ({
    path: normalize(window.location.pathname),
    search: window.location.search,
  }));

  useEffect(() => {
    const onPop = () => {
      setLoc({
        path: normalize(window.location.pathname),
        search: window.location.search,
      });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string, opts?: { replace?: boolean }) => {
    if (to.startsWith('http://') || to.startsWith('https://') || to.startsWith('/admin') || to.startsWith('/api/')) {
      window.location.href = to;
      return;
    }
    const [rawPath, rawSearch] = to.split('?');
    const [cleanPath, hash] = rawPath.split('#');
    const targetPath = normalize(cleanPath || '/');
    const targetSearch = rawSearch ? `?${rawSearch}` : '';
    const full = `${targetPath}${targetSearch}${hash ? '#' + hash : ''}`;
    if (opts?.replace) window.history.replaceState(null, '', full);
    else window.history.pushState(null, '', full);
    setLoc({ path: targetPath, search: targetSearch });
    if (hash) {
      setTimeout(() => document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' }), 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  const query = new URLSearchParams(loc.search);
  return <Ctx.Provider value={{ path: loc.path, search: loc.search, navigate, query }}>{children}</Ctx.Provider>;
}

export function useRouter() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useRouter outside RouterProvider');
  return ctx;
}

export function Link({
  to,
  children,
  className,
  onClick,
}: {
  to: string;
  children: React.ReactNode;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { navigate } = useRouter();
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
