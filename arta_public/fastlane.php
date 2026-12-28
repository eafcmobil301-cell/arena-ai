<?php
declare(strict_types=1);

/**
 * Simorgh's deterministic low-latency lane.
 *
 * Only short, unambiguous requests are answered here.  Nothing is sent to an
 * external model and no Agent work is simulated: the response is computed on
 * this server and stored as a completed Job in the same conversation.
 */

function simorgh_fast_text(string $value): string
{
    $value = str_replace(["\u{200c}", "\u{200f}", "\u{200e}", 'ي', 'ك', 'ۀ'], [' ', ' ', ' ', 'ی', 'ک', 'ه'], $value);
    $value = preg_replace('/[\x{064B}-\x{065F}\x{0670}]/u', '', $value) ?? $value;
    $value = preg_replace('/[^\p{L}\p{N}\s+\-*\/().?]+/u', ' ', $value) ?? $value;
    $value = preg_replace('/\s+/u', ' ', trim($value)) ?? trim($value);
    return function_exists('mb_strtolower') ? mb_strtolower($value, 'UTF-8') : strtolower($value);
}

function simorgh_fast_digits(string $value): string
{
    return strtr($value, [
        '0' => '۰', '1' => '۱', '2' => '۲', '3' => '۳', '4' => '۴',
        '5' => '۵', '6' => '۶', '7' => '۷', '8' => '۸', '9' => '۹',
    ]);
}

function simorgh_fast_ascii_digits(string $value): string
{
    return strtr($value, [
        '۰' => '0', '۱' => '1', '۲' => '2', '۳' => '3', '۴' => '4',
        '۵' => '5', '۶' => '6', '۷' => '7', '۸' => '8', '۹' => '9',
        '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
        '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
    ]);
}

function simorgh_fast_option_lines(): string
{
    return implode("\n", [
        '• گفت‌وگو، نوشتن، ترجمه و خلاصه‌سازی',
        '• پژوهش وب و گردآوری منابع',
        '• ساخت تصویر، لوگو، ویدیو، صدا و موسیقی',
        '• برنامه‌نویسی، اجرای کد و ساخت پروژه',
        '• ساخت اپلیکیشن با پیش‌نمایش و خروجی ZIP',
        '• تحلیل داده، Excel، PDF، Word و PowerPoint',
        '• ویرایش ویدیو، زیرنویس و خروجی شبکه‌های اجتماعی',
    ]);
}

function simorgh_fast_activity(string $kind): array
{
    $now = gmdate('Y-m-d\TH:i:s\Z');
    return [
        'id' => bin2hex(random_bytes(8)),
        'type' => 'local',
        'action' => $kind,
        'title' => 'پاسخ مستقیم سیمرغ',
        'message' => 'بدون صف و بدون تماس با سرویس بیرونی، روی همین سرور انجام شد.',
        'status' => 'completed',
        'started_at' => $now,
        'completed_at' => $now,
    ];
}

final class SimorghFastMathParser
{
    private int $position = 0;

    public function __construct(private string $expression)
    {
    }

    public function parse(): float
    {
        $value = $this->expression();
        $this->spaces();
        if ($this->position !== strlen($this->expression)) {
            throw new InvalidArgumentException('unexpected token');
        }
        if (!is_finite($value)) {
            throw new InvalidArgumentException('non-finite result');
        }
        return $value;
    }

    private function spaces(): void
    {
        while ($this->position < strlen($this->expression) && ctype_space($this->expression[$this->position])) {
            $this->position++;
        }
    }

    private function expression(): float
    {
        $value = $this->term();
        while (true) {
            $this->spaces();
            $char = $this->expression[$this->position] ?? '';
            if ($char !== '+' && $char !== '-') {
                return $value;
            }
            $this->position++;
            $right = $this->term();
            $value = $char === '+' ? $value + $right : $value - $right;
        }
    }

