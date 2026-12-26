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

test('Agent manager assigns least-busy Agents, preserves context and reports staged artifacts', async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'simorgh-manager-progress-test-'));
  const appRoot = path.join(work, 'app');
  copyTree(PUBLIC, appRoot);
  fs.writeFileSync(path.join(appRoot, 'write-key.php'), `<?php
require_once '/app/bootstrap.php';
file_put_contents(arta_data_dir() . '/agent-key', 'integration-global-key-0123456789abcdef');
echo 'KEY_WRITTEN';
`);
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
    '--process-id', String(700 + (process.pid % 1000)),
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
  const agentHeaders = { 'X-Simorgh-Agent-Key': 'integration-global-key-0123456789abcdef' };

  await request(base, '/api/admin/setup-state');
  const setupCode = (await (await fetch(`${base}/admin-code.php`)).text()).trim();
  let response = await request(base, '/api/admin/setup', {
    method: 'POST',
    body: { username: 'simorgh-manager-admin', password: 'Admin-Test-Pass123!', setup_code: setupCode },
  });
  assert.equal(response.status, 201, response.text);
  const adminCookie = `simorgh_admin=${(response.headers.get('set-cookie').match(/simorgh_admin=([a-f0-9]{64})/) || [])[1]}`;
  const adminHeaders = { 'X-CSRF-Token': response.data.csrf };

  async function createAgent(id, name, capacity, manager, bridge) {
    const created = await request(base, '/api/admin/agents', {
      method: 'POST', cookie: adminCookie, headers: adminHeaders,
      body: { id, name, capacity, is_manager: manager, bridge_enabled: bridge },
    });
    assert.equal(created.status, 201, created.text);
    assert.ok(created.data.agent_token);
    return { agent: created.data.agent, token: created.data.agent_token };
  }

  const manager = await createAgent('manager-agent', 'سیمرغ ایجنت مدیر', 2, true, true);
  const busyWorker = await createAgent('busy-worker', 'ایجنت مشغول', 1, false, true);
  const freeWorker = await createAgent('free-worker', 'ایجنت آزاد', 1, false, true);
  assert.equal(manager.agent.is_manager, true);
  assert.equal(manager.agent.bridge_enabled, true);
  assert.equal(busyWorker.agent.is_manager, false);

  const managerApiHeaders = {
    'X-Simorgh-Agent-Id': 'manager-agent',
    'X-Simorgh-Agent-Token': manager.token,
  };
  response = await request(base, '/api/admin/agents', { headers: managerApiHeaders });
  assert.equal(response.status, 200, response.text);
  assert.ok(response.data.agents.some((agent) => agent.id === 'free-worker'));

  response = await request(base, '/api/admin/agent-login', {
    method: 'POST', body: { agent_id: 'manager-agent', agent_token: manager.token },
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.role, 'agent_manager');
  assert.ok(response.data.csrf);
  const managerCookie = `simorgh_admin=${(response.headers.get('set-cookie').match(/simorgh_admin=([a-f0-9]{64})/) || [])[1]}`;
  response = await request(base, '/api/admin/me', { cookie: managerCookie });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.authenticated, true);
  assert.equal(response.data.auth_type, 'agent');
  assert.equal(response.data.agent_id, 'manager-agent');

  response = await request(base, '/api/admin/agents', {
    headers: { 'X-Simorgh-Agent-Id': 'busy-worker', 'X-Simorgh-Agent-Token': busyWorker.token },
  });
  assert.equal(response.status, 403, response.text);

  async function heartbeat(id, capacity, activeJobs) {
    const beat = await request(base, '/api/agent-bridge/heartbeat', {
      method: 'POST', headers: agentHeaders,
      body: { agent_id: id, name: id, capacity, active_jobs: activeJobs, bridge_enabled: true },
    });
    assert.equal(beat.status, 200, beat.text);
  }
  await heartbeat('manager-agent', 2, 0);
  await heartbeat('busy-worker', 1, 1);
  await heartbeat('free-worker', 1, 0);

  response = await request(base, '/api/auth/register', {
    method: 'POST',
    body: { name: 'کاربر مدیر ایجنت', email: 'manager-progress@example.com', password: 'StrongPass123!' },
  });
  assert.equal(response.status, 201, response.text);
  const auth = response.data;
  const session = (response.headers.get('set-cookie').match(/simorgh_session=([a-f0-9]{64})/) || [])[1];
  const cookie = `simorgh_session=${session}`;
  const csrf = auth.csrf;
  response = await request(base, '/api/conversations', {
    method: 'POST', body: { model: 'simorgh-1' }, cookie, headers: { 'X-CSRF-Token': csrf },
  });
  assert.equal(response.status, 201, response.text);
  const conversation = response.data.conversation;

  async function send(content) {
    const sent = await request(base, `/api/conversations/${conversation.id}/messages`, {
      method: 'POST', body: { content, file_ids: [] }, cookie, headers: { 'X-CSRF-Token': csrf },
    });
    assert.equal(sent.status, 201, sent.text);
    assert.equal(sent.data.route, 'assistant', sent.text);
    return sent.data;
  }
  async function inbox(agentId) {
    const result = await request(base, `/api/agent-bridge/inbox?agent_id=${encodeURIComponent(agentId)}`, {
      headers: { ...agentHeaders, 'X-Simorgh-Agent-Id': agentId },
    });
    assert.equal(result.status, 200, result.text);
    return result.data.requests || [];
  }

  const first = await send('عدد مورد علاقهٔ من ۴۲ است؛ آن را به خاطر بسپار.');
  const second = await send('یک تصویر یک پیکسلی واقعی بساز.');
  const assigned = [...await inbox('manager-agent'), ...await inbox('free-worker')];
  const busyInbox = await inbox('busy-worker');
  assert.equal(busyInbox.length, 0, 'an Agent at capacity must not receive a Job');
  assert.deepEqual(
    assigned.map((item) => item.id).sort(),
    [first.request_id, second.request_id].sort(),
    'each command must go to exactly one available Agent'
  );
  assert.notEqual(assigned[0].id, assigned[1].id);
  assert.equal(new Set(assigned.map((item) => item.assigned_agent_id)).size, 2, 'load must be spread across least-busy Agents');

  const targetRequest = assigned.find((item) => item.id === second.request_id);
  assert.ok(targetRequest, JSON.stringify(assigned));
  const owner = targetRequest.assigned_agent_id;
  const ownerHeaders = { ...agentHeaders, 'X-Simorgh-Agent-Id': owner };
  response = await request(base, `/api/agent-bridge/requests/${second.request_id}/claim`, {
    method: 'POST', body: {}, headers: ownerHeaders,
  });
  assert.equal(response.status, 200, response.text);

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const pngPath = path.join(work, 'staged-result.png');
  fs.writeFileSync(pngPath, png);
  const keyPath = path.join(work, 'agent-key');
  fs.writeFileSync(keyPath, 'integration-global-key-0123456789abcdef\n');
  const progressRun = await new Promise((resolve) => {
    const child = spawn('python3', [
      path.join(ROOT, 'scripts', 'simorgh_agent_progress.py'),
      '--request-id', second.request_id,
      '--agent-id', owner,
      '--base-url', base,
      '--agent-key-file', keyPath,
      '--stage', 'image',
      '--message', 'در حال ساخت تصویر واقعی با ابزار Agent…',
      '--progress', '0.58',
      '--artifact', pngPath,
    ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('exit', (code) => resolve({ code, stdout, stderr }));
  });
  assert.equal(progressRun.code, 0, `${progressRun.stdout}\n${progressRun.stderr}\n${serverLog}`);
  const progressPayload = JSON.parse(progressRun.stdout);
  assert.equal(progressPayload.stage, 'image');
  assert.ok(progressPayload.preview_files[0].url);

  response = await request(base, `/api/jobs/${second.job.id}`, { cookie });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.job.status, 'running');
  assert.equal(response.data.job.stage, 'image');
  assert.match(response.data.job.message, /ساخت تصویر واقعی/);
  assert.ok(response.data.job.progress >= 0.58);
  assert.ok(response.data.job.stages.some((stage) => stage.stage === 'image'));
  assert.equal(response.data.job.preview.primary.id, progressPayload.preview_files[0].id);

  const artifact = {
    id: progressPayload.preview_files[0].id,
    name: 'staged-result.png',
    kind: 'image',
    url: progressPayload.preview_files[0].url,
    size_bytes: png.length,
  };
  response = await request(base, `/api/agent-bridge/requests/${second.request_id}/respond`, {
    method: 'POST', headers: ownerHeaders,
    body: {
      agent_id: owner,
      answer: 'تصویر ساخته شد؛ عدد مورد علاقه‌ات هم ۴۲ است.',
      result: { summary: 'تصویر واقعی و پاسخ در همان گفت‌وگو', primary: artifact, artifacts: [artifact] },
    },
  });
  assert.equal(response.status, 200, response.text);

  response = await request(base, `/api/conversations/${conversation.id}`, { cookie });
  assert.equal(response.status, 200, response.text);
  const messages = response.data.messages;
  assert.equal(messages.at(-1).role, 'assistant');
  assert.equal(messages.at(-1).result.primary.id, artifact.id);
  assert.ok(messages.at(-1).result.stages.some((stage) => stage.stage === 'image'));

  const followUp = await send('عدد مورد علاقهٔ من چند بود؟');
  let followUpRequest = null;
  for (const agentId of ['manager-agent', 'free-worker']) {
    const items = await inbox(agentId);
    const found = items.find((item) => item.id === followUp.request_id);
    if (found) followUpRequest = found;
  }
  assert.ok(followUpRequest, 'follow-up Job must be assigned to an available Agent');
  assert.equal(followUpRequest.conversation_id, conversation.id);
  assert.ok(followUpRequest.messages.length >= 3, JSON.stringify(followUpRequest.messages));
  assert.ok(followUpRequest.history.some((item) => item.role === 'user' && item.content.includes('۴۲')));
  assert.ok(followUpRequest.history.some((item) => item.role === 'assistant' && item.content.includes('۴۲')));
  assert.equal(followUpRequest.messages.at(-1).content, 'عدد مورد علاقهٔ من چند بود؟');

  const download = await fetch(`${origin}${artifact.url}`, { headers: { Cookie: cookie } });
  assert.equal(download.status, 200, serverLog);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), png);
});

