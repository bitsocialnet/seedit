import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { promisify } from 'node:util';
import { getActivePortlessRouteHosts, getCurrentBranch, getPreferredPortlessAppName, sanitizeLabel, usePortless } from './local-server-utils.mjs';

function candidateUrls() {
  if (!usePortless) return [`http://localhost:${Number(process.env.PORT) || 3000}`];

  // A busy canonical route puts master/main and detached worktrees on branch routes too.
  // Look up existing routes, since asking the launcher for a free one would skip our server.
  const urls = new Set([`https://${getPreferredPortlessAppName(new Set())}.localhost`]);
  const label = sanitizeLabel(getCurrentBranch() || 'current');
  const branchHost = new RegExp(`^${label}\\.seedit(?:-[0-9]+)?\\.localhost$`);
  for (const host of getActivePortlessRouteHosts()) {
    if (branchHost.test(host)) urls.add('https://' + host);
  }
  return urls;
}

const execute = promisify(execFile);
const controller = new AbortController();
for (const [signal, status] of Object.entries({ SIGINT: 130, SIGTERM: 143, SIGHUP: 129 })) {
  process.on(signal, () => {
    process.exitCode = status;
    controller.abort();
  });
}

async function request(url, capture = false) {
  const output = capture ? [] : ['--output', devNull];
  try {
    const { stdout } = await execute('curl', ['--max-time', '10', '-fsSk', ...output, '--', url], { signal: controller.signal });
    return stdout;
  } catch {
    return undefined;
  }
}

async function findServer() {
  // An explicit URL may be a preview server, which only serves the production build.
  const override = process.env.AGENT_APP_URL;
  if (override) return (await request(override)) !== undefined ? override : undefined;

  // A 200 response alone could be another checkout's app or Vite's HTML fallback.
  // The dev server for this tree can serve a fresh, ignored file with the exact contents.
  const file = 'seedit-ready-' + randomUUID() + '.log';
  const token = randomUUID();
  writeFileSync(file, token, { flag: 'wx' });
  try {
    for (const url of candidateUrls()) {
      if (controller.signal.aborted) break;
      const probe = await request(url + '/' + file, true);
      if (probe === token && (await request(url)) !== undefined) return url;
    }
  } finally {
    unlinkSync(file);
  }
}

const appUrl = await findServer();
if (controller.signal.aborted) {
  console.error('Server check cancelled.');
} else if (!appUrl) {
  console.error('No reachable task server. Start yarn start in an owned terminal, record its process/session, then rerun with AGENT_APP_URL set to its URL.');
  process.exitCode = 1;
} else {
  console.log('App URL:', appUrl);
  console.log('Dev server is ready.');
}
