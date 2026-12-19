# شب‌ران — SHAB-RUN 🏎️

بازی مسابقه‌ای شبانه با ماشین‌های ایرانی — ساخته‌شده توسط **SIMORGH STUDIO**

![Simorgh](web/assets/logo.png)

## ویژگی‌ها

- 🏁 **۶ ماشین ایرانی** با مدل‌سازی پارامتریک: پراید ۱۱۱، پارس، سمند، دنا پلاس، پراید وانت، هایما S۷
- 🌧️ **آب‌وهوای پویا**: باران، جاده خیس، بازتاب نئون، مه شبانه
- ✨ **گرافیک**: PBR + Clearcoat، HDR، Bloom، FXAA، تون‌مپینگ ACES، خطوط سرعت
- 🎮 **گیم‌پلی**: مسابقه ۳ دوره‌ای با ۳ حریف AI، زمان‌سنج، دریفت با امتیاز، تایم‌آب‌هوای شبانه
- 🗺️ **پیست شهری**: ساختمان‌های نئونی فارسی، برج سیمرغ در مرکز پیست، کوه‌های پس‌زمینه
- 📱 **کنترل لمسی** + کیبورد، HUD فارسی، مینی‌مپ، صدای موتور کاملاً پروسیجرال (WebAudio)

## اجرای محلی

```bash
npm install
npm run build          # بیلد وب‌باندل
npm run serve          # http://localhost:8080
```

یا فقط سرور استاتیک روی پوشه `web/`:

```bash
python3 -m http.server 8080 --directory web
```

## ساخت APK

APK روی **GitHub Actions** ساخته می‌شود (بدون نیاز به Android Studio):

1. تغییرات در `web/**` یا `android/**` را push کنید
2. ورک‌فلوی `Build APK` اجرا می‌شود
3. فایل `releases/SHAB-RUN.apk` در همان ریپو کامیت می‌شود

اجرای دستی: `gh workflow run "Build APK"` سپس دریافت فایل از شاخه `releases/`.

ساخت محلی (نیازمند Android SDK + JDK):

```bash
bash scripts/build-apk.sh
```

## ساختار پروژه

```
web/src/
  main.js      — حلقه بازی، حالات، دوربین
  track.js     — پیست: جاده، دیوار، ساختمان، نئون، برج سیمرغ
  car.js       — مدل‌سازی پارامتریک ماشین‌های ایرانی
  physics.js   — فیزیک آرکید + رانندگان AI
  textures.js  — تکسچرهای پروسیجرال (آسفالت، نئون، آسمان)
  fx.js        — Bloom/FXAA، باران، ذرات، خطوط سرعت
  audio.js     — صدای موتور/ترمز/باران (WebAudio بدون فایل)
  ui.js        — منوها، HUD، کنترل لمسی، مینی‌مپ
android/       — پوسته WebView (Java خام، بدون وابستگی)
scripts/       — build-apk.sh + تست‌های smoke
```

## تست

```bash
node scripts/smoke.js   # هندسه پیست، مدل ماشین‌ها، فیزیک، AI
```

© ۲۰۲۶ سیمرغ استودیو — Simorgh Studio
