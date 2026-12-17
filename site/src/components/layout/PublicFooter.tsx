import { Mail, Phone, Send, Clock, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { Link } from '../../lib/router';
import { useApp } from '../../lib/auth';

export function PublicFooter() {
  const { settings } = useApp();
  const brand = settings?.brand_name || 'ابرین';

  return (
    <footer className="bg-[#070B12] text-slate-300 border-t border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-4 space-y-4">
            <BrandLogo dark brandName={brand} />
            <p className="text-sm text-slate-400 leading-relaxed max-w-sm">
              ارائه‌دهنده تخصصی <strong className="text-slate-200">خرید VPS آمریکا</strong> با زیرساخت ابری پایدار، حافظه SSD،
              شبکه Dual-stack (IPv4 + IPv6) و سیستم‌عامل‌های لینوکس و ویندوز سرور؛ با ۵۰٪ کاهش قیمت در تعرفه‌های جدید و پشتیبانی ۲۴ ساعته.
            </p>
            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              احراز هویت امن برای حفظ کیفیت و تمیزی IP اختصاصی
            </div>
          </div>

          <div className="lg:col-span-2">
            <h3 className="text-sm font-bold text-white mb-4">سرویس‌های VPS</h3>
            <ul className="space-y-2.5 text-sm">
              <li><Link to="/pricing" className="text-slate-400 hover:text-emerald-400 transition-colors">تعرفه خرید VPS</Link></li>
              <li><Link to="/vps-usa" className="text-slate-400 hover:text-emerald-400 transition-colors">سرور مجازی آمریکا</Link></li>
              <li><Link to="/vps-windows" className="text-slate-400 hover:text-emerald-400 transition-colors">VPS ویندوز سرور</Link></li>
              <li><Link to="/vps-linux" className="text-slate-400 hover:text-emerald-400 transition-colors">VPS لینوکس</Link></li>
            </ul>
          </div>

          <div className="lg:col-span-3">
            <h3 className="text-sm font-bold text-white mb-4">منابع و حساب کاربری</h3>
            <ul className="space-y-2.5 text-sm">
              <li><Link to="/blog" className="text-slate-400 hover:text-emerald-400 transition-colors">مجله و راهنمای خرید VPS</Link></li>
              <li><Link to="/faq" className="text-slate-400 hover:text-emerald-400 transition-colors">سوالات متداول</Link></li>
              <li><Link to="/register" className="text-slate-400 hover:text-emerald-400 transition-colors">ساخت حساب کاربری</Link></li>
              <li><Link to="/dashboard/kyc" className="text-slate-400 hover:text-emerald-400 transition-colors">احراز هویت کاربران</Link></li>
              <li><Link to="/dashboard/wallet" className="text-slate-400 hover:text-emerald-400 transition-colors">شارژ کیف پول</Link></li>
              <li><Link to="/dashboard/tickets" className="text-slate-400 hover:text-emerald-400 transition-colors">ارسال تیکت پشتیبانی</Link></li>
            </ul>
          </div>

          <div className="lg:col-span-3 space-y-3">
            <h3 className="text-sm font-bold text-white mb-4">پشتیبانی و ارتباط</h3>
            {settings?.support_phone && (
              <div className="flex items-center gap-2.5 text-sm text-slate-400">
                <Phone className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className="ltr">{settings.support_phone}</span>
              </div>
            )}
            {settings?.support_email && (
              <div className="flex items-center gap-2.5 text-sm text-slate-400">
                <Mail className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className="ltr">{settings.support_email}</span>
              </div>
            )}
            {settings?.support_telegram && (
              <a
                href={settings.support_telegram}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2.5 text-sm text-slate-400 hover:text-emerald-400 transition-colors"
              >
                <Send className="h-4 w-4 text-emerald-400 shrink-0" />
                پشتیبانی تلگرام
              </a>
            )}
            <div className="flex items-center gap-2.5 text-sm text-slate-400">
              <Clock className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>{settings?.support_hours || 'پشتیبانی ۲۴ ساعته، ۷ روز هفته'}</span>
            </div>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p>© ۱۴۰۵ {brand} ({settings?.brand_name_en || 'AbrinCloud'}) — تمامی حقوق محفوظ است.</p>
          <p className="ltr font-mono text-slate-500">unlimited313.site</p>
        </div>
      </div>
    </footer>
  );
}
