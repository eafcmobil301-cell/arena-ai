import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadNodeRuntime, createNodeFsMountHandler } from '@php-wasm/node';
import { PHP } from '@php-wasm/universal';

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const source = arg('source');
const config = arg('config');
if (!source || !config) {
  console.error('Usage: node connector.mjs --source connector.php --config worker.json');
  process.exit(2);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'simorgh-connector-run-'));
const configDir = path.dirname(config);
// PHP CLI strips a shebang from the main script. The embedded runtime includes
// the Connector instead, so create an equivalent shebang-free test copy.
const connectorSource = fs.readFileSync(source, 'utf8').replace(/^#![^\n]*\n/, '');
fs.writeFileSync(path.join(work, 'connector.php'), connectorSource);

const php = new PHP(await loadNodeRuntime('8.3', {
  emscriptenOptions: { processId: Number(arg('process-id', '72')) },
}));
await php.mount('/worker', createNodeFsMountHandler(work, { cleanupNodesOnUnmount: false }));
await php.mount('/worker-config', createNodeFsMountHandler(configDir, { cleanupNodesOnUnmount: false }));

const code = `<?php
define('SIMORGH_WORKER_ALLOW_EMBEDDED', true);
$argv = ['connector.php', '--config', '/worker-config/${path.basename(config)}', '--once'];
$_SERVER['argv'] = $argv;
require '/worker/connector.php';
`;
const response = await php.run({ code });
const output = Buffer.from(response.bytes || []).toString();
process.stdout.write(output);
if (response.errors) process.stderr.write(response.errors);
process.exit(response.exitCode || 0);