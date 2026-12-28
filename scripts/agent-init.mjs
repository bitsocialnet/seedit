import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { getActivePortlessRouteHosts, getCurrentBranch, getPreferredPortlessAppName, sanitizeLabel, usePortless } from './local-server-utils.mjs';

function candidateUrls() {
  if (!usePortless) return [`http://localhost:${Number(process.env.PORT) || 3000}`];

  // A busy canonical route puts master/main and detached worktrees on branch routes too.
  // Look up existing routes, since asking the launcher for a free one would skip our server.
  const urls = new Set([`https://${getPreferredPortlessAppName(new Set())}.localhost`]);
  const label = sanitizeLabel(getCurrentBranch() || 'current');
  const branchHost = new RegExp(`^${label}(?:-[0-9]+)?\\.seedit\\.localhost$`);
  for (const host of getActivePortlessRouteHosts()) {
    if (branchHost.test(host)) urls.add('https://' + host);
  }
  return urls;
}

function request(url, capture = false) {
  return spawnSync('curl', ['--max-time', '10', '-fsSk', '--', url], {
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'ignore', 'ignore'],
  });
}

function findServer() {
  // An explicit URL may be a preview server, which only serves the production build.
  const override = process.env.AGENT_APP_URL;
  if (override) return request(override).status === 0 ? override : undefined;

  // A 200 response alone could be another checkout's app or Vite's HTML fallback.
  // The dev server for this tree can serve a fresh, ignored file with the exact contents.
  const file = 'seedit-ready-' + randomUUID() + '.log';
  const token = randomUUID();
  writeFileSync(file, token, { flag: 'wx' });
  try {
    for (const url of candidateUrls()) {
      const probe = request(url + '/' + file, true);
      if (probe.status === 0 && probe.stdout === token && request(url).status === 0) return url;
    }
  } finally {
    unlinkSync(file);
  }
}

const appUrl = findServer();
if (!appUrl) {
  console.error('No reachable task server. Start yarn start in an owned terminal, record its process/session, then rerun with AGENT_APP_URL set to its URL.');
  process.exitCode = 1;
} else {
  console.log('App URL:', appUrl);
  console.log('Dev server is ready.');
}
