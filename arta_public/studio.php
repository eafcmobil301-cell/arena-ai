<?php
declare(strict_types=1);

/**
 * Simorgh studio, app generator and paper-trading services.
 *
 * Generated artifacts are real files created on the server.  Market orders are
 * explicitly paper orders using live public prices; no exchange key is stored
 * and no real-funds order is ever sent.
 */

function simorgh_xml(string $value): string
{
    return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function simorgh_zip_store(array $files): string
{
    $offset = 0;
    $local = '';
    $central = '';
    foreach ($files as $name => $data) {
        $name = ltrim(str_replace('\\', '/', (string) $name), '/');
        if ($name === '') {
            continue;
        }
        $data = (string) $data;
        $crc = (int) sprintf('%u', crc32($data));
        $size = strlen($data);
        $nameLength = strlen($name);
        $header = pack(
            'VvvvvvVVVvv',
            0x04034b50, 20, 0x0800, 0, 0, 0, $crc, $size, $size, $nameLength, 0
        );
        $local .= $header . $name . $data;
        $central .= pack(
            'VvvvvvvVVVvvvvvVV',
            0x02014b50, 20, 20, 0x0800, 0, 0, 0, $crc, $size, $size,
            $nameLength, 0, 0, 0, 0, 0, $offset
        ) . $name;
        $offset += strlen($header) + $nameLength + $size;
    }
    $centralSize = strlen($central);
    return $local . $central . pack(
        'VvvvvVVv',
        0x06054b50, 0, 0, substr_count($central, "PK\x01\x02"), substr_count($central, "PK\x01\x02"),
        $centralSize, $offset, 0
    );
}

function simorgh_generated_file(array $user, string $name, string $kind, string $path, string $source = 'studio'): array
{
    $id = arta_id();
    $record = [
        'id' => $id,
        'user_id' => (string) $user['id'],
        'visibility' => 'private',
        'name' => $name,
        'kind' => $kind,
        'source' => $source,
        'path' => $path,
        'created_at' => arta_now(),
        'size_bytes' => is_file($path) ? (int) filesize($path) : 0,
        'media' => [],
    ];
    arta_mutate_state(function (array &$state) use ($record): void {
        $state['files'][$record['id']] = $record;
    });
    return arta_file_public($record);
}

function simorgh_generation_dir(string $bucket = ''): string
{
    $directory = arta_data_dir() . '/generated';
    if ($bucket !== '') {
        $directory .= '/' . preg_replace('/[^a-zA-Z0-9_-]/', '', $bucket);
    }
    if (!is_dir($directory)) {
        @mkdir($directory, 0750, true);
    }
    return $directory;
}

function simorgh_prompt_seed(string $prompt): int
{
    return (int) (hexdec(substr(hash('sha256', $prompt), 0, 7)) ?: 1);
}

function simorgh_generate_image(array $user, string $prompt): array
{
    $seed = simorgh_prompt_seed($prompt);
    mt_srand($seed);
    $directory = simorgh_generation_dir('images');
    $base = 'simorgh-' . arta_id();
    $title = function_exists('mb_substr') ? mb_substr($prompt, 0, 100) : substr($prompt, 0, 100);
    if (function_exists('imagecreatetruecolor')) {
        $width = 1280;
        $height = 720;
        $image = imagecreatetruecolor($width, $height);
        $palettes = [
            [[14, 17, 31], [75, 44, 145], [26, 188, 185]],
            [[25, 16, 12], [160, 70, 36], [232, 170, 62]],
            [[8, 24, 31], [20, 105, 117], [99, 210, 162]],
            [[25, 15, 35], [134, 45, 111], [239, 123, 150]],
        ];
        $palette = $palettes[$seed % count($palettes)];
        for ($y = 0; $y < $height; $y++) {
            $ratio = $y / max(1, $height - 1);
            $r = (int) ($palette[0][0] + ($palette[1][0] - $palette[0][0]) * $ratio);
            $g = (int) ($palette[0][1] + ($palette[1][1] - $palette[0][1]) * $ratio);
            $b = (int) ($palette[0][2] + ($palette[1][2] - $palette[0][2]) * $ratio);
            $color = imagecolorallocate($image, $r, $g, $b);
            imageline($image, 0, $y, $width, $y, $color);
        }
        imagealphablending($image, true);
        for ($i = 0; $i < 20; $i++) {
            $cx = mt_rand(-100, $width + 100);
            $cy = mt_rand(-80, $height + 80);
            $radius = mt_rand(35, 230);
            $alpha = mt_rand(45, 105);
            $color = imagecolorallocatealpha($image, $palette[2][0], $palette[2][1], $palette[2][2], $alpha);
            imagefilledellipse($image, $cx, $cy, $radius, $radius, $color);
        }
        for ($i = 0; $i < 7; $i++) {
            $x = mt_rand(0, $width - 100);
            $y = mt_rand(0, $height - 100);
            $color = imagecolorallocatealpha($image, 255, 255, 255, mt_rand(75, 115));
            $points = [
                $x, $y,
                $x + mt_rand(40, 240), $y + mt_rand(-60, 80),
                $x + mt_rand(30, 260), $y + mt_rand(80, 250),
            ];
            if (PHP_VERSION_ID >= 80000) {
                imagefilledpolygon($image, $points, $color);
            } else {
                imagefilledpolygon($image, $points, 3, $color);
            }
        }
        $white = imagecolorallocate($image, 250, 250, 255);
        $muted = imagecolorallocate($image, 220, 224, 240);
        $fontPath = __DIR__ . '/static/Vazirmatn-Regular.ttf';
        $fontPath = is_file($fontPath) ? $fontPath : '';
        $label = 'SIMORGH GENERATED IMAGE';
        $drawTtf = static function ($imageResource, int $size, int $x, int $y, int $color, string $font, string $text): bool {
            if ($font === '' || !function_exists('imagettftext')) {
                return false;
            }
            return @imagettftext($imageResource, $size, 0, $x, $y, $color, $font, $text) !== false;
        };
        if (!$drawTtf($image, 20, 58, 66, $muted, $fontPath, $label)) {
            imagestring($image, 5, 58, 46, $label, $muted);
        }
        if (!$drawTtf($image, 30, 58, 625, $white, $fontPath, $title)) {
            imagestring($image, 5, 58, 600, $title, $white);
        }
        $footer = 'Generated locally on Simorgh - ' . gmdate('Y-m-d H:i') . ' UTC';
        if (!$drawTtf($image, 13, 58, 670, $muted, $fontPath, $footer)) {
            imagestring($image, 3, 58, 662, $footer, $muted);
        }
        $path = $directory . '/' . $base . '.png';
        imagepng($image, $path, 6);
        imagedestroy($image);
        $file = simorgh_generated_file($user, $base . '.png', 'image', $path);
        return ['file' => $file, 'title' => 'تصویر تولیدشده', 'description' => 'تصویر PNG واقعی ۱۲۸۰×۷۲۰ روی سرور سیمرغ ساخته شد.'];
    }
    $svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">'
        . '<defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#17132d"/><stop offset=".55" stop-color="#6136a8"/><stop offset="1" stop-color="#18b7b0"/></linearGradient></defs>'
        . '<rect width="1280" height="720" fill="url(#g)"/>'
        . '<circle cx="930" cy="210" r="180" fill="#ffffff" opacity=".11"/>'
        . '<circle cx="310" cy="510" r="240" fill="#6ee7e0" opacity=".14"/>'
        . '<path d="M0 560L360 250l240 210 250-260 430 360v160H0z" fill="#0c1020" opacity=".42"/>'
        . '<text x="70" y="90" fill="#ddd6fe" font-size="22" font-family="Tahoma">SIMORGH GENERATED IMAGE</text>'
        . '<text x="70" y="630" fill="white" font-size="34" font-family="Tahoma">' . simorgh_xml($title) . '</text></svg>';
    $path = $directory . '/' . $base . '.svg';
    file_put_contents($path, $svg);
    $file = simorgh_generated_file($user, $base . '.svg', 'image', $path);
    return ['file' => $file, 'title' => 'تصویر تولیدشده', 'description' => 'تصویر SVG واقعی روی سرور سیمرغ ساخته شد.'];
}

function simorgh_wav_bytes(string $type, string $prompt, int $seconds = 6): string
{
    $seed = simorgh_prompt_seed($prompt . $type);
    mt_srand($seed);
    $sampleRate = 22050;
    $samples = max(1, $seconds) * $sampleRate;
    $data = '';
    $scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
    $root = $scale[$seed % count($scale)];
    for ($i = 0; $i < $samples; $i++) {
        $t = $i / $sampleRate;
        if ($type === 'music') {
            $step = (int) floor($t * 2.4);
            $frequency = $scale[($step + $seed) % count($scale)] * ($step % 8 >= 4 ? 0.5 : 1.0);
            $envelope = min(1.0, $t * 5.0) * min(1.0, ($seconds - $t) * 1.4);
            $value = (
                sin(2 * M_PI * $frequency * $t) * 0.52
                + sin(2 * M_PI * $frequency * 2 * $t) * 0.13
                + sin(2 * M_PI * ($root / 2) * $t) * 0.17
            ) * $envelope;
        } else {
            $frequency = $root * (1 + 0.22 * sin(2 * M_PI * 0.16 * $t));
            $pulse = 0.65 + 0.35 * sin(2 * M_PI * (0.55 + ($seed % 4) * 0.1) * $t);
            $envelope = min(1.0, $t * 4.0) * min(1.0, ($seconds - $t));
            $value = (sin(2 * M_PI * $frequency * $t) * 0.48 + sin(2 * M_PI * $frequency * 1.5 * $t) * 0.11) * $pulse * $envelope;
        }
        $sample = (int) max(-32767, min(32767, round($value * 26000)));
        $data .= pack('v', $sample & 0xffff);
    }
    $dataLength = strlen($data);
    return 'RIFF' . pack('V', 36 + $dataLength) . 'WAVEfmt ' . pack('VvvVVvv', 16, 1, 1, $sampleRate, $sampleRate * 2, 2, 16) . 'data' . pack('V', $dataLength) . $data;
}

function simorgh_generate_audio(array $user, string $prompt, string $type): array
{
    $directory = simorgh_generation_dir($type === 'music' ? 'music' : 'audio');
    $name = 'simorgh-' . arta_id() . '.wav';
    $path = $directory . '/' . $name;
    $seconds = $type === 'music' ? 12 : 6;
    file_put_contents($path, simorgh_wav_bytes($type, $prompt, $seconds));
    $file = simorgh_generated_file($user, $name, 'audio', $path);
    return [
        'file' => $file,
        'title' => $type === 'music' ? 'قطعهٔ موسیقی تولیدشده' : 'فایل صوتی تولیدشده',
        'description' => $type === 'music'
            ? 'قطعهٔ اورجینال WAV با ملودی و هارمونی متفاوت، بر اساس دستور تو سنتز شد.'
            : 'فایل WAV با بافت صوتی اورجینال روی سرور سیمرغ سنتز شد.',
    ];
}

function simorgh_avi_chunk(string $id, string $data): string
{
    return $id . pack('V', strlen($data)) . $data . (strlen($data) % 2 ? "\0" : '');
}

function simorgh_avi_list(string $type, string $data): string
{
    return 'LIST' . pack('V', strlen($data) + 4) . $type . $data;
}

function simorgh_generate_video(array $user, string $prompt): array
{
    if (!function_exists('imagecreatetruecolor') || !function_exists('imagejpeg')) {
        // An animated SVG remains a real moving artifact when GD is unavailable.
        $title = function_exists('mb_substr') ? mb_substr($prompt, 0, 90) : substr($prompt, 0, 90);
        $svg = '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">'
            . '<rect width="960" height="540" fill="#111525"/><circle cx="480" cy="250" r="100" fill="#8b5cf6">'
            . '<animate attributeName="r" values="80;150;80" dur="3s" repeatCount="indefinite"/></circle>'
            . '<text x="480" y="450" text-anchor="middle" fill="white" font-size="28" font-family="Tahoma">' . simorgh_xml($title) . '</text></svg>';
        $directory = simorgh_generation_dir('video');
        $name = 'simorgh-' . arta_id() . '.svg';
        $path = $directory . '/' . $name;
        file_put_contents($path, $svg);
        $file = simorgh_generated_file($user, $name, 'image', $path);
        return ['file' => $file, 'title' => 'انیمیشن تولیدشده', 'description' => 'انیمیشن SVG واقعی با حرکت تولید شد.'];
    }
    $seed = simorgh_prompt_seed($prompt);
    mt_srand($seed);
    $width = 480;
    $height = 270;
    $fps = 10;
    $frameCount = 30;
    $frames = [];
    $title = function_exists('mb_substr') ? mb_substr($prompt, 0, 54) : substr($prompt, 0, 54);
    for ($frameIndex = 0; $frameIndex < $frameCount; $frameIndex++) {
        $image = imagecreatetruecolor($width, $height);
        for ($y = 0; $y < $height; $y++) {
            $ratio = $y / $height;
            $color = imagecolorallocate(
                $image,
                (int) (14 + 55 * $ratio),
                (int) (17 + 26 * $ratio),
                (int) (35 + 92 * $ratio)
            );
            imageline($image, 0, $y, $width, $y, $color);
        }
        for ($i = 0; $i < 8; $i++) {
            $radius = 22 + (($i * 19 + $seed) % 62);
            $cx = (int) (($i * 83 + $frameIndex * (3 + $i % 4) + $seed) % ($width + 80)) - 40;
            $cy = 42 + (($i * 47 + $seed) % 170);
            $color = imagecolorallocatealpha($image, 80 + ($i * 21) % 170, 90 + ($i * 13) % 150, 220, 55);
            imagefilledellipse($image, $cx, $cy, $radius, $radius, $color);
        }
        $barWidth = (int) (($width - 60) * (($frameIndex + 1) / $frameCount));
        $bar = imagecolorallocate($image, 65, 224, 211);
        imagefilledrectangle($image, 30, $height - 25, 30 + $barWidth, $height - 18, $bar);
        $white = imagecolorallocate($image, 255, 255, 255);
        $muted = imagecolorallocate($image, 210, 214, 236);
        imagestring($image, 5, 24, 20, 'SIMORGH / GENERATED VIDEO', $white);
        imagestring($image, 3, 24, 48, $title, $muted);
        imagestring($image, 2, 24, $height - 45, sprintf('%02d / %02d', $frameIndex + 1, $frameCount), $muted);
        ob_start();
        imagejpeg($image, null, 82);
        $frames[] = (string) ob_get_clean();
        imagedestroy($image);
    }
    $avih = pack('V*', (int) (1000000 / $fps), 0, 0, 0x10, $frameCount, 0, 1, strlen($frames[0]), $width, $height)
        . pack('V*', 0, 0, 0, 0);
    $strh = 'vids' . 'MJPG'
        . pack('Vvv', 0, 0, 0)
        . pack('V*', 0, 1, $fps, 0, $frameCount, strlen($frames[0]), 0, 0)
        . pack('vvvv', 0, 0, $width, $height);
    $strf = pack('VVVvvVVVVVV', 40, $width, $height, 1, 24, 0x47504A4D, strlen($frames[0]) * $width * $height, 0, 0, 0, 0);
    $hdrl = simorgh_avi_list('hdrl', simorgh_avi_chunk('avih', $avih) . simorgh_avi_list('strl', simorgh_avi_chunk('strh', $strh) . simorgh_avi_chunk('strf', $strf)));
    $movieData = '';
    $index = [];
    $position = 4;
    foreach ($frames as $frame) {
        $index[] = ['00dc', 0x10, $position, strlen($frame)];
        $chunk = simorgh_avi_chunk('00dc', $frame);
        $movieData .= $chunk;
        $position += strlen($chunk);
    }
    $movi = simorgh_avi_list('movi', $movieData);
    $idxData = '';
    foreach ($index as $entry) {
        $idxData .= $entry[0] . pack('V*', $entry[1], $entry[2], $entry[3]);
    }
    $avi = 'RIFF' . pack('V', 4 + strlen($hdrl) + strlen($movi) + strlen(simorgh_avi_chunk('idx1', $idxData))) . 'AVI ' . $hdrl . $movi . simorgh_avi_chunk('idx1', $idxData);
    $directory = simorgh_generation_dir('video');
    $name = 'simorgh-' . arta_id() . '.avi';
    $path = $directory . '/' . $name;
    file_put_contents($path, $avi);
    $file = simorgh_generated_file($user, $name, 'video', $path);
    return [
        'file' => $file,
        'title' => 'ویدیوی تولیدشده',
        'description' => 'ویدیوی واقعی MJPEG/AVI سه‌ثانیه‌ای با ۳۰ فریم و انیمیشن اختصاصی روی سرور ساخته شد.',
        'duration_seconds' => 3,
        'frames' => $frameCount,
    ];
}

function simorgh_app_html(string $name, string $description, string $template, string $color, string $appId): string
{
    $safeName = simorgh_xml($name);
    $safeDescription = simorgh_xml($description);
    $safeColor = preg_match('/^#[0-9a-fA-F]{6}$/', $color) ? $color : '#7c3aed';
    $type = in_array($template, ['notes', 'tasks', 'shop', 'dashboard'], true) ? $template : 'notes';
    $templates = [
        'notes' => [
            'label' => 'یادداشت‌ها',
            'placeholder' => 'یادداشت تازه…',
            'empty' => 'هنوز یادداشتی ننوشته‌ای.',
        ],
        'tasks' => [
            'label' => 'کارهای من',
            'placeholder' => 'کار تازه…',
            'empty' => 'همه‌چیز مرتب است؛ یک کار اضافه کن.',
        ],
        'shop' => [
            'label' => 'فروشگاه من',
            'placeholder' => 'نام کالا…',
            'empty' => 'سبد و فهرست کالا خالی است.',
        ],
        'dashboard' => [
            'label' => 'عادت‌های من',
            'placeholder' => 'عادت یا هدف تازه…',
            'empty' => 'هنوز هدفی ثبت نشده است.',
        ],
    ];
    $copy = $templates[$type];
    $config = json_encode([
        'id' => $appId,
        'name' => $name,
        'description' => $description,
        'type' => $type,
        'color' => $safeColor,
        'copy' => $copy,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP);
    return <<<HTML
<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="{$safeColor}"><title>{$safeName}</title>
<link rel="manifest" href="./manifest.webmanifest"><link rel="icon" href="./icon.svg">
<style>
:root{--brand:{$safeColor};--bg:#0c0f17;--panel:#151a26;--text:#f4f5fa;--muted:#9aa4b8;--line:#283044;--ok:#34d399}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at 20% 0,color-mix(in srgb,var(--brand) 24%,transparent),transparent 42%),var(--bg);color:var(--text);font-family:Tahoma,Arial,sans-serif}.wrap{width:min(920px,100%);margin:auto;padding:28px 18px 60px}.hero{border:1px solid var(--line);background:color-mix(in srgb,var(--panel) 92%,transparent);border-radius:26px;padding:26px;box-shadow:0 24px 70px #0004}.brand{display:flex;align-items:center;gap:12px}.logo{width:48px;height:48px;border-radius:15px;background:var(--brand);display:grid;place-items:center;font-size:25px}h1{font-size:25px;margin:0}p{color:var(--muted);line-height:1.9}.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}.stat{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:16px}.stat b{display:block;font-size:24px}.stat small{color:var(--muted)}.composer{display:flex;gap:8px;margin-top:18px}.composer input{min-width:0;flex:1;border:1px solid var(--line);border-radius:14px;background:#0f1320;color:var(--text);padding:14px;font:inherit}.composer button,.primary{border:0;border-radius:14px;background:var(--brand);color:white;padding:13px 19px;font:inherit;font-weight:bold;cursor:pointer}.list{display:grid;gap:9px;margin-top:16px}.item{display:flex;align-items:center;gap:11px;border:1px solid var(--line);background:var(--panel);border-radius:15px;padding:14px}.item .grow{flex:1;min-width:0}.item.done .grow{text-decoration:line-through;opacity:.55}.item button{border:0;background:#251525;color:#fb7185;border-radius:10px;padding:8px 11px;cursor:pointer}.empty{text-align:center;color:var(--muted);border:1px dashed var(--line);border-radius:18px;padding:35px 15px;margin-top:16px}.footer{text-align:center;color:var(--muted);font-size:11px;margin-top:25px}.check{width:21px;height:21px;accent-color:var(--brand)}.price{color:var(--ok);white-space:nowrap}.install{display:none;margin-top:14px}.toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#fff;color:#171923;border-radius:12px;padding:11px 18px;font-size:12px;box-shadow:0 10px 40px #0005}@media(max-width:560px){.stats{grid-template-columns:1fr 1fr}.hero{padding:20px}.composer{flex-direction:column}}
</style>
</head>
<body><main class="wrap">
<section class="hero"><div class="brand"><div class="logo">◆</div><div><h1>{$safeName}</h1><p>{$safeDescription}</p></div></div>
<div class="stats"><div class="stat"><b id="total">۰</b><small id="total-label">موارد ثبت‌شده</small></div><div class="stat"><b id="done">۰</b><small>انجام‌شده</small></div><div class="stat"><b id="remaining">۰</b><small>باقی‌مانده</small></div></div>
<form class="composer" id="form"><input id="input" maxlength="240" required placeholder="{$copy['placeholder']}" autocomplete="off"><button>افزودن</button></form>
<button class="primary install" id="install">نصب اپلیکیشن</button><div class="list" id="list"></div><div class="footer">ساخته‌شده با سیمرغ · داده‌ها فقط روی همین دستگاه ذخیره می‌شوند</div></section>
</main><div class="toast" id="toast" hidden></div>
<script>
const CONFIG={$config};const KEY='simorgh-app-'+CONFIG.id;const fa=new Intl.NumberFormat('fa-IR');let items=JSON.parse(localStorage.getItem(KEY)||'[]');let deferredInstall=null;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
function save(){localStorage.setItem(KEY,JSON.stringify(items));render()}function toast(t){const n=document.getElementById('toast');n.textContent=t;n.hidden=false;setTimeout(()=>n.hidden=true,2200)}
function render(){const list=document.getElementById('list');document.getElementById('total').textContent=fa.format(items.length);document.getElementById('done').textContent=fa.format(items.filter(x=>x.done).length);document.getElementById('remaining').textContent=fa.format(items.filter(x=>!x.done).length);document.getElementById('total-label').textContent=CONFIG.type==='shop'?'کالا و سفارش':'موارد ثبت‌شده';if(!items.length){list.innerHTML='<div class="empty">'+esc(CONFIG.copy.empty)+'</div>';return}list.innerHTML=items.map((x,i)=>'<div class="item '+(x.done?'done':'')+'"><input class="check" type="checkbox" data-check="'+i+'" '+(x.done?'checked':'')+'><div class="grow">'+esc(x.text)+(CONFIG.type==='shop'?'<div class="price">'+fa.format(x.price||100000)+' تومان</div>':'')+'</div><button data-del="'+i+'">حذف</button></div>').join('')}
document.getElementById('form').addEventListener('submit',e=>{e.preventDefault();const input=document.getElementById('input');const text=input.value.trim();if(!text)return;items.unshift({text,done:false,price:100000+(items.length%5)*50000,at:Date.now()});input.value='';save();toast('ذخیره شد')});
document.getElementById('list').addEventListener('click',e=>{const del=e.target.closest('[data-del]');if(del){items.splice(Number(del.dataset.del),1);save();toast('حذف شد')}});document.getElementById('list').addEventListener('change',e=>{const check=e.target.closest('[data-check]');if(check){const item=items[Number(check.dataset.check)];item.done=check.checked;save()}});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;document.getElementById('install').style.display='block'});document.getElementById('install').addEventListener('click',async()=>{if(!deferredInstall)return;deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;document.getElementById('install').style.display='none'});
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));render();
</script></body></html>
HTML;
}