    private function term(): float
    {
        $value = $this->factor();
        while (true) {
            $this->spaces();
            $char = $this->expression[$this->position] ?? '';
            if ($char !== '*' && $char !== '/') {
                return $value;
            }
            $this->position++;
            $right = $this->factor();
            if ($char === '/' && abs($right) < 1.0e-15) {
                throw new InvalidArgumentException('division by zero');
            }
            $value = $char === '*' ? $value * $right : $value / $right;
        }
    }

    private function factor(): float
    {
        $this->spaces();
        $char = $this->expression[$this->position] ?? '';
        if ($char === '+' || $char === '-') {
            $this->position++;
            $value = $this->factor();
            return $char === '-' ? -$value : $value;
        }
        if ($char === '(') {
            $this->position++;
            $value = $this->expression();
            $this->spaces();
            if (($this->expression[$this->position] ?? '') !== ')') {
                throw new InvalidArgumentException('missing parenthesis');
            }
            $this->position++;
            return $value;
        }
        if (!preg_match('/\G(?:\d+(?:\.\d+)?|\.\d+)/A', $this->expression, $matches, 0, $this->position)) {
            throw new InvalidArgumentException('number expected');
        }
        $this->position += strlen($matches[0]);
        return (float) $matches[0];
    }
}

function simorgh_fast_math(string $content): ?array
{
    $candidate = trim(simorgh_fast_ascii_digits($content));
    $candidate = str_replace(["\u{200c}", "\u{200f}", "\u{200e}"], ' ', $candidate);
    $candidate = str_replace(['×', 'x', 'X', '÷', '،', ',', '＝', '='], ['*', '*', '*', '/', '', '', '', ''], $candidate);
    $candidate = preg_replace('/^(?:لطفا\s+)?(?:محاسبه(?:\s+کن)?|حساب\s*کن|حاصل|چقدر\s*(?:می\s*)?شود|چند\s*(?:می\s*)?شود|what\s+is|calculate|compute|how\s+much\s+is)\s*/iu', '', $candidate) ?? $candidate;
    $candidate = preg_replace('/(?:ضرب\s*در|ضربدر)/u', '*', $candidate) ?? $candidate;
    $candidate = preg_replace('/(?:تقسیم\s*بر|تقسیم)/u', '/', $candidate) ?? $candidate;
    $candidate = preg_replace('/(?:به\s*علاوه|بعلاوه|به\s*اضافه)/u', '+', $candidate) ?? $candidate;
    $candidate = preg_replace('/(?:منهای|منها)/u', '-', $candidate) ?? $candidate;
    $candidate = preg_replace('/[؟?]+$/u', '', $candidate) ?? $candidate;
    $candidate = preg_replace('/(?:\s*(?:برابر\s*(?:است|می\s*شود|میشه)?|می\s*شود|میشه|چند|چقدر))+\s*$/iu', '', $candidate) ?? $candidate;
    $candidate = preg_replace('/[؟?]+$/u', '', $candidate) ?? $candidate;
    $candidate = trim($candidate);
    if ($candidate === '' || strlen($candidate) > 100 || !preg_match('/\d/', $candidate) || !preg_match('/[+\-*\/]/', $candidate)) {
        return null;
    }
    if (!preg_match('/^[0-9+\-*\/().\s]+$/', $candidate)) {
        return null;
    }
    try {
        $value = (new SimorghFastMathParser($candidate))->parse();
    } catch (Throwable $error) {
        return null;
    }
    $rounded = round($value, 10);
    $plain = rtrim(rtrim(number_format($rounded, 10, '.', ''), '0'), '.');
    if ($plain === '' || $plain === '-0') {
        $plain = '0';
    }
    return [
        'kind' => 'math',
        'answer' => simorgh_fast_digits($candidate) . ' = ' . simorgh_fast_digits($plain),
        'activity' => simorgh_fast_activity('math'),
    ];
}

