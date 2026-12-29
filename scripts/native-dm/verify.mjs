// Run a real Seedit build with disposable identities, two M1 stores and an
// empty, offline PKC network. No production mailboxes or browser profiles.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { runDiscussion } from './discussion.mjs';
import { runDisabled } from './disabled.mjs';
import { runInterrupted } from './interrupted.mjs';

process.umask(0o077);
const execute = promisify(execFile);
const cwd = resolve(import.meta.dirname, '../..');
const chat = resolve(cwd, process.env.BITSOCIAL_CHAT_REPO || '../bitsocial-chat', 'prototypes/native-dm');
const engine = process.argv[2] || 'chrome';
const scenario = process.argv[3] || 'discussion';
if (!['discussion', 'offline', 'classic', 'disabled', 'install', 'rollback', 'legacy', 'interrupted'].includes(scenario)) throw new Error('Unknown scenario');
if (scenario === 'install' && engine !== 'chrome') throw new Error('The delayed installation regression uses Chromium');
if (!['chrome', 'firefox', 'webkit'].includes(engine)) throw new Error('Expected chrome, firefox or webkit');
const serve = async (options) => (await import(join(chat, 'mailbox/server.mjs'))).serve(options);
const stop = new AbortController();
for (const [signal, code] of Object.entries({ SIGHUP: 129, SIGINT: 130, SIGTERM: 143 })) {
  process.on(signal, () => {
    process.exitCode = code;
    stop.abort();
  });
}
const scratch = await mkdtemp(join(tmpdir(), 'seedit-m2-'));
const appOrigin = 'http://127.0.0.1:18562';
const root = join(cwd, scenario === 'disabled' ? 'build' : '.cache/build-m2');
const rollback = scenario === 'rollback' || scenario === 'legacy';
const legacyRoot = join(cwd, '.cache/build-before-m2');
const evidence = join(cwd, '.codex/runs/native-dm-m2', engine);
const session = 'm2-' + randomBytes(5).toString('hex');
const control = randomBytes(32).toString('hex');
const hosts = [18787, 18788].map((port) => ({
  port,
  filename: join(scratch, port + '.sqlite'),
  appOrigin,
  registration: randomBytes(32).toString('hex'),
}));
const services = [];
const published = new Set();
const installing = scenario === 'install' ? Promise.withResolvers() : undefined;
let delayedShell;
let staticOffline = false;
let missingIllustrations = 0;
let unavailable = '';
let refused = 0;
let fixture;
const mediaTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const readMail = (filename, markers) => {
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    const rows = db.prepare('SELECT proof FROM inbox WHERE proof IS NOT NULL').all();
    if (rows.some(({ proof }) => markers.some((marker) => proof.includes(marker)))) throw new Error('plaintext in transit');
    return rows.length;
  } finally {
    db.close();
  }
};

