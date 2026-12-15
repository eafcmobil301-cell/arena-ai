# CIRCE — Cinematic Lyric Edit · موتور تدوین سینمایی با AI

یک ریل عمودی ۹:۱۶ (1080×1920، 30fps) به سبک «ویرایش غنایی / لیریک ادیت» وینتیج که با یک
خط فرمان از روی کد رندر می‌شود — همان سبک ریلی که فرستادید: بک‌گراند سینمایی با زوم آرام
(Ken Burns)، تایپوگرافی سینمایی با انیمیشن اسلم / تراکینگ / محو، خط زیر متن با قلم‌مو،
دانه‌ی فیلم ۳۵ میلی‌متری، خش‌های نگاتیو، گرد و غبار، نشتی نور (Light Leak) و گلیچ RGB روی کات‌ها.

- خروجی نهایی: `out/circe_reel.mp4` (۱۱.۴ ثانیه، حدود ۱۵ مگابایت)
- پوسترها: `out/poster_1..4.png`

## چطور مثل ریل مرجع کار می‌کند؟

| المان ریل مرجع | پیاده‌سازی در این پروژه |
|---|---|
| صحنه‌های سینمایی با حرکت دوربین آرام | ۴ بک‌گراند تولیدشده با AI + زوم/پن Ken Burns در `Scene` |
| تایپوگرافی غنایی | Playfair Display (ایتالیک متغیر) + Barlow Condensed + Cormorant Garamond |
| انیمیشن متن | `slam` (کوبش با اسکیل + سایهٔ سرعت)، `rise` (برآمدن از بلور)، `track` (بازشدن فاصلهٔ حروف)، `punch` / `blur` برای خروج |
| خط قرمز قلم‌مویی زیر کلمات | `brush_underline` — ماسک نوک‌قلم‌مو که هم‌زمان با متن «کشیده» می‌شود |
| حس فیلم آنالوگ | گرین نیم‌رزولوشن خوشه‌ای، فلکر نوردهی، خش عمودی، گرد و غبار، خط‌خطی مو، RGB Split |
| کات‌های ریتمیک | فلاش سفید + نشتی نور نارنجی در هر کات |

## اجرا

```bash
pip install pillow numpy imageio-ffmpeg
cd motion-edit

python3 render.py                      # رندر کامل → out/circe_reel.mp4
python3 render.py --poster             # رندر + ۴ پوستر PNG
python3 render.py --preview 1.7,4.1    # فریم استاتیک در لحظه‌های دلخواه (بدون رندر کامل)
python3 render.py --from 5.4 --to 8.1  # فقط یک بازه را رندر کن
python3 render.py --crf 19             # کیفیت بالاتر/حجم کمتر
```

رندر کامل روی CPU حدود ۹۰ ثانیه طول می‌کشد (۳۴۲ فریم). خروجی H.264 با `faststart` است
و مستقیم قابل آپلود در ریلز/شورتز.

## ساختار متن و صحنه‌ها

همه‌چیز در تابع `build()` داخل `render.py` است — برای ساخت یک ادیت جدید فقط همین را عوض کنید:

```python
Scene("velvet", ".../bg_velvet.png", 0.0, 2.7, zoom=(1.0, 1.14), grade=dict(...))
Line("ARE NOT", 1.04, 2.72, y=1000, size=214, font="playfair", weight=800,
     enter="slam", exit="punch", underline=True)
```

- `start`, `end`: زمان ورود/خروج (ثانیه)
- `y`: مرکز عمودی، `x`: مرکز افقی (پیش‌فرض وسط)
- `font`: `playfair` / `playfair-italic` / `cormorant` / `cormorant-italic` / `barlow-*` / `vazir`
- `enter` / `exit`: نوع انیمیشن؛ `weight` برای فونت‌های متغیر
- طول متن بلندتر از ۹۳۰ پیکسل باشد خودکار کوچک می‌شود (fit خودکار)

### متن فعلی ریل

1. **Some love stories / ARE NOT** — پرده‌ی مخمل قرمز
2. **they simply / misbehave.** — دو عاشق زیر باران
3. **and when the world told them to stop, / they danced / anyway.** — گلبرگ‌های خشک
4. **— and the world / called it a / masterpiece.** — تابلوی باروک + امضای `— CIRCE`

## فارسی / متن راست‌به‌چپ

فونت `Vazirmatn` از قبل در `fonts/` است. برای متن فارسی، `arabic_reshaper` و
`python-bidi` را نصب کنید و متن را قبل از دادن به `Line()` این‌طور آماده کنید:

```python
import arabic_reshaper
from bidi.algorithm import get_display
fa = get_display(arabic_reshaper.reshape("عشق هرگز نمی‌بازد"))
Line(fa, 1.0, 2.6, y=1000, size=120, font="vazir", enter="slam")
```

## عکس‌های خودتان

هر عکس ۹:۱۶ یا افقی را می‌توانید جای `bg_*.png` بگذارید؛ `Scene` خودش آن را
برش و به 1080×1920 تطبیق می‌دهد. برای لحظه‌های ویدیویی واقعی هم کافی است همان
روش را با فریم‌های ویدیو (ffmpeg → تصاویر) تکرار کنید.

## پوشه‌ها

```
motion-edit/
├─ render.py                  موتور رندر (Pillow + numpy → ffmpeg)
├─ fonts/                     فونت‌های OFL: Playfair Display, Barlow Condensed,
│                             Cormorant Garamond, Vazirmatn
├─ assets/build/              بک‌گراندهای ۹:۱۶ تولیدشده با AI
└─ out/                       خروجی‌ها (در گیت نیست)
```

## پیش‌نمایش زنده در مرورگر

```bash
python3 motion-edit/serve.py 8080
```

یک وب‌سرور کوچک با پشتیبانی از HTTP Range (برای جلو رفتن در ویدیو) روی پورت ۸۰۸۰ بالا
می‌آید و صفحه‌ی `motion-edit/out/index.html` را سرو می‌کند: پلیر عمودی ۹:۱۶، دکمه‌ی
دانلود MP4 و گالری پوسترها.