function simorgh_fast_answer(string $content): ?array
{
    $original = trim($content);
    if ($original === '' || strlen($original) > 500) {
        return null;
    }
    $math = simorgh_fast_math($original);
    if ($math !== null) {
        return $math;
    }
    $text = simorgh_fast_text($original);
    $compact = str_replace(' ', '', $text);
    if ($text === '' || (function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : strlen($text)) > 180) {
        return null;
    }

    $greetings = [
        'سلام', 'سلام علیکم', 'سلامعلیکم', 'درود', 'درود بر تو', 'وقت بخیر', 'صبح بخیر',
        'عصر بخیر', 'شب بخیر', 'hello', 'hi', 'hey', 'good morning', 'good evening',
    ];
    if (in_array($text, $greetings, true) || in_array($compact, ['سلامعلیکم', 'hello', 'hi', 'hey'], true)) {
        return [
            'kind' => 'greeting',
            'answer' => 'سلام! من سیمرغم. چطور می‌تونم کمکت کنم؟',
            'activity' => simorgh_fast_activity('greeting'),
        ];
    }

    $wellbeing = '(?:چطور(?:ی|ید)?|چطوری|خوبی|خوبین|چطوره|حالت(?:ون)? (?:چطوره|چطوری|خوبه)|how are you|how are you doing|how is it going)';
    $greetingPrefix = '(?:(?:سلام|سلام علیکم|درود|وقت بخیر|hello|hi|hey)\s+)?';
    if (preg_match('/^' . $greetingPrefix . $wellbeing . '$/u', $text)) {
        return [
            'kind' => 'wellbeing',
            'answer' => 'خوبم، ممنون! آماده‌ام برای گفت‌وگو، پاسخ سریع و انجام کار با ابزارها. تو چطوری؟',
            'activity' => simorgh_fast_activity('wellbeing'),
        ];
    }

    $intro = preg_match('/^(?:از\s+)?(?:خودت|خودتون|خودتو)(?:\s+رو)?\s*.{0,30}(?:بگو|بگین|معرفی|کی هستی|کیستی|چیستی|چی هستی|who are you|introduce yourself|about you)$/u', $text)
        || preg_match('/^(?:سیمرغ|تو)\s*.{0,28}(?:معرفی|کی هستی|کیستی|چیستی|چیه|چی هستی|who are you|introduce yourself|about you)$/u', $text)
        || preg_match('/^(?:معرفی(?: خود)?|درباره\s+خودت|about you|who are you|introduce yourself|کی هستی|کیستی|چیستی)$/u', $text);
    if ($intro) {
        return [
            'kind' => 'intro',
            'answer' => "من سیمرغم؛ دستیار هوشمند فارسی برای پاسخ، پژوهش و انجام کار با ابزارهای واقعی.\n\n" . simorgh_fast_option_lines() . "\n\nکافیه بگی چی لازم داری؛ اگر کاری به ابزار نیاز داشته باشه، مراحل واقعی اجرا و فایل خروجی رو همین‌جا نشون می‌دم.",
            'activity' => simorgh_fast_activity('intro'),
        ];
    }

    $options = preg_match('/^(?:راهنما|help|menu|options|tools|ابزارها|امکانات|قابلیت(?:ها|ات)?|گزینه(?:ها|‌ها)?|what can you do)$/u', $text)
        || preg_match('/^(?:چه\s*کار(?:هایی|ها|ی)?\s*(?:بلدی|می\s*(?:تونی|توانی)|می\s*کنم)|چکار\s*(?:بلدی|می\s*(?:تونی|توانی)|می\s*کنم)|چی\s*بلدی)$/u', $text)
        || preg_match('/^(?:چه|کدام|چیا)\s+(?:ابزار|ابزارها|ابزارهایی|امکانات|قابلیت|قابلیت‌ها|گزینه|گزینه‌ها)\s*(?:داری|دارید|هست|هستند|می\s*(?:تونی|توانی)|بلدی)?$/u', $text)
        || preg_match('/^(?:فهرست|لیست|همه|تمامی)\s+(?:گزینه|ابزار|قابلیت|امکانات)/u', $text);
    if ($options) {
        return [
            'kind' => 'options',
            'answer' => "گزینه‌های سیمرغ:\n" . simorgh_fast_option_lines() . "\n\nاز دکمهٔ «ابزارها» کنار کادر پیام هم می‌تونی مستقیماً یکی را انتخاب کنی.",
            'activity' => simorgh_fast_activity('options'),
        ];
    }
    return null;
}
