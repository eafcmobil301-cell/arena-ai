# ابرین (AbrinCloud) — پلتفرم فروش سرور مجازی (VPS)

پلتفرم اختصاصی فروش سرور مجازی آمریکا برای دامنه **`unlimited313.site`** با تمرکز ویژه بر سئو (`خرید vps`)، طراحی مدرن (با بهره‌گیری از کامپوننت‌های MIT کتابخانه [Magic UI](https://github.com/magicuidesign/magicui)، Tailwind CSS v4، Motion و فونت آفلاین Vazirmatn)، و **تفکیک کامل محیط سایت اصلی و پنل مدیریت (`/admin`)**.

## ساختار پروژه
- `site/` — اپلیکیشن سایت اصلی (صفحات سئو، ورود/ثبت‌نام با گوگل، پنل کاربری با منوی همبرگری) ← بیلد در `deploy/public_html/`
- `admin-app/` — اپلیکیشن کاملاً مجزای پنل مدیریت (`noindex`) ← بیلد در `deploy/public_html/admin/`
- `php-backend/` — بک‌اند کامل **PHP 8.1+ خالص بدون نیاز به دیتابیس (ذخیره‌سازی اتمیک JSON قفل‌شده با `flock` داخل `_storage/`، بدون MySQL/SQLite)** + رندر سمت سرور سئو (`index.php`) برای هاست اشتراکی cPanel
- `preview-server/` — سرور پیش‌نمایش زنده Node.js 22 (`node:sqlite` + Express) با همان قرارداد API و SSR
- `scripts/build-deploy.mjs` — اسکریپت ساخت هر دو بیلد و تولید فایل آماده آپلود `deploy/unlimited313-cpanel-deploy.zip`
- `DEPLOY-GUIDE-FA.md` — راهنمای کامل گام‌به‌گام نصب روی cPanel

## دستورات
```bash
npm run package   # بیلد سایت اصلی + پنل مدیریت + ساخت بسته zip آماده cPanel
npm run preview   # اجرای سرور پیش‌نمایش زنده روی پورت 3000
```