const action = async ({ op, author, markers = [], title, stage, sequence = 1, chunk }) => {
  switch (op) {
    case 'download': {
      if (scenario !== 'interrupted' || !['dm-runtime', 'direct-messages', ''].includes(chunk)) throw new Error('Unknown chunk');
      unavailable = chunk;
      const count = refused;
      refused = 0;
      return count;
    }
    case 'install':
      installing.resolve();
      return true;
    case 'delay-shell':
      delayedShell = { started: Promise.withResolvers(), resume: Promise.withResolvers() };
      return true;
    case 'waiting-for-shell':
      return Promise.race([delayedShell.started.promise, delay(12000, false, { ref: false })]);
    case 'resume-shell':
      delayedShell.resume.resolve();
      return true;
    case 'init':
      return { rpc: fixture.endpoint, hosts: hosts.map(({ port, registration }) => ({ origin: 'http://127.0.0.1:' + port, registration })) };
    case 'step':
      console.log('  ' + stage);
      return true;
    case 'profile': {
      if (!/^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(author)) throw new Error('Invalid public key');
      const read = async () => (await fixture.reader.getCommunity({ address: author })).raw.communityIpfs;
      let record = await read();
      // The public reader can lag behind Seedit's view of its own new post.
      const deadline = Date.now() + 18000;
      const current = () => record.suggested?.bitsocialChat?.sequence === sequence && (!title || JSON.stringify(record).includes(title));
      while (!current() && Date.now() < deadline) {
        await delay(500);
        record = await read();
      }
      if (!current()) throw new Error('Public profile did not converge');
      published.add(author);
      const route = record.suggested?.bitsocialChat;
      return {
        owner: record.anchor?.publicKey === author && record.roles?.[author]?.role === 'owner',
        origin: route?.origin,
        enabled: route?.enabled,
        found: title && JSON.stringify(record).includes(title),
      };
    }
    case 'counts':
      return hosts.map(({ filename }) => readMail(filename, markers));
    case 'stop':
      await services[1].close();
      services[1] = undefined;
      return true;
    case 'restart':
      services[1] ??= await serve(hosts[1]);
      return true;
    case 'outage':
      staticOffline = true;
      for (const service of services.splice(0)) await service.close();
      return true;
    case 'restore':
      for (const host of hosts) services.push(await serve(host));
      staticOffline = false;
      return true;
    case 'scan':
      // These test authors never interacted publicly. Publishing the mailbox
      // route must not add another author's address to their signed profiles.
      for (const author of published) {
        const record = JSON.stringify((await fixture.reader.getCommunity({ address: author })).raw.communityIpfs);
        for (const contact of published) {
          if (contact !== author && record.includes(contact)) throw new Error('Private contact in public profile');
        }
      }
      return fixture.checkBlocks(title, markers);
    default:
      throw new Error('Unknown fixture command');
  }
};

// The control endpoint is only for the test runner. It is not bundled or
// reachable by another site's JS. Never expose the test credentials as assets.
const server = createServer(async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  try {
    if (req.headers.host !== new URL(appOrigin).host) throw new Error('Unexpected origin');
    if (req.url === '/fixture' && req.method === 'POST' && req.headers['x-fixture'] === control && !req.headers.origin) {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(await action(JSON.parse(body))));
    }
    if (staticOffline) return req.socket.destroy();
    const file = new URL(req.url, appOrigin).pathname;
    // A worker-controlled WebKit navigation can bypass page interception.
    // Withhold the large optional 404 artwork on the actual test origin.
    if (scenario === 'disabled' && file.startsWith('/assets/not-found/')) {
      missingIllustrations++;
      res.writeHead(404);
      return res.end();
    }
    if (unavailable && file.startsWith('/assets/' + unavailable + '-') && file.endsWith('.js')) {
      refused++;
      res.writeHead(503, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
      return res.end('Temporary outage');
    }
    if (installing && file === '/idle.html') {
      res.setHeader('content-type', 'text/html');
      return res.end('<title>Waiting for worker upgrade</title>');
    }
    if (file === '/sw.js') await installing?.promise;
    if (delayedShell && file === '/index.html') {
      delayedShell.started.resolve(true);
      await delayedShell.resume.promise;
    }
    const release = req.headers['x-seedit-release'];
    const directory = scenario === 'legacy' && release === 'legacy' ? legacyRoot : rollback && release === 'stock' ? join(cwd, 'build') : root;
    const target = resolve(directory, '.' + (file === '/' ? '/index.html' : file));
    if (req.method !== 'GET' || !target.startsWith(directory + sep)) throw new Error('Unknown asset');
    const bytes = await readFile(target);
    res.setHeader('cache-control', file.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    // Browser routing would interfere with service worker navigation in some engines.
    // Keep requests on loopback even when testing the real worker without interception.
    const sockets = fixture ? new URL(fixture.endpoint).origin : '';
    res.setHeader(
      'content-security-policy',
      "connect-src 'self' " +
        sockets +
        " http://127.0.0.1:18787 http://127.0.0.1:18788; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'self'; form-action 'self'; font-src 'self' data:; worker-src 'self' blob:",
    );
    res.setHeader('content-type', mediaTypes[extname(target)] ?? 'application/octet-stream');
    res.end(bytes);
  } catch (error) {
    if (req.url === '/fixture') console.error('Test control failed', error.code ?? error.name);
    res.writeHead(404).end();
  }
});

