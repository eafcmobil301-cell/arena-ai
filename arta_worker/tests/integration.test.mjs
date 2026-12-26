import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const PUBLIC = path.join(ROOT, 'arta_public');
const CONNECTOR = path.join(ROOT, 'arta_worker', 'connector.php');

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function copyTree(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.name === 'dist' || entry.name === 'data') continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else fs.copyFileSync(from, to);
  }
}

async function waitFor(url, timeoutMs = 30000) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.status === 200) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw lastError || new Error(`Timed out waiting for ${url}`);
}

async function request(base, route, { method = 'GET', body = null, cookie = '', headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (body !== null) requestHeaders['Content-Type'] = 'application/json';
  if (cookie) requestHeaders.Cookie = cookie;
  const response = await fetch(base + route, {
    method,
    headers: requestHeaders,
    body: body === null ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: response.status, text, data, headers: response.headers };
}

function runConnector(configPath, port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      path.join(HERE, 'connector.mjs'),
      '--source', CONNECTOR,
      '--config', configPath,
      '--process-id', String(100 + (process.pid % 1000) + port),
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Connector timed out\n${stdout}\n${stderr}`));
    }, 60000);
    child.on('error', reject);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

test('real Connector completes an app-authored message in the same Job and conversation', async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'simorgh-worker-test-'));
  const appRoot = path.join(work, 'app');
  copyTree(PUBLIC, appRoot);
  fs.writeFileSync(path.join(appRoot, 'write-key.php'), `<?php
require_once '/app/bootstrap.php';
file_put_contents(arta_data_dir() . '/agent-key', 'integration-global-key');
echo 'KEY_WRITTEN';
`);
  const apk = path.join(ROOT, 'arta_studio', 'static', 'downloads', 'Simorgh-Studio.apk');
  if (fs.existsSync(apk)) {
    fs.mkdirSync(path.join(appRoot, 'static', 'downloads'), { recursive: true });
    fs.copyFileSync(apk, path.join(appRoot, 'static', 'downloads', 'Simorgh-Studio.apk'));
  }

  const port = await freePort();
  const brainPort = await freePort();
  const server = spawn(process.execPath, [
    path.join(HERE, 'server.mjs'),
    '--root', appRoot,
    '--port', String(port),
    '--brain-port', String(brainPort),
    '--process-id', String(200 + (process.pid % 1000)),
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  server.stdout.on('data', (chunk) => { serverLog += chunk; });
  server.stderr.on('data', (chunk) => { serverLog += chunk; });
  t.after(() => {
    server.kill('SIGTERM');
    fs.rmSync(work, { recursive: true, force: true });
  });

  const origin = `http://127.0.0.1:${port}`;
  const base = `${origin}/arta-studio`;
  await waitFor(`${base}/api/health`);

  const keyResponse = await fetch(`${origin}/write-key.php`);
  assert.equal(keyResponse.status, 200);
  assert.match(await keyResponse.text(), /KEY_WRITTEN/);

  let response = await request(base, '/api/auth/register', {
    method: 'POST',
    body: { name: 'کاربر یکپارچه‌سازی', email: 'integration@example.com', password: 'StrongPass123!' },
  });
  assert.equal(response.status, 201, response.text);
  const auth = response.data;
  const cookieHeader = response.headers.get('set-cookie') || '';
  const session = (cookieHeader.match(/simorgh_session=([a-f0-9]{64})/) || [])[1];
  assert.ok(session, `session cookie missing: ${cookieHeader}`);
  const cookie = `simorgh_session=${session}`;
  const csrf = auth.csrf;

  response = await request(base, '/api/conversations', {
    method: 'POST',
    body: { model: 'simorgh-1' },
    cookie,
    headers: { 'X-CSRF-Token': csrf },
  });
  assert.equal(response.status, 201, response.text);
  const conversation = response.data.conversation;

  response = await request(base, `/api/conversations/${conversation.id}/messages`, {
    method: 'POST',
    body: { content: 'پیام واقعی کاربر از اپ به Worker' },
    cookie,
    headers: { 'X-CSRF-Token': csrf },
  });
  assert.equal(response.status, 201, response.text);
  const requestId = response.data.request_id;
  assert.ok(requestId);

  const config = {
    base_url: base,
    agent_id: 'worker-integration',
    name: 'سیمرغ Worker Integration',
    capacity: 1,
    agent_key: 'integration-global-key',
    agent_token: '',
    verify_tls: false,
    poll_interval: 1,
    heartbeat_interval: 2,
    lease_renew_interval: 2,
    brain: 'http',
    brain_url: `http://127.0.0.1:${brainPort}/brain`,
    brain_api_key: '',
    brain_model: 'simorgh-1',
    brain_timeout: 30,
    state_file: '/worker-config/state.json',
    log_file: '/worker-config/worker.log',
    max_runtime: 0,
  };
  const configPath = path.join(work, 'worker.json');
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

  const connector = await runConnector(configPath, port);
  assert.equal(connector.code, 0, `${connector.stdout}\n${connector.stderr}\n${serverLog}`);
  assert.match(connector.stdout, /با پاسخ واقعی brain کامل شد/);

  response = await request(base, `/api/conversations/${conversation.id}`, { cookie });
  assert.equal(response.status, 200, response.text);
  const messages = response.data.messages;
  assert.equal(messages.length, 2, JSON.stringify(messages));
  assert.equal(messages[0].request_id, requestId);
  assert.equal(messages[1].role, 'assistant');
  assert.equal(messages[1].request_id, requestId);
  assert.match(messages[1].content, /پیام واقعی کاربر از اپ به Worker/);

  const state = JSON.parse(fs.readFileSync(path.join(work, 'state.json'), 'utf8'));
  assert.ok(state.agent_token);
  response = await request(base, '/api/agent/status', {
    headers: {
      'X-Simorgh-Agent-Id': state.agent_id,
      'X-Simorgh-Agent-Token': state.agent_token,
    },
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.agent.online, true);
  assert.equal(response.data.stats.completed_total, 1);
  assert.equal(response.data.dispatcher.online_workers, 1);

  response = await request(base, '/api/health');
  assert.equal(response.data.brain.online, true, response.text);
  assert.equal(response.data.dispatcher.online_workers, 1, response.text);

  if (fs.existsSync(apk)) {
    const download = await fetch(`${base}/static/downloads/Simorgh-Studio.apk`);
    assert.equal(download.status, 200);
    const bytes = Buffer.from(await download.arrayBuffer());
    assert.equal(bytes.length, fs.statSync(apk).size);
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), crypto.createHash('sha256').update(fs.readFileSync(apk)).digest('hex'));
  }
});
test('admin Worker brain settings store a secret without returning it to the browser', async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'simorgh-admin-test-'));
  const appRoot = path.join(work, 'app');
  copyTree(PUBLIC, appRoot);
  fs.writeFileSync(path.join(appRoot, 'admin-code.php'), `<?php
require_once '/app/bootstrap.php';
$path = arta_data_dir() . '/admin-setup-code.txt';
echo is_file($path) ? file_get_contents($path) : '';
`);
  const port = await freePort();
  const brainPort = await freePort();
  const server = spawn(process.execPath, [
    path.join(HERE, 'server.mjs'),
    '--root', appRoot,
    '--port', String(port),
    '--brain-port', String(brainPort),
    '--process-id', String(300 + (process.pid % 1000)),
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => {
    server.kill('SIGTERM');
    fs.rmSync(work, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}/arta-studio`;
  await waitFor(`${base}/api/health`);

  let response = await request(base, '/api/admin/setup-state');
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.setup_required, true);

  const codeResponse = await fetch(`http://127.0.0.1:${port}/arta-studio/admin-code.php`);
  const setupCode = (await codeResponse.text()).trim();
  assert.match(setupCode, /^[A-F0-9]{24}$/);

  response = await request(base, '/api/admin/setup', {
    method: 'POST',
    body: {
      username: 'simorgh-test-admin',
      password: 'Admin-Test-Pass123!',
      setup_code: setupCode,
    },
  });
  assert.equal(response.status, 201, response.text);
  const adminCookie = `simorgh_admin=${(response.headers.get('set-cookie').match(/simorgh_admin=([a-f0-9]{64})/) || [])[1]}`;
  const adminCsrf = response.data.csrf;
  assert.ok(adminCsrf);

  response = await request(base, '/api/admin/settings', {
    method: 'POST',
    cookie: adminCookie,
    headers: { 'X-CSRF-Token': adminCsrf },
    body: {
      worker_brain: {
        provider: 'openrouter',
        base_url: 'https://openrouter.ai/api/v1/chat/completions',
        api_key: 'integration-secret-key',
        model: 'openai/gpt-4o-mini',
        model_pro: 'openai/gpt-4o',
        model_pro_max: 'openai/gpt-4o',
      },
    },
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.settings.worker_brain.api_key_configured, true);
  assert.equal(Object.hasOwn(response.data.settings.worker_brain, 'api_key'), false);

  response = await request(base, '/api/admin/settings', { cookie: adminCookie });
  assert.equal(response.status, 200, response.text);
  assert.doesNotMatch(response.text, /integration-secret-key/);
  assert.equal(response.data.settings.worker_brain.api_key_configured, true);
  assert.equal(Object.hasOwn(response.data.settings.worker_brain, 'api_key'), false);

  response = await request(base, '/api/admin/settings', {
    method: 'POST',
    cookie: adminCookie,
    headers: { 'X-CSRF-Token': adminCsrf },
    body: { worker_brain: { api_key: '' } },
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.settings.worker_brain.api_key_configured, true, 'blank key must preserve the saved key');

  response = await request(base, '/api/admin/settings', {
    method: 'POST',
    cookie: adminCookie,
    headers: { 'X-CSRF-Token': adminCsrf },
    body: { worker_brain: { clear_api_key: true } },
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.settings.worker_brain.api_key_configured, false);
});
test('tool-using Agent Bridge routes a real command and returns a private artifact', async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'simorgh-tool-bridge-test-'));
  const appRoot = path.join(work, 'app');
  copyTree(PUBLIC, appRoot);
  fs.writeFileSync(path.join(appRoot, 'write-key.php'), `<?php
require_once '/app/bootstrap.php';
file_put_contents(arta_data_dir() . '/agent-key', 'integration-global-key');
echo 'KEY_WRITTEN';
`);
  const port = await freePort();
  const brainPort = await freePort();
  const server = spawn(process.execPath, [
    path.join(HERE, 'server.mjs'),
    '--root', appRoot,
    '--port', String(port),
    '--brain-port', String(brainPort),
    '--process-id', String(500 + (process.pid % 1000)),
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  server.stdout.on('data', (chunk) => { serverLog += chunk; });
  server.stderr.on('data', (chunk) => { serverLog += chunk; });
  t.after(() => {
    server.kill('SIGTERM');
    fs.rmSync(work, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${port}`;
  const base = `${origin}/arta-studio`;
  await waitFor(`${base}/api/health`);
  assert.equal(await (await fetch(`${origin}/write-key.php`)).text(), 'KEY_WRITTEN');
  const agentHeaders = { 'X-Simorgh-Agent-Key': 'integration-global-key' };

  let response = await request(base, '/api/agent-bridge/heartbeat', {
    method: 'POST', body: {}, headers: agentHeaders,
  });
  assert.equal(response.status, 200, response.text);

  response = await request(base, '/api/auth/register', {
    method: 'POST',
    body: { name: 'کاربر پل ابزارمند', email: 'tool-bridge@example.com', password: 'StrongPass123!' },
  });
  assert.equal(response.status, 201, response.text);
  const auth = response.data;
  const session = (response.headers.get('set-cookie').match(/simorgh_session=([a-f0-9]{64})/) || [])[1];
  const cookie = `simorgh_session=${session}`;
  const csrf = auth.csrf;
  response = await request(base, '/api/conversations', {
    method: 'POST', body: { model: 'simorgh-1' }, cookie,
    headers: { 'X-CSRF-Token': csrf },
  });
  assert.equal(response.status, 201, response.text);
  const conversation = response.data.conversation;

  response = await request(base, `/api/conversations/${conversation.id}/messages`, {
    method: 'POST',
    body: { content: 'یک تصویر واقعی بساز و در همین گفتگو بفرست', file_ids: [] },
    cookie,
    headers: { 'X-CSRF-Token': csrf },
  });
  assert.equal(response.status, 201, response.text);
  assert.equal(response.data.route, 'assistant', response.text);
  const requestId = response.data.request_id;
  const jobId = response.data.job.id;

  response = await request(base, '/api/agent-bridge/inbox', { headers: agentHeaders });
  assert.equal(response.status, 200, response.text);
  assert.ok(response.data.requests.some((item) => item.id === requestId && item.job_id === jobId));

  response = await request(base, `/api/agent-bridge/requests/${requestId}/claim`, {
    method: 'POST', body: {}, headers: agentHeaders,
  });
  assert.equal(response.status, 200, response.text);

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const form = new FormData();
  form.append('request_id', requestId);
  form.append('name', 'tool-result.png');
  form.append('kind', 'image');
  form.append('media', JSON.stringify({ width: 1, height: 1, is_image: true }));
  form.append('file', new Blob([png], { type: 'image/png' }), 'tool-result.png');
  const upload = await fetch(`${base}/api/agent-bridge/artifacts`, {
    method: 'POST', headers: agentHeaders, body: form,
  });
  const uploadText = await upload.text();
  assert.equal(upload.status, 201, uploadText);
  const file = JSON.parse(uploadText).file;
  assert.ok(file.url.endsWith(`/api/files/${file.id}`));

  response = await request(base, `/api/agent-bridge/requests/${requestId}/respond`, {
    method: 'POST',
    body: {
      answer: 'تصویر واقعی ساخته شد و در همین گفت‌وگو پیوست شد.',
      result: { summary: 'یک تصویر PNG واقعی', primary: file, artifacts: [file] },
    },
    headers: agentHeaders,
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.request.status, 'completed');

  response = await request(base, `/api/jobs/${jobId}`, { cookie });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.job.status, 'completed', response.text);
  assert.equal(response.data.job.result.bridge.route, 'assistant');
  assert.equal(response.data.job.result.primary.id, file.id);

  response = await request(base, `/api/conversations/${conversation.id}`, { cookie });
  const messages = response.data.messages;
  assert.equal(messages.length, 2, JSON.stringify(messages));
  assert.equal(messages[1].role, 'assistant');
  assert.equal(messages[1].result.primary.id, file.id);

  const download = await fetch(`${origin}${file.url}`, { headers: { Cookie: cookie } });
  const bytes = Buffer.from(await download.arrayBuffer());
  assert.equal(download.status, 200, serverLog);
  assert.deepEqual(bytes, png);
});
