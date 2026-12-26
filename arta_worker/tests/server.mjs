import http from 'node:http';
import { loadNodeRuntime, createNodeFsMountHandler } from '@php-wasm/node';
import { PHP, PHPRequestHandler } from '@php-wasm/universal';

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const root = arg('root');
const port = Number(arg('port', '18011'));
const brainPort = Number(arg('brain-port', '18012'));
const processId = Number(arg('process-id', '71'));
if (!root) {
  console.error('Missing --root');
  process.exit(2);
}

const php = new PHP(await loadNodeRuntime('8.3', { emscriptenOptions: { processId } }));
await php.mount('/app', createNodeFsMountHandler(root, { cleanupNodesOnUnmount: false }));
try {
  if (php.isDir('/home/unsite')) {
    await php.rmdir('/home/unsite', { recursive: true });
  }
} catch {
  // Fresh runtime: nothing to reset.
}
// PHPRequestHandler otherwise keeps one cookie jar for the whole Node test
// process, leaking a logged-in identity into later requests. Use the actual
// Cookie header of each request so tests have browser-equivalent isolation.
const requestCookieStore = {
  current: '',
  rememberCookiesFromResponseHeaders() {},
  getCookieRequestHeader() { return this.current; },
};
const handler = new PHPRequestHandler({
  php,
  documentRoot: '/app',
  absoluteUrl: `http://127.0.0.1:${port}/arta-studio`,
  cookieStore: requestCookieStore,
  getFileNotFoundAction: () => ({ type: 'internal-redirect', uri: '/index.php' }),
});

const app = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (value) headers[key] = Array.isArray(value) ? value.join(', ') : value;
    }
    requestCookieStore.current = headers.cookie || '';
    const response = await handler.request({
      url: `http://127.0.0.1:${port}${req.url}`,
      method: req.method,
      headers,
      body: new Uint8Array(Buffer.concat(chunks)),
    });
    const outHeaders = {};
    for (const [key, value] of Object.entries(response.headers || {})) outHeaders[key] = value;
    res.writeHead(response.httpStatusCode || 200, outHeaders);
    res.end(Buffer.from(response.bytes || []));
  } catch (error) {
    res.writeHead(500);
    res.end(`Server error: ${error.message}`);
  }
});

const brain = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  let payload = {};
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString() || '{}');
  } catch {
    payload = {};
  }
  const last = (payload.messages || []).filter((message) => message.role === 'user').pop();
  const answer = `پاسخ واقعی Worker آزمایشی برای: ${last ? last.content : 'پیام'}`;
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ answer, result: { brain: 'local-integration-brain' } }));
});

app.listen(port, '127.0.0.1', () => console.log(`APP_READY ${port}`));
brain.listen(brainPort, '127.0.0.1', () => console.log(`BRAIN_READY ${brainPort}`));