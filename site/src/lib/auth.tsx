import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setCsrfToken, type BlogPost, type FaqItem, type OsImage, type PublicSettings, type User, type VpsPlan } from './api';

interface AppContextValue {
  user: User | null;
  authLoading: boolean;
  google: { configured: boolean; demoEnabled: boolean };
  refreshAuth: () => Promise<User | null>;
  setUser: (u: User | null, csrf?: string | null) => void;
  logout: () => Promise<void>;
  settings: PublicSettings | null;
  plans: VpsPlan[];
  osImages: OsImage[];
  faqs: FaqItem[];
  posts: BlogPost[];
  bootLoading: boolean;
  refreshBootstrap: () => Promise<void>;
}

const AppCtx = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [google, setGoogle] = useState({ configured: false, demoEnabled: true });

  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [plans, setPlans] = useState<VpsPlan[]>([]);
  const [osImages, setOsImages] = useState<OsImage[]>([]);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [bootLoading, setBootLoading] = useState(true);

  const setUser = useCallback((u: User | null, csrf?: string | null) => {
    setUserState(u);
    if (csrf !== undefined) setCsrfToken(csrf);
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: User | null; csrfToken: string | null; google: { configured: boolean; demoEnabled: boolean } }>('/api/auth/me');
      setUserState(res.user);
      setCsrfToken(res.csrfToken);
      if (res.google) setGoogle(res.google);
      return res.user;
    } catch {
      setUserState(null);
      setCsrfToken(null);
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await apiFetch<{
        settings: PublicSettings;
        plans: VpsPlan[];
        os_images: OsImage[];
        faqs: FaqItem[];
        posts: BlogPost[];
      }>('/api/bootstrap');
      setSettings(res.settings);
      setPlans(res.plans);
      setOsImages(res.os_images);
      setFaqs(res.faqs);
      setPosts(res.posts);
    } catch {
      // handled gracefully in UI
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
    refreshBootstrap();
  }, [refreshAuth, refreshBootstrap]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setUserState(null);
    setCsrfToken(null);
  }, []);

  return (
    <AppCtx.Provider
      value={{
        user, authLoading, google, refreshAuth, setUser, logout,
        settings, plans, osImages, faqs, posts, bootLoading, refreshBootstrap,
      }}
    >
      {children}
    </AppCtx.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error('useApp outside AppProvider');
  return ctx;
}
