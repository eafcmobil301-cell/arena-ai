import fs from 'node:fs';
import path from 'node:path';
import chromium from '@sparticuz/chromium';
import { chromium as playwright } from 'playwright-core';

const base = (process.env.SIMORGH_BASE || 'https://unlimited313.site/arta-studio').replace(/\/$/, '');
const outDir = process.env.SIMORGH_VISUAL_OUT || path.resolve('output/visual-audit');
const promptsPath = process.env.SIMORGH_PROMPTS || path.resolve('scripts/visual-prompts.json');
const prompts = JSON.parse(fs.readFileSync(promptsPath, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const report = { base, prompts, answers: [], downloads: [], console_errors: [], page_errors: [], checks: {} };
function persistFatal(error) {
  try {
    report.checks.fatal = String(error?.stack || error);
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
    console.error(report.checks.fatal);
  } finally {
    process.exit(1);
  }
}
process.on('uncaughtException', persistFatal);
process.on('unhandledRejection', persistFatal);

process.env.LD_LIBRARY_PATH = '/tmp/al2023/lib:' + (process.env.LD_LIBRARY_PATH || '');
const browser = await playwright.launch({
  args: chromium.args,
  executablePath: await chromium.executablePath(),
  headless: true,
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  locale: 'fa-IR',
  colorScheme: 'dark',
});
const page = await context.newPage();
page.on('pageerror', (error) => report.page_errors.push(String(error)));
page.on('console', (message) => {
  if (message.type() === 'error') report.console_errors.push(message.text());
});

async function saveDownload(download, name) {
  const target = path.join(outDir, name);
  await download.saveAs(target);
  const stat = fs.statSync(target);
  if (stat.size < 10) throw new Error(`Downloaded file is empty: ${name}`);
  report.downloads.push({ name, bytes: stat.size });
}

async function downloadFrom(button, name, timeout = 90000) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout }),
    button.click(),
  ]);
  await saveDownload(download, name);
}

async function recordLayout(name) {
  report.checks.layout = report.checks.layout || {};
  report.checks.layout[name] = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll('body *')].filter((element) => {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && (rect.right > viewport + 2 || rect.left < -2);
    }).slice(0, 12).map((element) => ({
      tag: element.tagName,
      id: element.id,
      className: String(element.className || '').slice(0, 80),
      left: Math.round(element.getBoundingClientRect().left),
      right: Math.round(element.getBoundingClientRect().right),
    }));
    return {
      viewport,
      scroll_width: document.documentElement.scrollWidth,
      horizontal_overflow: document.documentElement.scrollWidth > viewport + 2,
      offenders,
    };
  });
}
await page.goto(base + '/', { waitUntil: 'networkidle', timeout: 90000 });
await page.screenshot({ path: path.join(outDir, '01-auth-dark.png'), fullPage: true });
await recordLayout('auth_dark');
await page.evaluate(() => localStorage.setItem('simorgh-theme', 'light'));
await page.reload({ waitUntil: 'networkidle', timeout: 90000 });
await page.screenshot({ path: path.join(outDir, '02-auth-light.png'), fullPage: true });
await recordLayout('auth_light');

await page.locator('[data-auth-tab="register"]').click();
const email = `simorgh-visual-${Date.now()}@example.com`;
await page.locator('#register-form input[name="name"]').fill('کاربر آزمون سیمرغ');
await page.locator('#register-form input[name="email"]').fill(email);
await page.locator('#register-form input[name="password"]').fill('Visual-Simorgh-123!');
await Promise.all([
  page.waitForSelector('#app-shell:not([hidden])', { timeout: 45000 }),
  page.locator('#register-form button[type="submit"]').click(),
]);
report.checks.registration = { email, authenticated_ui: true };
await page.waitForSelector('#model-select', { state: 'visible', timeout: 30000 });
await page.waitForFunction(() => document.querySelectorAll('#model-select option').length >= 3, null, { timeout: 30000 });
await page.screenshot({ path: path.join(outDir, '03-app-light-empty.png'), fullPage: true });
await recordLayout('app_light');
await page.locator('#theme-toggle').click();
await page.screenshot({ path: path.join(outDir, '04-app-dark-empty.png'), fullPage: true });
await recordLayout('app_dark');

