import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Lock, Mail, User as UserIcon, X, Sparkles, Plus } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { Link, useRouter } from '../lib/router';
import { useApp } from '../lib/auth';
import { apiFetch, ApiError, type User } from '../lib/api';
import { useToast } from '../components/ui/Toast';
import { updateDocumentSeo } from '../lib/seo';

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z" />
      <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z" />
      <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

const DEMO_ACCOUNTS = [
  { email: 'sara.sample@example.com', name: 'سارا محمدی (حساب نمونه تأییدشده)', initials: 'س', color: 'bg-emerald-600' },
  { email: 'ali.sample@example.com', name: 'علی رضایی (نمونه در انتظار تأیید)', initials: 'ع', color: 'bg-amber-600' },
  { email: 'newuser@gmail.com', name: 'حساب جدید گوگل (تست ثبت‌نام)', initials: 'ک', color: 'bg-sky-600' },
];

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { user, setUser, google, settings } = useApp();
  const { navigate, query } = useRouter();
  const { push } = useToast();

  const nextUrl = query.get('next') || '/dashboard';
  const forceOnboarding = query.get('step') === 'onboarding' || (Boolean(user) && !user?.profile_completed);

  const [step, setStep] = useState<'auth' | 'onboarding'>(forceOnboarding ? 'onboarding' : 'auth');
  const [tab, setTab] = useState<'login' | 'register'>(mode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState(user?.display_name || '');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Google account chooser modal (used when live OAuth keys are not yet configured)
  const [showChooser, setShowChooser] = useState(false);
  const [customGoogleEmail, setCustomGoogleEmail] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);

  const brand = settings?.brand_name || 'ابرین';

  useEffect(() => {
    updateDocumentSeo({ title: `${tab === 'register' ? 'ثبت‌نام' : 'ورود'} | ${brand}`, noindex: true });
  }, [tab, brand]);

  useEffect(() => {
    if (user && !user.profile_completed) {
      setStep('onboarding');
      if (user.display_name) setDisplayName(user.display_name);
    } else if (user && user.profile_completed) {
      navigate(nextUrl, { replace: true });
    }
  }, [user, nextUrl, navigate]);

  useEffect(() => {
    const oauthErr = query.get('error');
    if (oauthErr) setErr('ورود با گوگل تکمیل نشد. لطفاً دوباره تلاش کنید.');
  }, [query]);

  const handleGoogleClick = () => {
    setErr('');
    if (google.configured) {
      // Real Google OAuth 2.0 with prompt=select_account
      window.location.href = '/api/auth/google/start';
      return;
    }
    if (google.demoEnabled) {
      setShowChooser(true);
      return;
    }
    setErr('ورود با گوگل هنوز توسط مدیر در تنظیمات پیکربندی نشده است.');
  };

  const pickDemoGoogle = async (chosenEmail: string, suggestedName = '') => {
    setBusy(true);
    setErr('');
    try {
      const res = await apiFetch<{ user: User; csrfToken: string; needsOnboarding: boolean }>('/api/auth/google/demo', {
        method: 'POST',
        json: { email: chosenEmail, name: suggestedName },
      });
      setUser(res.user, res.csrfToken);
      setShowChooser(false);
      if (res.needsOnboarding) {
        setDisplayName('');
        setPassword('');
        setStep('onboarding');
      } else {
        push('success', `خوش آمدید، ${res.user.display_name || res.user.email}!`);
        navigate(nextUrl, { replace: true });
      }
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'خطا در ورود با گوگل.');
    } finally {
      setBusy(false);
    }
  };

  const handleOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch<{ user: User }>('/api/auth/complete-profile', {
        method: 'POST',
        json: { display_name: displayName, password },
      });
      setUser(res.user);
      push('success', 'حساب شما با موفقیت تکمیل شد! خوش آمدید.');
      navigate(nextUrl, { replace: true });
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'خطا در ذخیره اطلاعات.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      if (tab === 'register') {
        const res = await apiFetch<{ user: User; csrfToken: string }>('/api/auth/register', {
          method: 'POST',
          json: { email, display_name: displayName, password },
        });
        setUser(res.user, res.csrfToken);
        push('success', 'ثبت‌نام با موفقیت انجام شد!');
        navigate(nextUrl, { replace: true });
      } else {
        const res = await apiFetch<{ user: User; csrfToken: string; needsOnboarding: boolean }>('/api/auth/login', {
          method: 'POST',
          json: { email, password },
        });
        setUser(res.user, res.csrfToken);
        if (res.needsOnboarding) setStep('onboarding');
        else {
          push('success', 'با موفقیت وارد شدید.');
          navigate(nextUrl, { replace: true });
        }
      }
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'خطا در احراز هویت.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F7F9FC]">
      {/* Right panel (Form) */}
      <div className="lg:col-span-6 flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-16">
        <div className="flex items-center justify-between">
          <Link to="/">
            <BrandLogo brandName={brand} />
          </Link>
          <Link to="/" className="text-xs font-bold text-slate-600 hover:text-emerald-700">
            بازگشت به سایت ←
          </Link>
        </div>

        <div className="w-full max-w-md mx-auto my-10">
          {step === 'onboarding' ? (
            <div className="rounded-3xl bg-white border border-slate-200 p-7 sm:p-9 shadow-sm">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800 mb-4">
                <CheckCircle2 className="h-3.5 w-3.5" /> حساب گوگل تأیید شد
              </div>
              <h1 className="text-2xl font-black text-slate-950">تکمیل حساب کاربری</h1>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                ایمیل <span className="ltr font-semibold text-slate-900">{user?.email}</span> انتخاب شد. برای ورود به پنل کاربری، یک <strong>نام نمایشی</strong> و <strong>رمز عبور</strong> برای خود انتخاب کنید.
              </p>

              <form onSubmit={handleOnboarding} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">نام شما (نام نمایشی در پنل)</label>
                  <div className="relative">
                    <UserIcon className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="مثلاً: محمد احمدی"
                      className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none pr-10 pl-4 py-3 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">رمز عبور دلخواه (حداقل ۶ کاراکتر)</label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPw ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none pr-10 pl-10 py-3 text-sm ltr text-left"
                    />
                    <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer">
                      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                {err && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-3.5 py-2.5 text-xs font-medium">{err}</div>}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 py-3.5 text-sm font-extrabold shadow-sm cursor-pointer"
                >
                  {busy ? 'در حال ذخیره...' : 'ذخیره و ورود به پنل کاربری'}
                  <ArrowLeft className="h-4 w-4" />
                </button>
              </form>
            </div>
          ) : (
            <div className="rounded-3xl bg-white border border-slate-200 p-7 sm:p-9 shadow-sm">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 w-full mb-6">
                <button
                  onClick={() => { setTab('register'); setErr(''); }}
                  className={`flex-1 py-2 rounded-lg text-sm font-bold transition-all cursor-pointer ${tab === 'register' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'}`}
                >
                  ثبت‌نام
                </button>
                <button
                  onClick={() => { setTab('login'); setErr(''); }}
                  className={`flex-1 py-2 rounded-lg text-sm font-bold transition-all cursor-pointer ${tab === 'login' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'}`}
                >
                  ورود به حساب
                </button>
              </div>

              <h1 className="text-2xl font-black text-slate-950">
                {tab === 'register' ? `ساخت حساب در ${brand}` : `ورود به پنل ${brand}`}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                {tab === 'register'
                  ? 'حساب گوگل خود را انتخاب کنید، سپس نام و رمز عبورتان را تعیین نمایید.'
                  : 'با گوگل یا ایمیل و رمز عبوری که ثبت کرده‌اید وارد شوید.'}
              </p>

              {/* Primary Google OAuth CTA */}
              <button
                type="button"
                onClick={handleGoogleClick}
                disabled={busy}
                className="mt-6 w-full inline-flex items-center justify-center gap-3 rounded-xl border-2 border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 bg-white py-3.5 px-4 text-sm font-bold text-slate-800 transition-all cursor-pointer shadow-2xs"
              >
                <GoogleIcon />
                {tab === 'register' ? 'ادامه و ثبت‌نام با گوگل' : 'ورود با حساب گوگل'}
              </button>

              {!google.configured && google.demoEnabled && (
                <p className="mt-2 text-[11px] text-slate-500 text-center">
                  پنجره انتخاب حساب گوگل باز می‌شود (پس از تنظیم Client ID در پنل مدیریت، مستقیم به Google OAuth واقعی متصل می‌شود).
                </p>
              )}

              <div className="my-6 flex items-center gap-3 text-xs text-slate-400">
                <span className="flex-1 h-px bg-slate-200" />
                <span>یا با ایمیل و رمز عبور</span>
                <span className="flex-1 h-px bg-slate-200" />
              </div>

              <form onSubmit={handleEmailAuth} className="space-y-4">
                {tab === 'register' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">نام شما</label>
                    <div className="relative">
                      <UserIcon className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="مثلاً: رضا کریمی"
                        className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none pr-10 pl-4 py-3 text-sm"
                      />
                    </div>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">ایمیل</label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none pr-10 pl-4 py-3 text-sm ltr text-left"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">رمز عبور</label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPw ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none pr-10 pl-10 py-3 text-sm ltr text-left"
                    />
                    <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer">
                      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                {err && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-3.5 py-2.5 text-xs font-medium">{err}</div>}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-slate-900 hover:bg-emerald-600 disabled:opacity-60 text-white py-3.5 text-sm font-bold transition-colors cursor-pointer"
                >
                  {busy ? 'لطفاً صبر کنید...' : tab === 'register' ? 'ساخت حساب کاربری' : 'ورود به پنل'}
                </button>
              </form>
            </div>
          )}
        </div>

        <p className="text-xs text-slate-400 text-center">unlimited313.site — حفاظت‌شده با رمزنگاری امن نشست</p>
      </div>

      {/* Left decorative dark panel */}
      <div className="hidden lg:flex lg:col-span-6 relative bg-[#070B12] text-white flex-col justify-between p-14 overflow-hidden">
        <img src="/hero-datacenter.webp" alt="" className="absolute inset-0 w-full h-full object-cover opacity-45" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070B12] via-[#070B12]/70 to-[#070B12]/50" />
        <div className="relative">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-bold text-emerald-300">
            <Sparkles className="h-3.5 w-3.5" /> زیرساخت ابری آمریکا
          </span>
        </div>
        <div className="relative max-w-md space-y-5">
          <h2 className="text-3xl font-black leading-snug">خرید VPS آمریکا با ۵۰٪ قیمت کمتر و کنترل کامل</h2>
          <ul className="space-y-3 text-sm text-slate-300">
            {[
              'شروع از ۵۱۲ مگابایت تا ۱۶ گیگابایت رم SSD',
              'نصب سیستم‌عامل لینوکس (SSH) و ویندوز سرور (RDP)',
              'شارژ آسان کیف پول با کارت‌به‌کارت و بارگذاری رسید',
              'احراز هویت یک‌باره برای حفظ کیفیت و تمیزی IP',
            ].map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Interactive Google Account Chooser Modal (Preview / pre-OAuth) */}
      {showChooser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <GoogleIcon />
                <span className="text-sm font-bold text-slate-800">انتخاب حساب Google</span>
              </div>
              <button onClick={() => setShowChooser(false)} className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500 mb-3">
                برای ادامه در <strong>{brand} (unlimited313.site)</strong> یکی از حساب‌های خود را انتخاب کنید:
              </p>
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 overflow-hidden">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    disabled={busy}
                    onClick={() => pickDemoGoogle(acc.email, acc.name.split(' (')[0])}
                    className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-slate-50 text-right transition-colors cursor-pointer"
                  >
                    <span className={`h-10 w-10 rounded-full ${acc.color} text-white font-bold flex items-center justify-center shrink-0`}>
                      {acc.initials}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-slate-900 truncate">{acc.name}</span>
                      <span className="block text-xs text-slate-500 ltr text-right truncate">{acc.email}</span>
                    </span>
                  </button>
                ))}
                {!showCustomInput ? (
                  <button
                    onClick={() => setShowCustomInput(true)}
                    className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-slate-50 text-right text-sm font-semibold text-slate-700 cursor-pointer"
                  >
                    <span className="h-10 w-10 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                      <Plus className="h-4 w-4" />
                    </span>
                    استفاده از حساب گوگل دیگر...
                  </button>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (customGoogleEmail.trim()) pickDemoGoogle(customGoogleEmail.trim());
                    }}
                    className="p-3.5 bg-slate-50 flex gap-2"
                  >
                    <input
                      type="email"
                      required
                      autoFocus
                      value={customGoogleEmail}
                      onChange={(e) => setCustomGoogleEmail(e.target.value)}
                      placeholder="yourname@gmail.com"
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs ltr text-left outline-none focus:border-emerald-500"
                    />
                    <button type="submit" disabled={busy} className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-bold cursor-pointer">
                      ادامه
                    </button>
                  </form>
                )}
              </div>
              <p className="mt-3 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                حالت شبیه‌ساز پیش‌نمایش: کلیدهای واقعی Google OAuth را می‌توانید در پنل مدیریت ← تنظیمات سئو و گوگل وارد کنید.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
