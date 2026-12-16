<?php
declare(strict_types=1);

$configPath = __DIR__ . '/config.php';
$storageDir = __DIR__ . '/_storage';
$uploadsDir = $storageDir . '/uploads';

if (isset($_POST['delete_self']) && file_exists($configPath)) {
    @unlink(__FILE__);
    header('Location: /admin/');
    exit;
}

$installed = file_exists($configPath);
$error = '';
$success = false;

$checks = [
    'PHP 8.1+' => version_compare(PHP_VERSION, '8.1.0', '>='),
    'PDO Extension' => extension_loaded('pdo'),
    'PDO SQLite' => extension_loaded('pdo_sqlite'),
    'PDO MySQL' => extension_loaded('pdo_mysql'),
    'Writable Root' => is_writable(__DIR__),
];

if ($_SERVER['REQUEST_METHOD'] === 'POST' && !$installed) {
    try {
        $driver = ($_POST['db_driver'] ?? 'sqlite') === 'mysql' ? 'mysql' : 'sqlite';
        $domain = rtrim(trim((string)($_POST['domain'] ?? 'https://unlimited313.site')), '/');
        $adminUser = trim((string)($_POST['admin_user'] ?? 'admin'));
        $adminEmail = trim((string)($_POST['admin_email'] ?? 'admin@unlimited313.site'));
        $adminPass = (string)($_POST['admin_pass'] ?? '');
        $cardNumber = trim((string)($_POST['card_number'] ?? '6037-9975-0000-0000'));
        $cardHolder = trim((string)($_POST['card_holder'] ?? ''));
        $cardBank = trim((string)($_POST['card_bank'] ?? ''));

        if (strlen($adminUser) < 3) throw new RuntimeException('نام کاربری مدیر حداقل باید ۳ کاراکتر باشد.');
        if (!filter_var($adminEmail, FILTER_VALIDATE_EMAIL)) throw new RuntimeException('ایمیل مدیر معتبر نیست.');
        if (strlen($adminPass) < 8) throw new RuntimeException('رمز عبور مدیر حداقل باید ۸ کاراکتر باشد.');

        @mkdir($uploadsDir, 0750, true);
        if (file_exists(__DIR__ . '/includes/storage.htaccess')) {
            @copy(__DIR__ . '/includes/storage.htaccess', $storageDir . '/.htaccess');
        }

        $opts = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION];
        if ($driver === 'mysql') {
            $host = trim((string)($_POST['db_host'] ?? '127.0.0.1'));
            $port = (int)($_POST['db_port'] ?? 3306);
            $name = trim((string)($_POST['db_name'] ?? ''));
            $user = trim((string)($_POST['db_user'] ?? ''));
            $pass = (string)($_POST['db_pass'] ?? '');
            $pdo = new PDO("mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4", $user, $pass, $opts);
            $schema = file_get_contents(__DIR__ . '/includes/schema.mysql.sql');
            $pdo->exec($schema);
            $seed = file_get_contents(__DIR__ . '/includes/seed.sql');
            $seed = str_replace('INSERT OR IGNORE INTO', 'INSERT IGNORE INTO', $seed);
            $pdo->exec($seed);
            $cfg = [
                'db_driver' => 'mysql',
                'db_host' => $host,
                'db_port' => $port,
                'db_name' => $name,
                'db_user' => $user,
                'db_pass' => $pass,
                'installed_at' => gmdate('c'),
            ];
        } else {
            $sqlitePath = $storageDir . '/abrin.sqlite';
            $pdo = new PDO('sqlite:' . $sqlitePath, null, null, $opts);
            $pdo->exec(file_get_contents(__DIR__ . '/includes/schema.sqlite.sql'));
            $pdo->exec(file_get_contents(__DIR__ . '/includes/seed.sql'));
            $cfg = [
                'db_driver' => 'sqlite',
                'sqlite_path' => $sqlitePath,
                'installed_at' => gmdate('c'),
            ];
        }

        $upSetting = $pdo->prepare('UPDATE `settings` SET `value` = ? WHERE `key` = ?');
        $upSetting->execute([$domain, 'domain']);
        $upSetting->execute([$cardNumber, 'card_number']);
        if ($cardHolder !== '') $upSetting->execute([$cardHolder, 'card_holder']);
        if ($cardBank !== '') $upSetting->execute([$cardBank, 'card_bank']);
        $upSetting->execute(['0', 'google_demo_enabled']);

        $hash = password_hash($adminPass, PASSWORD_DEFAULT);
        $pdo->prepare('INSERT INTO admin_users (username, email, full_name, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 1)')
            ->execute([$adminUser, strtolower($adminEmail), 'مدیر کل', $hash, 'superadmin']);

        $php = "<?php\nreturn " . var_export($cfg, true) . ";\n";
        if (file_put_contents($configPath, $php, LOCK_EX) === false) {
            throw new RuntimeException('امکان نوشتن فایل config.php وجود ندارد. دسترسی پوشه را بررسی کنید.');
        }
        @chmod($configPath, 0640);
        $installed = true;
        $success = true;
    } catch (Throwable $e) {
        $error = $e->getMessage();
    }
}
?>
<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>نصب‌کننده ابرین (AbrinCloud)</title>
<style>
  body{font-family:Tahoma,system-ui,sans-serif;background:#070B12;color:#f8fafc;margin:0;padding:32px 16px}
  .card{max-width:620px;margin:0 auto;background:#0F172A;border:1px solid #1e293b;border-radius:20px;padding:28px}
  h1{margin:0 0 8px;font-size:22px;color:#34d399}
  p{color:#94a3b8;font-size:13px;line-height:1.8}
  label{display:block;font-size:12px;font-weight:bold;color:#cbd5e1;margin:12px 0 5px}
  input,select{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #334155;background:#020617;color:#fff;font-size:13px}
  .ltr{direction:ltr;text-align:left}
  .row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .btn{margin-top:20px;width:100%;padding:13px;border:0;border-radius:12px;background:#10b981;color:#020617;font-weight:bold;font-size:14px;cursor:pointer}
  .btn-danger{background:#f43f5e;color:#fff}
  .err{background:#4c0519;border:1px solid #be123c;color:#fecdd3;padding:12px;border-radius:12px;font-size:13px;margin:12px 0}
  .ok{background:#022c22;border:1px solid #10b981;color:#a7f3d0;padding:16px;border-radius:12px;font-size:13px;line-height:1.9}
  .chk{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
  .pill{font-size:11px;padding:4px 10px;border-radius:999px;background:#1e293b}
  .pill.y{color:#34d399;border:1px solid #065f46}.pill.n{color:#fda4af;border:1px solid #881337}
</style>
</head>
<body>
<div class="card">
  <h1>نصب سریع پلتفرم ابرین (AbrinCloud)</h1>
  <p>این صفحه فقط یک‌بار پس از آپلود روی هاست cPanel اجرا می‌شود و دیتابیس، ۶ پلن VPS آمریکا، ۱۰ سیستم‌عامل، سوالات متداول و مقالات سئو را به‌صورت کاملاً تمیز (بدون کاربر آزمایشی) ایجاد می‌کند.</p>

  <div class="chk">
    <?php foreach ($checks as $label => $ok): ?>
      <span class="pill <?= $ok ? 'y' : 'n' ?>"><?= htmlspecialchars($label) ?>: <?= $ok ? '✓' : '✗' ?></span>
    <?php endforeach; ?>
  </div>

  <?php if ($error): ?><div class="err"><?= htmlspecialchars($error) ?></div><?php endif; ?>

  <?php if ($installed): ?>
    <div class="ok">
      <strong>نصب با موفقیت انجام شد!</strong><br>
      سایت اصلی: <a href="/" style="color:#34d399">/</a><br>
      پنل مدیریت (جداگانه): <a href="/admin/" style="color:#34d399">/admin/</a><br><br>
      برای امنیت بیشتر، همین الان دکمه زیر را بزنید تا فایل <code>setup.php</code> حذف شود (یا آن را از File Manager پاک کنید).
    </div>
    <form method="post"><button class="btn btn-danger" name="delete_self" value="1">حذف فایل setup.php و ورود به پنل مدیریت</button></form>
  <?php else: ?>
    <form method="post">
      <label>دامنه اصلی سایت</label>
      <input class="ltr" name="domain" value="https://unlimited313.site" required>

      <label>نوع دیتابیس</label>
      <select name="db_driver" id="drv" onchange="document.getElementById('mybox').style.display=this.value==='mysql'?'block':'none'">
        <option value="sqlite">SQLite (بدون نیاز به ساخت دیتابیس در cPanel — سریع‌ترین)</option>
        <option value="mysql">MySQL / MariaDB (پیشنهادی برای ترافیک بالا)</option>
      </select>

      <div id="mybox" style="display:none;border:1px solid #1e293b;padding:12px;border-radius:12px;margin-top:10px">
        <div class="row">
          <div><label>Host</label><input class="ltr" name="db_host" value="localhost"></div>
          <div><label>Port</label><input class="ltr" name="db_port" value="3306"></div>
        </div>
        <label>نام دیتابیس (Database Name)</label><input class="ltr" name="db_name">
        <div class="row">
          <div><label>نام کاربری دیتابیس</label><input class="ltr" name="db_user"></div>
          <div><label>رمز عبور دیتابیس</label><input class="ltr" type="password" name="db_pass"></div>
        </div>
      </div>

      <h3 style="margin-top:22px;font-size:15px;color:#e2e8f0">حساب مدیر کل (/admin)</h3>
      <div class="row">
        <div><label>نام کاربری مدیر</label><input class="ltr" name="admin_user" value="admin" required></div>
        <div><label>ایمیل مدیر</label><input class="ltr" type="email" name="admin_email" value="admin@unlimited313.site" required></div>
      </div>
      <label>رمز عبور قوی مدیر (حداقل ۸ کاراکتر)</label>
      <input class="ltr" type="password" name="admin_pass" minlength="8" required>

      <h3 style="margin-top:22px;font-size:15px;color:#e2e8f0">شماره کارت شارژ کیف پول (بعداً قابل تغییر در پنل مدیریت)</h3>
      <label>شماره کارت ۱۶ رقمی</label><input class="ltr" name="card_number" value="6037-9975-0000-0000">
      <div class="row">
        <div><label>نام صاحب حساب</label><input name="card_holder" placeholder="نام و نام خانوادگی"></div>
        <div><label>نام بانک</label><input name="card_bank" placeholder="مثلاً بانک ملت"></div>
      </div>

      <button class="btn" type="submit">شروع نصب و ساخت دیتابیس</button>
    </form>
  <?php endif; ?>
</div>
</body>
</html>