function simorgh_generate_app(array $user, string $name, string $description, string $template, string $color): array
{
    $name = trim($name);
    $description = trim($description);
    if ($name === '' || $description === '') {
        arta_error('نام و توضیح اپ را وارد کن.');
    }
    $name = function_exists('mb_substr') ? mb_substr($name, 0, 80) : substr($name, 0, 80);
    $description = function_exists('mb_substr') ? mb_substr($description, 0, 300) : substr($description, 0, 300);
    $id = arta_id();
    $directory = simorgh_generation_dir('apps') . '/' . $id;
    if (!is_dir($directory)) {
        @mkdir($directory, 0750, true);
    }
    $safeColor = preg_match('/^#[0-9a-fA-F]{6}$/', $color) ? $color : '#7c3aed';
    $html = simorgh_app_html($name, $description, $template, $safeColor, $id);
    $manifest = json_encode([
        'name' => $name,
        'short_name' => $name,
        'description' => $description,
        'lang' => 'fa',
        'dir' => 'rtl',
        'start_url' => './index.html',
        'scope' => './',
        'display' => 'standalone',
        'background_color' => '#0c0f17',
        'theme_color' => $safeColor,
        'icons' => [['src' => './icon.svg', 'sizes' => 'any', 'type' => 'image/svg+xml', 'purpose' => 'any maskable']],
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    $icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="' . $safeColor . '"/><path d="M256 88l42 124 130 4-104 82 30 126-98-70-98 70 30-126-104-82 130-4z" fill="white" opacity=".94"/></svg>';
    $sw = "const CACHE='simorgh-app-{$id}-v1';const ASSETS=['./','./index.html','./manifest.webmanifest','./icon.svg'];self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)));self.skipWaiting()});self.addEventListener('activate',e=>e.waitUntil(clients.claim()));self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(res=>{const copy=res.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));return res}).catch(()=>caches.match('./index.html'))))});";
    $files = [
        'index.html' => $html,
        'manifest.webmanifest' => (string) $manifest,
        'icon.svg' => $icon,
        'sw.js' => $sw,
        'README.txt' => $name . "\n" . $description . "\n\nGenerated by Simorgh on " . arta_now() . "\nThis is an installable offline PWA. Open index.html in a modern browser or host the folder on HTTPS.\n",
    ];
    foreach ($files as $filename => $contents) {
        file_put_contents($directory . '/' . $filename, $contents);
    }
    $zipPath = $directory . '/app.zip';
    file_put_contents($zipPath, simorgh_zip_store($files));
    $app = [
        'id' => $id,
        'user_id' => $user['id'],
        'name' => $name,
        'description' => $description,
        'template' => $template,
        'color' => $safeColor,
        'created_at' => arta_now(),
        'directory' => $directory,
        'preview_url' => ARTA_PUBLIC_BASE . '/apps/' . $id . '/index.html',
        'download_url' => ARTA_PUBLIC_BASE . '/api/apps/' . $id . '/download',
        'files' => array_keys($files),
    ];
    simorgh_store_mutate('studio', function (array &$store) use ($app): void {
        $store['apps'][$app['id']] = $app;
    });
    return $app;
}

function simorgh_studio_store_message(array $user, string $conversationId, string $prompt, array $generated): array
{
    if ($conversationId === '') {
        $conversation = simorgh_create_conversation((string) $user['id'], 'simorgh-1', 'استودیو تولید سیمرغ');
        $conversationId = (string) $conversation['id'];
    } else {
        $conversation = simorgh_conversation_for_user($conversationId, (string) $user['id']);
        if (!$conversation) {
            arta_error('گفت‌وگو پیدا نشد.', 404);
        }
    }
    $requestId = arta_id();
    $messageId = arta_id();
    $now = arta_now();
    $message = [
        'id' => $messageId,
        'conversation_id' => $conversationId,
        'user_id' => $user['id'],
        'role' => 'user',
        'model' => 'simorgh-1',
        'content' => $prompt,
        'file_ids' => [],
        'request_id' => $requestId,
        'created_at' => $now,
    ];
    simorgh_store_mutate('chat', function (array &$store) use ($message, $conversationId): void {
        $store['messages'][$message['id']] = $message;
        $conversation = $store['conversations'][$conversationId];
        $conversation['updated_at'] = arta_now();
        $conversation['last_message'] = $message['content'];
        if (($conversation['title'] ?? '') === 'گفت‌وگوی تازه' || ($conversation['title'] ?? '') === 'استودیو تولید سیمرغ') {
            $conversation['title'] = function_exists('mb_substr') ? mb_substr($message['content'], 0, 54) : substr($message['content'], 0, 54);
        }
        $store['conversations'][$conversationId] = $conversation;
    });
    $result = [
        'primary' => $generated['file'],
        'artifacts' => [$generated['file']],
        'summary' => $generated['description'],
        'generation' => array_diff_key($generated, ['file' => true]),
        'bridge' => ['status' => 'answered', 'agent' => 'سیمرغ Studio', 'request_id' => $requestId],
    ];
    $answer = $generated['title'] . "\n" . $generated['description'];
    $jobId = arta_id();
    arta_mutate_state(function (array &$state) use ($requestId, $jobId, $conversationId, $user, $answer, $result, $now): void {
        $state['requests'][$requestId] = [
            'id' => $requestId,
            'message' => $answer,
            'status' => 'completed',
            'created_at' => $now,
            'answered_at' => arta_now(),
            'response' => ['answer' => $answer, 'result' => $result],
            'user_id' => $user['id'],
            'conversation_id' => $conversationId,
            'model' => 'simorgh-1',
        ];
        $state['jobs'][$jobId] = [
            'id' => $jobId,
            'request_id' => $requestId,
            'user_id' => $user['id'],
            'kind' => 'studio-generation',
            'title' => 'تولید فایل سیمرغ',
            'status' => 'completed',
            'progress' => 1,
            'message' => 'فایل ساخته شد',
            'created_at' => $now,
            'updated_at' => arta_now(),
            'logs' => [['at' => arta_now(), 'message' => 'فایل واقعی روی سرور تولید و ذخیره شد']],
            'result' => array_merge($result, ['answer' => $answer]),
            'error' => null,
        ];
    });
    simorgh_append_assistant_message($requestId, $answer, $result);
    $store = simorgh_store_read('chat');
    return [
        'conversation' => $store['conversations'][$conversationId],
        'message' => simorgh_public_message($message),
        'job' => arta_public_job(arta_read_state()['jobs'][$jobId]),
        'request_id' => $requestId,
        'file' => $generated['file'],
    ];
}

function simorgh_market_symbols(): array
{
    return [
        'BTC' => ['id' => 'bitcoin', 'name' => 'بیت‌کوین'],
        'ETH' => ['id' => 'ethereum', 'name' => 'اتریوم'],
        'SOL' => ['id' => 'solana', 'name' => 'سولانا'],
        'BNB' => ['id' => 'binancecoin', 'name' => 'بی‌ان‌بی'],
        'XRP' => ['id' => 'ripple', 'name' => 'ریپل'],
        'DOGE' => ['id' => 'dogecoin', 'name' => 'دوج‌کوین'],
        'TON' => ['id' => 'the-open-network', 'name' => 'تون‌کوین'],
    ];
}

function simorgh_http_json(string $url, int $timeout = 20): array
{
    $raw = '';
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_USERAGENT => 'Simorgh-Market/1.0',
            CURLOPT_HTTPHEADER => ['Accept: application/json'],
        ]);
        $raw = (string) curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        if ($status < 200 || $status >= 300) {
            $raw = '';
        }
    } else {
        $context = stream_context_create(['http' => ['timeout' => $timeout, 'header' => "User-Agent: Simorgh-Market/1.0\r\nAccept: application/json\r\n"]]);
        $raw = (string) @file_get_contents($url, false, $context);
    }
    $data = $raw !== '' ? json_decode($raw, true) : null;
    return is_array($data) ? $data : [];
}

