import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'deploy', 'public_html');
const ADMIN = path.join(PUB, 'admin');
const PHP = path.join(ROOT, 'php-backend');
const ZIP_PATH = path.join(ROOT, 'deploy', 'unlimited313-cpanel-deploy.zip');

function run(cmd, cwd = ROOT) {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

// 1. Clean deploy/public_html completely so stale assets don't linger
fs.rmSync(PUB, { recursive: true, force: true });
fs.mkdirSync(PUB, { recursive: true });

// 2. Build both completely separate frontend apps
run('npm run build', path.join(ROOT, 'site'));
run('npm run build', path.join(ROOT, 'admin-app'));

// 3. Copy database-free pure-PHP backend into deploy/public_html (site root = unlimited313.site)
fs.mkdirSync(path.join(PUB, 'includes'), { recursive: true });
fs.mkdirSync(path.join(PUB, 'api'), { recursive: true });
fs.mkdirSync(path.join(PUB, '_storage', 'uploads'), { recursive: true });

fs.copyFileSync(path.join(PHP, '.htaccess'), path.join(PUB, '.htaccess'));
fs.copyFileSync(path.join(PHP, '_storage.htaccess'), path.join(PUB, '_storage', '.htaccess'));
fs.copyFileSync(path.join(PHP, 'includes.htaccess'), path.join(PUB, 'includes', '.htaccess'));
fs.copyFileSync(path.join(PHP, 'admin.htaccess'), path.join(ADMIN, '.htaccess'));
fs.copyFileSync(path.join(PHP, 'robots.txt'), path.join(PUB, 'robots.txt'));
fs.copyFileSync(path.join(PHP, 'index.php'), path.join(PUB, 'index.php'));
fs.copyFileSync(path.join(PHP, 'sitemap.php'), path.join(PUB, 'sitemap.php'));
fs.copyFileSync(path.join(PHP, 'setup.php'), path.join(PUB, 'setup.php'));
fs.copyFileSync(path.join(PHP, 'includes', 'store.php'), path.join(PUB, 'includes', 'store.php'));
fs.copyFileSync(path.join(PHP, 'includes', 'seed-data.json'), path.join(PUB, 'includes', 'seed-data.json'));
fs.copyFileSync(path.join(PHP, 'includes', 'bootstrap.php'), path.join(PUB, 'includes', 'bootstrap.php'));
fs.copyFileSync(path.join(PHP, 'includes', 'seo.php'), path.join(PUB, 'includes', 'seo.php'));
fs.copyFileSync(path.join(PHP, 'includes', 'admin-extra.php'), path.join(PUB, 'includes', 'admin-extra.php'));
fs.copyFileSync(path.join(PHP, 'includes', 'backup-routes.php'), path.join(PUB, 'includes', 'backup-routes.php'));
fs.copyFileSync(path.join(PHP, 'api', 'index.php'), path.join(PUB, 'api', 'index.php'));

// Empty index.html guards inside private folders (defense-in-depth)
fs.writeFileSync(path.join(PUB, '_storage', 'index.html'), '');
fs.writeFileSync(path.join(PUB, '_storage', 'uploads', 'index.html'), '');
fs.writeFileSync(path.join(PUB, 'includes', 'index.html'), '');

// 4. Package exact contents of public_html into a clean zip for cPanel File Manager
if (fs.existsSync(ZIP_PATH)) fs.unlinkSync(ZIP_PATH);
run(`python3 - <<'PY'
import os, zipfile
pub = ${JSON.stringify(PUB)}
zpath = ${JSON.stringify(ZIP_PATH)}
with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, dirs, files in os.walk(pub):
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, pub)
            zf.write(full, rel)
print('ZIP created:', zpath, round(os.path.getsize(zpath)/1024/1024, 2), 'MB')
PY`);

console.log('DONE! Deploy package ready at:', ZIP_PATH);
