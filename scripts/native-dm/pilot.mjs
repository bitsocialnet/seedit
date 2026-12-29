// Facilitated, single-machine trial only. No test-control endpoint, telemetry
// or public listener. The two disposable browser profiles share a trusted node.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

process.umask(0o077);
const cwd = resolve(import.meta.dirname, '../..');
const chat = resolve(cwd, process.env.BITSOCIAL_CHAT_REPO || '../bitsocial-chat', 'prototypes/native-dm');
const pin = (await readFile(join(import.meta.dirname, 'revision'), 'utf8')).trim();
const ports = [18787, 18788];
const origins = ports.map((port) => 'http://127.0.0.1:' + port);
const root = await realpath(join(cwd, '.cache/build-m2'));
const assets = await readdir(join(root, 'assets'));
const hasLocalOrigins = async () => {
  for (const name of assets.filter((name) => name.endsWith('.js'))) {
    if ((await readFile(join(root, 'assets', name), 'utf8')).includes(origins.join(','))) return true;
  }
  return false;
};
if (!assets.some((name) => /^bitsocial_chat_m0_bg-.*\.wasm$/.test(name)) || !(await hasLocalOrigins())) {
  throw new Error('Expected the local opt-in build with both loopback mailboxes. See docs/native-dm-pilot.md.');
}
// The node and host run from the sibling checkout, independent of the web bundle.
execFileSync('git', ['diff', '--quiet', pin, '--', 'scripts/m1/network.mjs', 'mailbox', 'web'], { cwd: chat });
const { network } = await import(pathToFileURL(join(chat, 'scripts/m1/network.mjs')));
const { serve } = await import(pathToFileURL(join(chat, 'mailbox/server.mjs')));
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const stop = Promise.withResolvers();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop.resolve);
const scratch = await mkdtemp(join(tmpdir(), 'seedit-private-pilot-'));
const hosts = [];
let node;
let appOrigin;
let policy;
const server = createServer(async (req, res) => {
  // Only serve regular app assets beneath the build. Credentials, databases
  // and moderator instructions live exclusively outside this directory.
  if (!policy || req.method !== 'GET' || 'http://' + req.headers.host !== appOrigin) return res.writeHead(404).end();
  try {
    const path = new URL(req.url, appOrigin).pathname;
    const file = await realpath(join(root, path === '/' ? 'index.html' : decodeURIComponent(path)));
    if (!file.startsWith(root + sep)) return res.writeHead(404).end();
    const bytes = await readFile(file);
    res.writeHead(200, {
      'content-type': mime[extname(file)] ?? 'application/octet-stream',
      'content-security-policy': policy,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    });
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  appOrigin = 'http://127.0.0.1:' + server.address().port;
  for (const [i, port] of ports.entries()) {
    const label = i === 0 ? 'A-modern' : 'B-classic';
    const registration = randomBytes(32).toString('hex');
    const host = await serve({ appOrigin, port, registration, filename: join(scratch, label + '.sqlite') });
    hosts.push(host);
    await writeFile(join(scratch, label + '.txt'), [host.origin, registration, ''].join('\n'), { flag: 'wx' });
  }
  node = await network();
  await writeFile(join(scratch, 'operator.txt'), node.endpoint + '\n', { flag: 'wx' });
  policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "connect-src 'self' " + new URL(node.endpoint).origin + ' ' + origins.join(' '),
  ].join('; ');
  console.log('Private pilot ready at', appOrigin + '/?ui=modern#/settings/advanced');
  console.log('Private operator and invitation files in', scratch);
  console.log('Use two fresh browser profiles. Follow docs/native-dm-pilot.md. Press Ctrl-C to stop and discard the servers and files.');
  await stop.promise;
} finally {
  server.close();
  server.closeAllConnections();
  try {
    const closed = await Promise.allSettled([...hosts.map((host) => host.close()), node?.close()]);
    if (closed.some((result) => result.status === 'rejected')) throw new Error('Pilot shutdown failed. Check this session’s local services.');
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