const pw = async (command, args, signal) => {
  const { stdout } = await execute(command, args, { cwd, maxBuffer: 8 * 1024 * 1024, timeout: 240_000, signal }).catch((error) => {
    throw new Error('Failed to run ' + command + ' (' + error.code + ') ' + String(error.stderr).slice(0, 300));
  });
  return stdout;
};

let opening = false;
let opened = false;
try {
  console.log('Verifying ' + scenario + ' in ' + root + ' with ' + engine + ' on ' + appOrigin);
  await readFile(join(root, 'index.html'));
  if (rollback) await readFile(join(cwd, 'build/index.html'));
  if (scenario === 'legacy') {
    await readFile(join(legacyRoot, 'index.html'));
    const assets = await readdir(join(legacyRoot, 'assets'));
    if (assets.some((name) => /^(dm-|bitsocial_chat|native-dm-sdk|mail-client)/.test(name))) throw new Error('Expected Seedit before M2');
  }
  await mkdir(evidence, { recursive: true });
  if (scenario === 'disabled') {
    const assets = await readdir(join(root, 'assets'));
    if (assets.some((name) => /^(?:bitsocial_chat|native-dm-sdk|mail-client|dm-runtime|dm-entry|dm-unread|direct-messages)/.test(name)))
      throw new Error('Stock build contains optional native DM assets');
    for (const name of assets.filter((name) => name.endsWith('.js'))) {
      const js = await readFile(join(root, 'assets', name), 'utf8');
      if (/dm_(?:requests|messages?|title|resume)\b|\/inbox\/(?:messages|requests)\b|\/m1\/route\b/.test(js))
        throw new Error('Stock build retained private UI or mailbox protocol in ' + name);
    }
  } else if (scenario !== 'interrupted') {
    const { network } = await import(join(chat, 'scripts/m1/network.mjs'));
    fixture = await network();
    for (const host of hosts) services.push(await serve(host));
  }
  server.listen(18562, '127.0.0.1');
  await once(server, 'listening');
  // Firefox discards control across navigations in a private window. The
  // macOS Playwright WebKit build cannot read Cache Storage in a disk profile.
  const profile = scenario === 'offline' && engine === 'firefox' ? ['--profile=' + join(scratch, 'seedit-browser')] : [];
  // Let the wrapper finish acquiring its slot before closing the exact
  // session. Only interrupt the run itself, never the cleanup command.
  stop.signal.throwIfAborted();
  opening = true;
  await pw('./scripts/pw-session.sh', ['open', '--wait=150', session, 'about:blank', '--browser=' + engine, ...profile]);
  opened = true;
  const options = { appOrigin, control, evidence, scenario };
  // The installed CLI accepts run-code as a positional function argument.
  const flow = scenario === 'disabled' ? runDisabled : scenario === 'interrupted' ? runInterrupted : runDiscussion;
  const source = 'async page => (' + flow.toString() + ')(page, ' + JSON.stringify(options) + ')';
  stop.signal.throwIfAborted();
  const output = await pw('playwright-cli', ['-s=' + session, 'run-code', source], stop.signal);
  const result = output.split('### Ran Playwright code')[0].trim();
  if (!result.includes('"passed":true')) throw new Error(result.replaceAll(control, '[fixture]').slice(0, 1800));
  if (scenario === 'disabled') {
    if (!missingIllustrations) throw new Error('The removed-route illustration check did not run');
    console.log('Missing optional illustrations handled:', missingIllustrations);
  }
  console.log(result);
} catch (error) {
  if (!stop.signal.aborted) throw error;
} finally {
  installing?.resolve();
  delayedShell?.resume.resolve();
  try {
    if (opened || (opening && stop.signal.aborted)) await pw('./scripts/pw-session.sh', ['close', session]);
  } finally {
    server.close();
    server.closeAllConnections();
    try {
      const closed = await Promise.allSettled([...services.map((service) => service?.close()), fixture?.close()]);
      if (closed.some((result) => result.status === 'rejected')) throw new Error('Verification shutdown failed. Check this run’s local services.');
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}