test('admin panel APIs work as a whole for password admin and manager Agent', async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'simorgh-admin-panel-test-'));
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
    '--process-id', String(900 + (process.pid % 1000)),
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  server.stdout.on('data', (chunk) => { serverLog += chunk; });
  server.stderr.on('data', (chunk) => { serverLog += chunk; });
  t.after(() => {
    server.kill('SIGTERM');
    fs.rmSync(work, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}/arta-studio`;
  await waitFor(`${base}/api/health`);
  await request(base, '/api/admin/setup-state');
  const setupCode = (await (await fetch(`${base}/admin-code.php`)).text()).trim();
  const sections = [
    '/api/admin/dashboard',
    '/api/admin/agents',
    '/api/admin/dispatcher',
    '/api/admin/users',
    '/api/admin/tickets',
    '/api/admin/meetings',
    '/api/admin/subscriptions',
    '/api/admin/settings',
    '/api/admin/content',
    '/api/admin/audit',
  ];

  let response = await request(base, '/api/admin/setup', {
    method: 'POST',
    body: { username: 'simorgh-panel-admin', password: 'Admin-Test-Pass123!', setup_code: setupCode },
  });
  assert.equal(response.status, 201, response.text);
  const adminCookie = `simorgh_admin=${(response.headers.get('set-cookie').match(/simorgh_admin=([a-f0-9]{64})/) || [])[1]}`;
  const adminHeaders = { 'X-CSRF-Token': response.data.csrf };
  for (const section of sections) {
    response = await request(base, section, { cookie: adminCookie });
    assert.equal(response.status, 200, `${section}: ${response.text}\n${serverLog}`);
    assert.ok(response.data && typeof response.data === 'object');
  }

  response = await request(base, '/api/admin/agents', {
    method: 'POST', cookie: adminCookie, headers: adminHeaders,
    body: { id: 'panel-manager', name: 'مدیر پنل', capacity: 2, is_manager: true, bridge_enabled: true },
  });
  assert.equal(response.status, 201, response.text);
  const managerToken = response.data.agent_token;
  assert.ok(managerToken);
  response = await request(base, '/api/admin/agents', {
    method: 'POST', cookie: adminCookie, headers: adminHeaders,
    body: { id: 'panel-worker', name: 'کارگر پنل', capacity: 1, is_manager: false, bridge_enabled: true },
  });
  assert.equal(response.status, 201, response.text);
  const workerToken = response.data.agent_token;

  const managerHeaders = {
    'X-Simorgh-Agent-Id': 'panel-manager',
    'X-Simorgh-Agent-Token': managerToken,
  };
  for (const section of sections) {
    response = await request(base, section, { headers: managerHeaders });
    assert.equal(response.status, 200, `manager ${section}: ${response.text}\n${serverLog}`);
  }
  response = await request(base, '/api/admin/agents', {
    method: 'POST', headers: managerHeaders,
    body: { id: 'manager-created-agent', name: 'ایجنت ساختهٔ مدیر', capacity: 1 },
  });
  assert.equal(response.status, 201, response.text);
  assert.ok(response.data.agent_token);

  response = await request(base, '/api/admin/agent-login', {
    method: 'POST', body: { agent_id: 'panel-manager', agent_token: managerToken },
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.data.role, 'agent_manager');
  const managerCookie = `simorgh_admin=${(response.headers.get('set-cookie').match(/simorgh_admin=([a-f0-9]{64})/) || [])[1]}`;
  for (const section of sections) {
    response = await request(base, section, { cookie: managerCookie });
    assert.equal(response.status, 200, `manager cookie ${section}: ${response.text}\n${serverLog}`);
  }
  response = await request(base, '/api/admin/me', { cookie: managerCookie });
  assert.equal(response.data.auth_type, 'agent');
  assert.equal(response.data.agent_id, 'panel-manager');

  response = await request(base, '/api/admin/dashboard', {
    headers: { 'X-Simorgh-Agent-Id': 'panel-worker', 'X-Simorgh-Agent-Token': workerToken },
  });
  assert.equal(response.status, 403, response.text);
});