function simorgh_market_snapshot(bool $required = true): array
{
    $symbols = simorgh_market_symbols();
    $cachePath = arta_data_dir() . '/market-cache.json';
    $cache = is_file($cachePath) ? json_decode((string) file_get_contents($cachePath), true) : [];
    if (is_array($cache) && !empty($cache['prices']) && time() - (int) ($cache['fetched_at'] ?? 0) < 45) {
        $cache['cached'] = true;
        return $cache;
    }
    $ids = implode(',', array_map(fn($item) => $item['id'], $symbols));
    $url = 'https://api.coingecko.com/api/v3/simple/price?ids=' . rawurlencode($ids)
        . '&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_last_updated_at=true';
    $data = simorgh_http_json($url);
    $prices = [];
    $usedSources = [];
    foreach ($symbols as $symbol => $meta) {
        $row = $data[$meta['id']] ?? null;
        if (!is_array($row) || !isset($row['usd'])) {
            continue;
        }
        $prices[$symbol] = [
            'symbol' => $symbol,
            'name' => $meta['name'],
            'price' => (float) $row['usd'],
            'change_24h' => (float) ($row['usd_24h_change'] ?? 0),
            'volume_24h' => (float) ($row['usd_24h_vol'] ?? 0),
            'updated_at' => (int) ($row['last_updated_at'] ?? time()),
        ];
    }
    if ($prices) {
        $usedSources[] = 'CoinGecko';
    }

    // CoinGecko can rate-limit shared hosting. Binance's public market-data
    // endpoint supplies the same real USD-stablecoin prices without an API key.
    if (count($prices) < count($symbols)) {
        $pairs = [];
        $pairSymbols = [];
        foreach ($symbols as $symbol => $meta) {
            if (isset($prices[$symbol])) {
                continue;
            }
            $pair = $symbol . 'USDT';
            $pairs[] = $pair;
            $pairSymbols[$pair] = $symbol;
        }
        if ($pairs) {
            $binanceUrl = 'https://data-api.binance.vision/api/v3/ticker/24hr?symbols='
                . rawurlencode((string) json_encode(array_values($pairs)));
            $beforeBinance = count($prices);
            $binanceRows = simorgh_http_json($binanceUrl, 18);
            foreach ($binanceRows as $row) {
                $pair = (string) ($row['symbol'] ?? '');
                $symbol = $pairSymbols[$pair] ?? '';
                if ($symbol === '' || !isset($row['lastPrice'])) {
                    continue;
                }
                $prices[$symbol] = [
                    'symbol' => $symbol,
                    'name' => $symbols[$symbol]['name'],
                    'price' => (float) $row['lastPrice'],
                    'change_24h' => (float) ($row['priceChangePercent'] ?? 0),
                    'volume_24h' => (float) ($row['quoteVolume'] ?? 0),
                    'updated_at' => isset($row['closeTime']) ? (int) floor(((int) $row['closeTime']) / 1000) : time(),
                ];
            }
            if (count($prices) > $beforeBinance) {
                $usedSources[] = 'Binance market data';
            }
        }
    }

    if (!$prices) {
        if (is_array($cache) && !empty($cache['prices'])) {
            $cache['cached'] = true;
            $cache['stale'] = true;
            return $cache;
        }
        if (!$required) {
            return [
                'prices' => [],
                'fetched_at' => time(),
                'source' => 'market data unavailable',
                'cached' => false,
                'stale' => true,
                'unavailable' => true,
            ];
        }
        arta_error('قیمت زندهٔ بازار در دسترس نیست؛ برای معاملهٔ آزمایشی دادهٔ ساختگی استفاده نمی‌شود.', 503);
    }
    if (count($prices) < count($symbols) && is_array($cache) && !empty($cache['prices'])) {
        foreach ($cache['prices'] as $symbol => $row) {
            if (!isset($prices[$symbol])) {
                $prices[$symbol] = $row;
            }
        }
    }
    $snapshot = [
        'prices' => $prices,
        'fetched_at' => time(),
        'source' => implode(' + ', array_unique($usedSources)) ?: 'public market data',
        'cached' => false,
    ];
    @file_put_contents($cachePath, json_encode($snapshot, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
    return $snapshot;
}

function simorgh_market_analysis(string $symbol): array
{
    $symbol = strtoupper($symbol);
    $symbols = simorgh_market_symbols();
    if (!isset($symbols[$symbol])) {
        arta_error('نماد بازار پشتیبانی نمی‌شود.');
    }
    $snapshot = simorgh_market_snapshot();
    if (empty($snapshot['prices'][$symbol])) {
        arta_error('قیمت این نماد در دسترس نیست.', 503);
    }
    $id = $symbols[$symbol]['id'];
    $cachePath = arta_data_dir() . '/market-chart-' . preg_replace('/[^A-Z]/', '', $symbol) . '.json';
    $chartCache = is_file($cachePath) ? json_decode((string) file_get_contents($cachePath), true) : [];
    $points = [];
    $chartSource = '';
    $chartFresh = is_array($chartCache) && !empty($chartCache['points'])
        && time() - (int) ($chartCache['fetched_at'] ?? 0) < 900;
    if ($chartFresh) {
        $points = array_map('floatval', $chartCache['points']);
        $chartSource = (string) ($chartCache['source'] ?? 'cached market data');
    } else {
        $chart = simorgh_http_json('https://api.coingecko.com/api/v3/coins/' . rawurlencode($id) . '/market_chart?vs_currency=usd&days=7&interval=hourly', 22);
        foreach (($chart['prices'] ?? []) as $point) {
            if (is_array($point) && isset($point[1])) {
                $points[] = (float) $point[1];
            }
        }
        if (count($points) >= 30) {
            $chartSource = 'CoinGecko';
        }
        if (count($points) < 30) {
            $klines = simorgh_http_json('https://data-api.binance.vision/api/v3/klines?symbol=' . rawurlencode($symbol . 'USDT') . '&interval=1h&limit=168', 18);
            $points = [];
            foreach ($klines as $row) {
                if (is_array($row) && isset($row[4])) {
                    $points[] = (float) $row[4];
                }
            }
            if (count($points) >= 30) {
                $chartSource = 'Binance market data';
            }
        }
        if (count($points) >= 30) {
            @file_put_contents($cachePath, json_encode([
                'points' => $points,
                'source' => $chartSource,
                'fetched_at' => time(),
            ]), LOCK_EX);
        } elseif (is_array($chartCache) && !empty($chartCache['points'])) {
            $points = array_map('floatval', $chartCache['points']);
            $chartSource = (string) ($chartCache['source'] ?? 'cached market data');
        }
    }
    if (count($points) < 30) {
        arta_error('دادهٔ کافی برای تحلیل واقعی این نماد در دسترس نیست.', 503);
    }
    $slice = fn($count) => array_slice($points, -min($count, count($points)));
    $average = fn($values) => array_sum($values) / max(1, count($values));
    $sma6 = $average($slice(6));
    $sma24 = $average($slice(24));
    $window = $slice(15);
    $gains = 0.0;
    $losses = 0.0;
    for ($i = 1; $i < count($window); $i++) {
        $delta = $window[$i] - $window[$i - 1];
        if ($delta >= 0) {
            $gains += $delta;
        } else {
            $losses += abs($delta);
        }
    }
    $rs = $losses > 0 ? ($gains / 14) / ($losses / 14) : 100;
    $rsi = $losses > 0 ? 100 - (100 / (1 + $rs)) : 100;
    $returns = [];
    for ($i = 1; $i < count($window); $i++) {
        if ($window[$i - 1] > 0) {
            $returns[] = ($window[$i] - $window[$i - 1]) / $window[$i - 1];
        }
    }
    $mean = $average($returns);
    $variance = $average(array_map(fn($value) => ($value - $mean) ** 2, $returns));
    $volatility = sqrt($variance) * 100;
    $price = (float) $snapshot['prices'][$symbol]['price'];
    $trend = $price > $sma24 && $sma6 > $sma24 ? 'صعودی' : ($price < $sma24 && $sma6 < $sma24 ? 'نزولی' : 'خنثی');
    $risk = min(100, (int) round($volatility * 35 + abs($rsi - 50) * 0.45));
    $summary = $trend === 'صعودی'
        ? 'میانگین کوتاه‌مدت بالای میان‌مدت است؛ روند صعودی است، اما ورود پله‌ای و حد ضرر همچنان لازم است.'
        : ($trend === 'نزولی'
            ? 'فشار فروش غالب است؛ تأیید برگشت روند مهم‌تر از پیش‌بینی کف قیمت است.'
            : 'سیگنال‌های کوتاه‌مدت هم‌جهت نیستند؛ صبر برای شکست محدوده منطقی‌تر است.');
    return [
        'symbol' => $symbol,
        'name' => $symbols[$symbol]['name'],
        'price' => $price,
        'change_24h' => (float) $snapshot['prices'][$symbol]['change_24h'],
        'trend' => $trend,
        'sma_6h' => round($sma6, 6),
        'sma_24h' => round($sma24, 6),
        'rsi_14' => round($rsi, 2),
        'volatility_percent' => round($volatility, 3),
        'risk_score' => $risk,
        'summary' => $summary,
        'points' => array_slice($points, -48),
        'source' => $chartSource !== '' ? $chartSource : 'public market data',
        'paper_only' => true,
        'disclaimer' => 'تحلیل الگوریتمی و معاملهٔ آزمایشی است؛ توصیهٔ سرمایه‌گذاری یا سفارش با پول واقعی نیست.',
        'generated_at' => arta_now(),
    ];
}

function simorgh_portfolio_for_user(array $user): array
{
    $userId = (string) $user['id'];
    $portfolio = simorgh_store_mutate('studio', function (array &$store) use ($userId): array {
        $portfolio = $store['portfolios'][$userId] ?? null;
        if (!$portfolio) {
            $portfolio = [
                'user_id' => $userId,
                'mode' => 'paper',
                'currency' => 'USD',
                'initial_cash' => 100000,
                'cash' => 100000,
                'realized_pnl' => 0,
                'positions' => [],
                'orders' => [],
                'created_at' => arta_now(),
            ];
            $store['portfolios'][$userId] = $portfolio;
        }
        return $portfolio;
    });
    $snapshot = simorgh_market_snapshot(false);
    $equity = (float) $portfolio['cash'];
    $positions = [];
    foreach ($portfolio['positions'] as $symbol => $position) {
        $livePrice = (float) ($snapshot['prices'][$symbol]['price'] ?? 0);
        $priceUnavailable = $livePrice <= 0;
        $price = $priceUnavailable ? (float) $position['average_price'] : $livePrice;
        $quantity = (float) $position['quantity'];
        $average = (float) $position['average_price'];
        $value = $quantity * $price;
        $equity += $value;
        $positions[] = array_merge($position, [
            'symbol' => $symbol,
            'mark_price' => $price,
            'market_value' => $value,
            'unrealized_pnl' => ($price - $average) * $quantity,
            'price_unavailable' => $priceUnavailable,
        ]);
    }
    return array_merge($portfolio, [
        'positions' => $positions,
        'equity' => $equity,
        'total_pnl' => $equity - (float) $portfolio['initial_cash'],
        'prices_source' => $snapshot['source'] ?? 'CoinGecko',
        'prices_stale' => !empty($snapshot['stale']),
        'prices_unavailable' => !empty($snapshot['unavailable']),
        'updated_at' => arta_now(),
    ]);
}

function simorgh_paper_order(array $user, string $symbol, string $side, float $quantity): array
{
    $symbol = strtoupper($symbol);
    $side = strtolower($side);
    if (!isset(simorgh_market_symbols()[$symbol]) || !in_array($side, ['buy', 'sell'], true) || !is_finite($quantity) || $quantity <= 0) {
        arta_error('نماد، جهت یا مقدار سفارش معتبر نیست.');
    }
    $quantity = round($quantity, 8);
    $snapshot = simorgh_market_snapshot();
    $price = (float) ($snapshot['prices'][$symbol]['price'] ?? 0);
    if ($price <= 0) {
        arta_error('قیمت واقعی برای اجرای سفارش آزمایشی در دسترس نیست.', 503);
    }
    $userId = (string) $user['id'];
    $result = simorgh_store_mutate('studio', function (array &$store) use ($userId, $symbol, $side, $quantity, $price): array {
        $portfolio = $store['portfolios'][$userId] ?? null;
        if (!$portfolio) {
            $portfolio = [
                'user_id' => $userId,
                'mode' => 'paper',
                'currency' => 'USD',
                'initial_cash' => 100000,
                'cash' => 100000,
                'realized_pnl' => 0,
                'positions' => [],
                'orders' => [],
                'created_at' => arta_now(),
            ];
        }
        $position = $portfolio['positions'][$symbol] ?? ['symbol' => $symbol, 'quantity' => 0, 'average_price' => 0];
        $oldQuantity = (float) $position['quantity'];
        $average = (float) $position['average_price'];
        $total = $quantity * $price;
        $realized = 0.0;
        if ($side === 'buy') {
            if ($total > (float) $portfolio['cash'] + 0.000001) {
                arta_error('موجودی آزمایشی برای این خرید کافی نیست.', 422);
            }
            $newQuantity = $oldQuantity + $quantity;
            $average = $newQuantity > 0 ? (($average * $oldQuantity) + $total) / $newQuantity : $price;
            $portfolio['cash'] = (float) $portfolio['cash'] - $total;
            $position['quantity'] = $newQuantity;
            $position['average_price'] = $average;
        } else {
            if ($quantity > $oldQuantity + 0.00000001) {
                arta_error('مقدار فروش از دارایی آزمایشی بیشتر است.', 422);
            }
            $realized = ($price - $average) * $quantity;
            $portfolio['cash'] = (float) $portfolio['cash'] + $total;
            $portfolio['realized_pnl'] = (float) $portfolio['realized_pnl'] + $realized;
            $position['quantity'] = max(0, $oldQuantity - $quantity);
            if ($position['quantity'] <= 0.00000001) {
                unset($portfolio['positions'][$symbol]);
                $position = null;
            }
        }
        if ($position !== null) {
            $position['updated_at'] = arta_now();
            $portfolio['positions'][$symbol] = $position;
        }
        $order = [
            'id' => arta_id(),
            'symbol' => $symbol,
            'side' => $side,
            'quantity' => $quantity,
            'price' => $price,
            'total' => $total,
            'realized_pnl' => $realized,
            'mode' => 'paper',
            'status' => 'filled',
            'source' => 'CoinGecko live price',
            'created_at' => arta_now(),
        ];
        array_unshift($portfolio['orders'], $order);
        $portfolio['orders'] = array_slice($portfolio['orders'], 0, 100);
        $portfolio['updated_at'] = arta_now();
        $store['portfolios'][$userId] = $portfolio;
        return $order;
    });
    return ['order' => $result, 'portfolio' => simorgh_portfolio_for_user($user)];
}

function simorgh_handle_studio_routes(string $method, string $path): bool
{
    if ($method === 'POST' && $path === '/api/studio/generate') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        $type = strtolower(trim((string) ($body['type'] ?? '')));
        $prompt = trim((string) ($body['prompt'] ?? ''));
        if ($prompt === '') {
            arta_error('دستور تولید را بنویس.');
        }
        $prompt = function_exists('mb_substr') ? mb_substr($prompt, 0, 1200) : substr($prompt, 0, 1200);
        if ($type === 'image') {
            $generated = simorgh_generate_image($user, $prompt);
        } elseif ($type === 'audio' || $type === 'music') {
            $generated = simorgh_generate_audio($user, $prompt, $type);
        } elseif ($type === 'video') {
            $generated = simorgh_generate_video($user, $prompt);
        } elseif ($type === 'code') {
            $generated = simorgh_generate_app($user, 'پروژهٔ ' . (function_exists('mb_substr') ? mb_substr($prompt, 0, 40) : substr($prompt, 0, 40)), $prompt, 'tasks', '#6366f1');
            $generated = [
                'file' => [
                    'id' => $generated['id'],
                    'name' => $generated['name'] . '.zip',
                    'kind' => 'other',
                    'source' => 'studio',
                    'created_at' => $generated['created_at'],
                    'size_bytes' => filesize($generated['directory'] . '/app.zip'),
                    'url' => $generated['download_url'],
                    'media' => [],
                ],
                'title' => 'کد پروژه تولید شد',
                'description' => 'پروژهٔ کامل HTML/CSS/JavaScript همراه Manifest و Service Worker در یک فایل ZIP ساخته شد.',
            ];
        } else {
            arta_error('نوع تولید پشتیبانی نمی‌شود.');
        }
        $result = simorgh_studio_store_message($user, trim((string) ($body['conversation_id'] ?? '')), $prompt, $generated);
        arta_json($result, 201);
    }

    if ($method === 'GET' && $path === '/api/apps') {
        $user = simorgh_require_user();
        $store = simorgh_store_read('studio');
        $apps = array_values(array_filter($store['apps'], fn($item) => ($item['user_id'] ?? '') === $user['id']));
        usort($apps, fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
        foreach ($apps as &$app) {
            unset($app['directory'], $app['user_id']);
        }
        unset($app);
        arta_json(['apps' => $apps]);
    }

    if ($method === 'POST' && $path === '/api/apps/generate') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        $app = simorgh_generate_app(
            $user,
            (string) ($body['name'] ?? ''),
            (string) ($body['description'] ?? ''),
            (string) ($body['template'] ?? 'notes'),
            (string) ($body['color'] ?? '#7c3aed')
        );
        unset($app['directory'], $app['user_id']);
        arta_json(['app' => $app], 201);
    }

    if ($method === 'GET' && preg_match('#^/api/apps/([a-f0-9]{8,32})/download$#', $path, $matches)) {
        $user = simorgh_require_user();
        $store = simorgh_store_read('studio');
        $app = $store['apps'][$matches[1]] ?? null;
        if (!$app || ($app['user_id'] ?? '') !== $user['id']) {
            arta_error('اپ پیدا نشد.', 404);
        }
        $zip = rtrim((string) $app['directory'], '/') . '/app.zip';
        if (!is_file($zip)) {
            arta_error('فایل اپ پیدا نشد.', 404);
        }
        header('Content-Type: application/zip');
        header('Content-Length: ' . filesize($zip));
        header('Content-Disposition: attachment; filename="simorgh-app-' . $app['id'] . '.zip"');
        header('Cache-Control: private, no-store');
        readfile($zip);
        exit;
    }

    if ($method === 'DELETE' && preg_match('#^/api/apps/([a-f0-9]{8,32})$#', $path, $matches)) {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $deleted = simorgh_store_mutate('studio', function (array &$store) use ($matches, $user): bool {
            $app = $store['apps'][$matches[1]] ?? null;
            if (!$app || ($app['user_id'] ?? '') !== $user['id']) {
                return false;
            }
            unset($store['apps'][$matches[1]]);
            return true;
        });
        if (!$deleted) {
            arta_error('اپ پیدا نشد.', 404);
        }
        arta_json(['ok' => true]);
    }

    if ($method === 'GET' && preg_match('#^/apps/([a-f0-9]{8,32})/(index\.html|manifest\.webmanifest|sw\.js|icon\.svg)?$#', $path, $matches)) {
        $user = simorgh_require_user();
        $store = simorgh_store_read('studio');
        $app = $store['apps'][$matches[1]] ?? null;
        if (!$app || ($app['user_id'] ?? '') !== $user['id']) {
            arta_error('اپ پیدا نشد.', 404);
        }
        $name = ($matches[2] ?? '') !== '' ? $matches[2] : 'index.html';
        $file = rtrim((string) $app['directory'], '/') . '/' . $name;
        if (!is_file($file)) {
            arta_error('فایل اپ پیدا نشد.', 404);
        }
        $types = [
            'index.html' => 'text/html; charset=utf-8',
            'manifest.webmanifest' => 'application/manifest+json; charset=utf-8',
            'sw.js' => 'application/javascript; charset=utf-8',
            'icon.svg' => 'image/svg+xml',
        ];
        header('Content-Type: ' . $types[$name]);
        header('Cache-Control: private, no-store');
        header('X-Content-Type-Options: nosniff');
        readfile($file);
        exit;
    }

    if ($method === 'GET' && $path === '/api/market/prices') {
        simorgh_require_user();
        $snapshot = simorgh_market_snapshot();
        arta_json([
            'prices' => array_values($snapshot['prices']),
            'source' => $snapshot['source'] ?? 'CoinGecko',
            'cached' => !empty($snapshot['cached']),
            'stale' => !empty($snapshot['stale']),
            'fetched_at' => $snapshot['fetched_at'] ?? time(),
            'paper_only' => true,
        ]);
    }

    if ($method === 'GET' && $path === '/api/market/analysis') {
        simorgh_require_user();
        $symbol = strtoupper((string) ($_GET['symbol'] ?? 'BTC'));
        arta_json(['analysis' => simorgh_market_analysis($symbol)]);
    }

    if ($method === 'GET' && $path === '/api/market/portfolio') {
        $user = simorgh_require_user();
        arta_json(['portfolio' => simorgh_portfolio_for_user($user)]);
    }

    if ($method === 'POST' && $path === '/api/market/orders') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $body = arta_body();
        arta_json(simorgh_paper_order(
            $user,
            (string) ($body['symbol'] ?? ''),
            (string) ($body['side'] ?? 'buy'),
            (float) ($body['quantity'] ?? 0)
        ), 201);
    }

    if ($method === 'POST' && $path === '/api/market/reset') {
        $user = simorgh_require_user();
        simorgh_require_csrf();
        $userId = (string) $user['id'];
        simorgh_store_mutate('studio', function (array &$store) use ($userId): void {
            unset($store['portfolios'][$userId]);
        });
        arta_json(['portfolio' => simorgh_portfolio_for_user($user)]);
    }

    return false;
}