for (let index = 0; index < prompts.length; index += 1) {
  const prompt = prompts[index];
  const expectedCount = index + 1;
  await page.locator('#message-input').fill(prompt);
  await page.locator('#send-button').click();
  await page.waitForFunction(
    (count) => document.querySelectorAll('.message.assistant').length >= count && !document.querySelector('#typing-message'),
    expectedCount,
    { timeout: 480000 },
  );
  const answers = await page.locator('.message.assistant .bubble').allInnerTexts();
  const answer = answers[answers.length - 1] || '';
  if (!answer.trim()) throw new Error(`Assistant answer ${index + 1} is empty`);
  report.answers.push({ prompt, answer, characters: answer.length });
  await page.screenshot({ path: path.join(outDir, `05-chat-${String(index + 1).padStart(2, '0')}.png`), fullPage: true });
  await recordLayout(`chat_${index + 1}`);

  if (index === 0) {
    const actions = page.locator('.message.assistant').last().locator('.message-actions button');
    const count = await actions.count();
    report.checks.answer_export_buttons = await actions.allInnerTexts();
    for (let actionIndex = 0; actionIndex < count; actionIndex += 1) {
      const button = actions.nth(actionIndex);
      const label = (await button.innerText()).trim().toLowerCase();
      if (!['pdf', 'markdown', 'text', 'json'].includes(label)) continue;
      const extension = label === 'markdown' ? 'md' : label === 'text' ? 'txt' : label;
      await downloadFrom(button, `answer-1.${extension}`);
    }
  }
}

await page.locator('#export-button').click();
await page.waitForSelector('#export-modal:not([hidden])', { timeout: 10000 });
for (const [label, extension] of [['pdf', 'pdf'], ['md', 'md'], ['txt', 'txt'], ['json', 'json']]) {
  await downloadFrom(page.locator(`[data-export="${label}"]`), `conversation.${extension}`);
  if (label !== 'json') {
    await page.locator('#export-button').click();
    await page.waitForSelector('#export-modal:not([hidden])', { timeout: 10000 });
  }
}
await page.screenshot({ path: path.join(outDir, '06-export-modal.png'), fullPage: true });

await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'networkidle', timeout: 90000 });
await page.waitForSelector('#app-shell:not([hidden])', { timeout: 30000 });
await page.screenshot({ path: path.join(outDir, '07-mobile-chat.png'), fullPage: true });
await recordLayout('mobile_chat');
await page.locator('#menu-button').click();
await page.waitForSelector('#sidebar.open', { timeout: 10000 });
await page.screenshot({ path: path.join(outDir, '08-mobile-menu.png'), fullPage: true });
await recordLayout('mobile_menu');
report.checks.mobile_menu = true;

const admin = await context.newPage();
await admin.goto(base + '/admin', { waitUntil: 'networkidle', timeout: 90000 });
await admin.screenshot({ path: path.join(outDir, '09-admin-entry.png'), fullPage: true });
report.checks.admin_setup_text = (await admin.locator('body').innerText()).slice(0, 1500);

report.checks.answers_completed = report.answers.length;
report.checks.export_formats_completed = report.downloads.map((item) => item.name);
report.checks.page_error_count = report.page_errors.length;
const overflowing = Object.entries(report.checks.layout || {}).filter(([, value]) => value.horizontal_overflow);
report.checks.horizontal_overflow = overflowing.map(([name]) => name);
if (overflowing.length) throw new Error('Horizontal overflow: ' + overflowing.map(([name]) => name).join(', '));
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();