# SKYY RIDER — جنگنده سواری افقی

بازی شبیه‌ساز سوار شدن بر جنگنده (Fighter Jet Riding Simulator)، منظره‌ی جانب‌به‌جانب (افقی)،
با گرافیک بسیار بالا بر پایه **Three.js / WebGL**. مخصوص دسکتاپ و موبایل.

## امکانات

- **گرافیک بسیار بالا**: دریای پویا با shader امواج، کف دریا، انعکاس و جلوه‌ی نور،
  آسمان پویا با آفتاب و تحولات جوّی (atmospheric)، خروجی نورخورشید، و افکت‌های بولا (Bloom) در کیفیت‌های بالا
- **جنگنده دقیق سه‌بعدی**: مدل تفصیلی (کانوپی شیشه‌ای، بال‌ها، دو موتور با گلوله‌های درخشان،
  موشک‌های زیر بال) با چرخش و لت (banking/roll) طبیعی، اگزوزهای پویا و غبار پشت جنگنده
- **گسترش افقی**: روی دریای بی‌کران، جزایر با درخت نارگیل، ابرهای پویا،
  جنگنده‌های دشمن، موشک‌های رهگیری‌شونده، و انفجارهای پویای ذره‌ای
- **HUD**: سرعت، ارتفاع، سلامت، تعداد موشک، منهارجست بوست، علائم هدف‌گیری و چشم‌اندازی
- **همه حالت‌های گرافیکی**: **خیلی بالا / بالا / عادی / پایین / خودکار** — قابل انتخاب از منوی شروع
  (حالت خودکار بر اساس FPS دستگاه، کیفیت مناسب را انتخاب می‌کند)
- **کنترل لمسی برای گوشی**: کشیدن صفحه برای هدایت، دکمه‌های شلیک، بوست و توقف
- **کنترل کیبورد**: ← → لت/چرخش، ↑↓ بالا/پایین، Space شلیک، شست بوست

## اجرای بازی

```bash
cd game
npm install
npm run dev      # سرور لایو برای توسعه
# یا
npm run build    # تولید نسخه نهایی (خروجی در game/dist)
npm run preview  # پیش‌نمایش نسخه تولیدشده
```

سپس در مرورگر باز کنید. روی موبایل هم مستقیم باز می‌شود و کنترل لمسی فعال است.

## ساختار

- `index.html` — صفحه اصلی + HUD + دکمه‌های لمسی
- `src/game.js` — موتور بازی (صحنه، shaderها، سیستم‌های ذره‌ای، دشمنان، کنترل‌ها، کیفیت گرافیکی)
- `src/style.css` — استایل HUD و رابط کاربری
- `vite.config.js` — تنظیمات سرور (اجازه‌ی host preview)

## خروجی APK (نسخه موبایل)

بازی روی هر گوشی آندرویدی قابل نصب است. برای ساخت خروجی APK، یک **GitHub Actions workflow** آماده شده:

- فایل workflow: `.github/workflows/build-apk.yml`
- هر kali بر روی དབང་བསྐུར་ (`workflow_dispatch`) یا push به สาขา اجرای شود، APK را compile و به عنوان
  artifact با نام `skyy-rider-debug.apk` منتشر می‌کند.

**راه‌ها برای دریافت APK:**

1. از صفحه run (لینک `https://github.com/eafcmobil301-cell/arena-ai/actions`) artifact را دانلود کنید.
1.5. **لینک مستقیم پایدار (از GitHub):**
   ```
   https://api.github.com/repos/eafcmobil301-cell/arena-ai/actions/artifacts/18017871239/zip
   ```
   (zip که داخلش `skyy-rider-debug.apk` هست؛ آدرس api.github.com پایدار است و همیشه redirect نو و sign می‌گیرد.)

2. از کلیپ‌نیر با gh:
   ```bash
   gh run list --workflow build-apk.yml          # latest run id پیدا کنید
   gh run download <run-id> --name skyy-rider-debug.apk
   ```
3. ساخت دستی (اگر محیط آندروید کامل دارید):
   ```bash
   cd game
   npm install && npm run build
   npx cap add android && npx cap sync android
   cd android && ./gradlew assembleDebug   # خروجی: app/build/outputs/apk/debug/app-debug.apk
   ```

> نکته: این sandbox نمی‌تواند خود artifact را دانلود کند (hostهای Storage artifact مسدود هستند) و توکن
> workflow هم فقط خواندن دارد، اما workflow به‌طور خودکار APK می‌سازد و روی GitHub قابل دانلود است.

### لینک دانلود مستقیم از gofile.io

APKهای ساخته شدهอัตโนมัติ به gofile.io آپلود می‌شوند:

- **صفحه دانلود:** https://gofile.io/d/9iaNSuTZ
- **لینک مستقیم:** https://gofile.io/d/9iaNSuTZ.download

> نکته: فایلهای gofile به‌صورت موقت نگهداری می‌شوند (معمولاً چندین روز تا چند هفته).
