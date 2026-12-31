// This entire function runs in the named Playwright CLI browser. Browser
// contexts are disposable and isolated. Only the test runner knows the codes.
export async function runDiscussion(page, { appOrigin, control, evidence, scenario }) {
  const api = async (op, params = {}) => {
    const reply = await page.request.post(appOrigin + '/fixture', {
      headers: { 'x-fixture': control },
      data: { op, ...params },
    });
    if (!reply.ok()) throw new Error('fixture ' + op);
    return reply.json();
  };
  const { rpc, hosts } = await api('init');
  const browser = page.context().browser();
  const offline = scenario === 'offline';
  const installing = scenario === 'install';
  const legacy = scenario === 'legacy';
  const rollback = scenario === 'rollback' || legacy;
  const lifecycle = scenario === 'classic' || rollback;
  const senderUi = lifecycle ? 'old' : 'modern';
  const recipientUi = senderUi === 'old' ? 'modern' : 'old';
  const chrome = browser.browserType().name() === 'chromium';
  const webkit = browser.browserType().name() === 'webkit';
  const errors = [];
  const traffic = [];
  const refills = [];
  const title = 'Community discussion M2';
  const first = 'Private-M2-first [no preview](https://preview.invalid/m2)';
  const reply = 'Private-M2-reply ✓';
  const after = 'Private-M2-after-outage';
  const ignored = 'Private-M2-ignored';
  const blocked = 'Private-M2-blocked';
  const draft = 'M2-previous-account-draft';
  const markers = [first, reply, after, ignored, blocked, draft, ...hosts.map(({ registration }) => registration)];
  const check = (condition, name) => {
    if (!condition) throw new Error(name);
  };
  let currentStep = 'Starting';
  const step = (stage) => {
    currentStep = stage;
    return api('step', { stage });
  };
  const button = (p, name) => p.getByRole('button', { name, exact: true });
  const inbox = (p) => p.getByRole('region', { name: 'Private messages' });
  const checkTouchControls = async (p) => {
    const compact = await inbox(p).evaluate((panel) =>
      Array.from(panel.querySelectorAll('button, input, select, textarea, summary'))
        .filter((control) => control.getClientRects().length && control.getBoundingClientRect().height < 44)
        .map((control) => control.tagName + ' ' + control.getBoundingClientRect().height),
    );
    check(!compact.length, 'small mobile DM controls: ' + compact.join(', '));
    const tabs = await p
      .locator('a[href$="/inbox/messages"], a[href$="/inbox/requests"]')
      .evaluateAll((links) =>
        links.filter((link) => link.getClientRects().length && !link.hasAttribute('aria-label')).map((link) => link.getBoundingClientRect().height),
      );
    check(tabs.length >= 2 && tabs.every((height) => height >= 44), 'small or missing mobile DM tabs');
  };
  const go = async (p, ui, path) => {
    const url = appOrigin + '/?ui=' + ui + '#' + path;
    if (!offline || p.url() === 'about:blank') return p.goto(url);
    if (await p.evaluate((mode) => localStorage.getItem('uiMode') === mode, ui)) {
      return p.evaluate((route) => {
        location.hash = route;
      }, path);
    }
    const loaded = p.waitForEvent('load');
    await p.evaluate((next) => location.assign(next), url);
    await loaded;
  };
  const shot = (p, name) =>
    p.screenshot({
      animations: 'disabled',
      path: evidence + '/' + name + '.png',
      mask: name === 'failure' ? [p.locator('input[type=password],input[name=key]'), p.getByLabel('Full node WebSocket RPC URL')] : [],
    });
  const contexts = [];
  let last;
  const putUrl = hosts[1].origin + '/m1/put';
  let outagePage;
  let failedPuts = 0;
  let networkReports = 0;
  const newPage = async (ctx) => {
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on('dialog', (dialog) => dialog.accept());
    p.on('requestfailed', (request) => {
      if (p === outagePage && request.method() === 'POST' && request.url() === putUrl) failedPuts++;
    });
    p.on('pageerror', (err) => {
      // Playwright WebKit can also report a refused CORS preflight as a
      // stackless page error, splitting the URL at ":/". Count only the
      // stopped host's /m1/put and match it to a failed request below.
      if (webkit && p === outagePage && !err.stack && err.name + ':/' + err.message === 'Fetch API cannot load ' + putUrl + ' due to access control checks.') {
        networkReports++;
        return;
      }
      // Include only local asset positions and known categories. Browser error
      // messages, unlike the test stage, may contain account or host details.
      const location = String(err.stack).match(/assets\/[\w.-]+\.js:\d+:\d+/)?.[0];
      const kind = (String(err.name) + ' ' + String(err.message)).match(
        /AbortError|SecurityError|QuotaExceededError|NetworkError|InvalidStateError|TypeError|Load failed|cancelled|aborted|timed out|fetch|WebSocket|IndexedDB|preload CSS|Importing a module/i,
      )?.[0];
      errors.push([currentStep, kind ?? 'page error', location].filter(Boolean).join(' '));
    });
    p.on('console', (entry) => {
      if (markers.some((marker) => entry.text().includes(marker))) errors.push('private value logged');
    });
    last = p;
    return p;
  };
  const accountTab = async (ctx, release = 'stock') => {
    const p = await newPage(ctx);
    if (rollback) {
      await step(release === 'legacy' ? 'Opening an unmodified pre-M2 tab' : 'Opening the default-off build in a sibling of the enrolled inbox');
      await p.route(appOrigin + '/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-seedit-release': release } }));
      await go(p, 'modern', '/inbox/messages');
      await p
        .getByRole('heading', { name: /page not found/i })
        .first()
        .waitFor();
      check(!(await inbox(p).count()), 'disabled sibling exposed a previous inbox');
      // The heading appears before the public shell has loaded all of its
      // styles. Forcing a second document here can abort those downloads.
      await p.waitForLoadState('networkidle');
    }
    return p;
  };
  const holdLock = (p, name) =>
    p.evaluate(
      (key) =>
        new Promise((ready) => {
          void navigator.locks.request(
            key,
            () =>
              new Promise((release) => {
                window.releaseDmTestLock = async () => {
                  release();
                  await navigator.locks.request(key, () => {});
                };
                ready();
              }),
          );
        }),
      name,
    );
  const selection = (p, author) =>
    p.evaluate(async (expected) => {
      const get = (name, key) =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('bitsocialReactHooks-' + name);
          request.onerror = () => reject(new Error('account storage unavailable'));
          request.onsuccess = () => {
            const db = request.result;
            const row = db.transaction('keyvaluepairs').objectStore('keyvaluepairs').get(key);
            row.onsuccess = () => resolve(row.result);
            row.onerror = () => reject(new Error('account lookup failed'));
            db.close();
          };
        });
      const record = await get('accounts', await get('accountsMetadata', 'activeAccountId'));
      return {
        matched: record?.signer?.address === expected,
        imported: !!record?.forgeHosting?.imported,
        guest: !!record?.forgeHosting?.browsingGuest,
        returning: !!(record?.forgeHosting?.earlierIdentity || record?.forgeHosting?.deviceOnly),
      };
    }, author);
  // The settings form can switch before both the selected ID and its
  // imported status have been saved. A full navigation can abort the write.
  const waitForSelection = async (p, author, matches) => {
    const deadline = Date.now() + 5000;
    let selected = await selection(p, author);
    while (!matches(selected) && Date.now() < deadline) {
      await p.waitForTimeout(100);
      selected = await selection(p, author);
    }
    check(matches(selected), 'saved account selection did not settle ' + JSON.stringify(selected));
  };
  const importFreshKey = async (settings) => {
    // Fresh test key, never exported from an existing device or added to a build.
    const ephemeral = await settings.evaluate(() => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))));
    await settings.locator('input[name=key]').fill(ephemeral);
    await settings.locator('form:has(input[name=key]) button[type=submit]').click();
    await button(settings, /^log out$/i)
      .first()
      .waitFor();
  };
  const delayedSettings = async (ctx) => {
    const p = await newPage(ctx);
    let release;
    const resume = new Promise((resolve) => {
      release = resolve;
    });
    const chunk = '**/assets/dm-runtime-*.js';
    await p.route(chunk, async (route) => {
      await resume;
      await route.continue();
    });
    const pending = p.waitForRequest(chunk);
    await p.goto(appOrigin + '/?ui=modern#/settings', { waitUntil: 'domcontentloaded' });
    await pending;
    await button(p, 'Import account key').first().waitFor();
    return { p, release };
  };
  const account = async (index, ui, { exerciseSetupRecovery = false, profilePeer } = {}) => {
    await step('Configuring real Seedit account ' + (index + 1) + ' (' + ui + ')');
    const installed = (offline || installing) && index === 0;
    const ctx = installed ? page.context() : await browser.newContext({ locale: 'en-US', serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
    if (!installed) contexts.push(ctx);
    if (chrome) await ctx.grantPermissions(['local-network-access'], { origin: appOrigin });
    const isHost = (url) => hosts.some((h) => url.startsWith(h.origin + '/'));
    ctx.on('request', (req) => {
      const url = req.url();
      if (markers.some((marker) => url.includes(marker) || req.postData()?.includes(marker))) errors.push('private body on wire');
      if (url.startsWith('https://preview.invalid/')) errors.push('preview network request');
      if (isHost(url)) {
        traffic.push(url.split('/').pop());
        if (url === hosts[1].origin + '/m1/stock' && req.method() === 'POST') refills.push(req.postDataJSON().body);
      }
    });
    if (!installed) {
      await ctx.routeWebSocket(
        (url) => url.href !== rpc,
        (ws) => ws.close(),
      );
      await ctx.route('**/*', (route) => {
        const req = route.request();
        if ((req.url().startsWith(appOrigin + '/') && req.method() === 'GET') || isHost(req.url())) return route.continue();
        return route.abort();
      });
    }
    const p = await newPage(ctx);
    await go(p, 'modern', '/settings/advanced');
    // The form remounts for the new signer. The first account updates
    // can still overwrite a save during startup, even in stock Seedit.
    const accountReady = () =>
      p.waitForFunction(() => window.BITSOCIAL_REACT_HOOKS_ACCOUNTS_STORE_INITIALIZED_ONCE && !window.BITSOCIAL_REACT_HOOKS_ACCOUNTS_STORE_INITIALIZING);
    await accountReady();
    const endpoint = p.getByLabel('Full node WebSocket RPC URL');
    await endpoint.waitFor();
    await p.waitForLoadState('networkidle');
    await endpoint.fill(rpc);
    await Promise.all([p.waitForEvent('load'), p.locator('form button[type=submit]').last().click()]);
    await accountReady();
    await p.waitForFunction(() => document.querySelector('#full-node-rpc-status')?.textContent?.toLowerCase().includes('online'));
    check((await endpoint.inputValue()) === rpc, 'wrong saved test node');
    check(!(await p.evaluate(() => performance.getEntriesByType('resource').some(({ name }) => name.includes('bitsocial_chat')))), 'chat loaded before opt-in');
    if (installed && !installing) {
      await p.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 30000 });
      const cached = await p.evaluate(async () => {
        for (const name of await caches.keys()) {
          const keys = await (await caches.open(name)).keys();
          if (keys.some((key) => /bitsocial_chat|native-dm-sdk|mail-client/.test(key.url))) return true;
        }
        return false;
      });
      check(!cached, 'worker preloaded the optional client');
    }
    await go(p, ui, '/inbox/messages');
    const panel = inbox(p);
    await panel.getByLabel('Invitation code').waitFor();
    const fresh = await p.evaluate(async () => {
      const fetched = performance.getEntriesByType('resource').some(({ name }) => /bitsocial_chat|native-dm-sdk|mail-client/.test(name));
      const created = (await indexedDB.databases()).some(({ name }) => name.startsWith('bitsocial-chat'));
      return !fetched && !created;
    });
    check(fresh, 'first setup downloaded the client or created a device before consent');
    const author = await panel.locator('bdi').first().textContent();
    check(author?.startsWith('12D3KooW'), 'missing author');
    await shot(p, ui + '-setup');
    await p.setViewportSize({ width: 375, height: 812 });
    await checkTouchControls(p);
    await shot(p, ui + '-setup-mobile');
    await p.setViewportSize({ width: 1280, height: 900 });
    let sibling;
    if (exerciseSetupRecovery) {
      await step('Switching away and back before the first two-tab enrollment');
      await go(p, 'modern', '/settings');
      await button(p, 'Import account key').first().click();
      await importFreshKey(p);
      await p.locator('dialog[open] input[name=email]').waitFor();
      await p.keyboard.press('Escape');
      await p.locator('dialog[open]').waitFor({ state: 'detached' });
      await button(p, /^log out$/i)
        .first()
        .click();
      await button(p, 'Import account key').first().waitFor();
      await waitForSelection(p, author, (s) => s.matched && !s.imported && s.returning);
      await go(p, ui, '/inbox/messages');
      await panel.getByLabel('Invitation code').waitFor();
      await panel.getByText(author, { exact: true }).waitFor();
    }
    if (profilePeer || (lifecycle && index === 0)) {
      sibling = await newPage(ctx);
      if (profilePeer) {
        await step('Selecting a verified author in a second tab before enabling messages');
        await go(sibling, 'old', '/u/' + profilePeer);
        await button(sibling, /^message$/i)
          .first()
          .click();
      } else {
        await step('Opening the private inbox in a second tab before first enrollment');
        await go(sibling, 'modern', '/inbox/messages');
      }
      await inbox(sibling).getByLabel('Invitation code').waitFor();
      await p.bringToFront();
      last = p;
    }
    if (lifecycle && index === 1) {
      await step('Rejecting a wrong invitation, restarting and switching hosts');
      await panel.getByLabel('Mailbox host').selectOption(hosts[0].origin);
      await panel.getByLabel('Invitation code').fill('incorrect');
      await button(panel, 'Enable private messages').click();
      await panel.getByText(/Check your invitation code/).waitFor();
      check((await panel.getByLabel('Mailbox host').inputValue()) === hosts[0].origin, 'host reset after wrong invitation');
      check(!(await panel.getByLabel('Invitation code').inputValue()), 'invitation kept in the DOM');
      await p.reload();
      await step('Losing a real enrollment response and preserving the same device across a retry');
      await panel.getByLabel('Mailbox host').selectOption(hosts[index].origin);
      await panel.getByLabel('Invitation code').fill(hosts[index].registration);
      await p.evaluate(() => {
        const request = window.fetch;
        window.fetch = async (...args) => {
          const response = await request(...args);
          if (!response.ok || !response.url.endsWith('/m1/enroll')) return response;
          window.fetch = request;
          throw new TypeError('lost enrollment confirmation');
        };
      });
      await button(panel, 'Enable private messages').click();
      await panel.getByText(/Check your invitation code/).waitFor();
      check((await panel.getByLabel('Mailbox host').inputValue()) === hosts[index].origin, 'host reset after lost confirmation');
      await p.reload();
      // Unlike the first rejection, this one follows an ambiguous outcome.
      // It must not discard the device the host has already registered.
      await panel.getByLabel('Mailbox host').selectOption(hosts[index].origin);
      await panel.getByLabel('Invitation code').fill('incorrect');
      await button(panel, 'Enable private messages').click();
      await panel.getByText(/Check your invitation code/).waitFor();
      await p.reload();
    }
    await panel.getByLabel('Mailbox host').selectOption(hosts[index].origin);
    await panel.getByLabel('Invitation code').fill(hosts[index].registration);
    if (exerciseSetupRecovery) {
      await step('Interrupting the first local profile start after delegation');
      await p.evaluate(() => {
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (bytes) {
          if (typeof bytes === 'string' && bytes.includes('"startCommunity"')) {
            const request = JSON.parse(bytes);
            if (request.method === 'startCommunity') {
              WebSocket.prototype.send = send;
              const error = { code: -32603, message: 'Test node restarting' };
              const data = JSON.stringify({ jsonrpc: '2.0', id: request.id, error });
              setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data })), 0);
              return;
            }
          }
          return send.call(this, bytes);
        };
      });
    }
    await step('Enabling mailbox on host ' + (index + 1));
    await button(panel, 'Enable private messages').click();
    let registrations;
    if (exerciseSetupRecovery) {
      await button(panel, 'Update profile').waitFor();
      registrations = traffic.filter((op) => op === 'enroll').length;
      await step('Reloading and retrying profile startup without enrolling twice');
      await p.reload();
      await button(panel, 'Update profile').click();
    }
    await panel.getByText('No conversations yet', { exact: true }).waitFor({ timeout: 32000 });
    if (registrations !== undefined) check(traffic.filter((op) => op === 'enroll').length === registrations, 'repeated enrollment after profile startup failed');
    if (sibling) {
      await sibling.bringToFront();
      last = sibling;
      if (profilePeer) {
        await step('Checking the author selected before the other tab finished setup');
        await inbox(sibling).getByLabel('Write a private message').waitFor();
        await inbox(sibling).getByText(profilePeer, { exact: true }).waitFor();
      } else await inbox(sibling).getByText('No conversations yet', { exact: true }).waitFor();
      await sibling.close();
      last = p;
    }
    const profile = await api('profile', { author });
    check(profile.owner && profile.enabled && profile.origin === hosts[index].origin, 'public authorization');
    return { ctx, p, author };
  };
  try {
    const alice = await account(0, senderUi, { exerciseSetupRecovery: scenario === 'classic' });
    if (installing) {
      await step('Releasing the delayed worker after successful enrollment');
      check(!(await alice.p.evaluate(() => !!navigator.serviceWorker.controller)), 'already controlled');
      await api('install');
      await alice.p.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 30000 });
      await alice.p.waitForFunction(async () => (await (await caches.open('seedit-native-dm-client')).keys()).length === 3);
      await step('Updating the service worker with a previously installed chat client and no active app page');
      // Move the existing files under previous-build URLs. An open Seedit tab
      // could otherwise hide a gap by fetching the new files itself.
      await alice.p.goto(appOrigin + '/idle.html');
      const expected = await alice.p.evaluate(async () => {
        const cache = await caches.open('seedit-native-dm-client');
        const existing = await cache.keys();
        for (const key of existing) {
          await cache.put(key.url + '?previous', await cache.match(key));
          await cache.delete(key);
        }
        await navigator.serviceWorker.register('/sw.js?upgrade');
        return existing.map((key) => key.url).sort();
      });
      await alice.p.waitForFunction(() => {
        const worker = navigator.serviceWorker.controller;
        return worker?.scriptURL.endsWith('?upgrade') && worker.state === 'activated';
      });
      const updated = await alice.p.evaluate(async () => (await (await caches.open('seedit-native-dm-client')).keys()).map((key) => key.url).sort());
      check(expected.length === 3 && JSON.stringify(updated) === JSON.stringify(expected), 'worker discarded the offline DM client during upgrade');
      await step('Filling an initially empty client cache while the next worker is still installing');
      // The old worker can finish caching a first enrollment between the new
      // worker's install-time cache check and the last shell download.
      await alice.p.evaluate(async () => {
        const client = await caches.open('seedit-native-dm-client');
        const assets = await Promise.all((await client.keys()).map(async (key) => [key.url + '?previous', await client.match(key)]));
        window.finishClientCache = () => Promise.all(assets.map(([url, response]) => client.put(url, response)));
        for (const key of await client.keys()) await client.delete(key);
        const shell = await caches.open((await caches.keys()).find((name) => name.includes('workbox-precache')));
        const html = (await shell.keys()).find((key) => new URL(key.url).pathname === '/index.html');
        if (!html || !(await shell.delete(html))) throw new Error('test is missing the precached application shell');
      });
      await api('delay-shell');
      await alice.p.evaluate(async () => {
        await navigator.serviceWorker.register('/sw.js?overlap');
      });
      check(await api('waiting-for-shell'), 'new worker did not request the missing shell');
      await alice.p.evaluate(async () => {
        await window.finishClientCache();
        delete window.finishClientCache;
      });
      await api('resume-shell');
      await alice.p.waitForFunction(() => {
        const worker = navigator.serviceWorker.controller;
        return worker?.scriptURL.endsWith('?overlap') && worker.state === 'activated';
      });
      const late = await alice.p.evaluate(async () => (await (await caches.open('seedit-native-dm-client')).keys()).map((key) => key.url).sort());
      check(JSON.stringify(late) === JSON.stringify(expected), 'upgrade dropped a client installed during the shell update');
      await alice.ctx.setOffline(true);
      await alice.p.close();
      const reopened = await newPage(alice.ctx);
      await reopened.goto(appOrigin + '/#/inbox/messages');
      await inbox(reopened).getByText('No conversations yet', { exact: true }).waitFor();
      check(await reopened.evaluate(() => !navigator.onLine && !!navigator.serviceWorker.controller), 'offline cold start');
      check(errors.length === 0, errors.join(','));
      return { passed: true, scenario };
    }
    const bob = await account(1, recipientUi, { profilePeer: scenario === 'discussion' ? alice.author : undefined });
    check(alice.author !== bob.author, 'accounts are not independent');
    await step('Publishing through the ordinary Seedit post form');
    await go(bob.p, 'modern', '/s/' + bob.author + '/submit');
    await bob.p.locator('#modern-submit-title').fill(title);
    await bob.p.locator('form button[type=submit]').last().click();
    await bob.p.waitForFunction(() => !location.hash.endsWith('/submit'));
    await bob.p.getByText(title, { exact: true }).first().waitFor();
    await bob.p.waitForFunction(() => location.hash.includes('/comments/'), undefined, { timeout: 20000 });
    const path = bob.p.url().split('#')[1];
    check(path.includes('/comments/'), 'unexpected discussion route ' + path);
    await bob.p.close();
    await step('Opening the public discussion from the other account');
    last = alice.p;
    await go(alice.p, senderUi, path);
    await alice.p.getByText(title, { exact: true }).first().waitFor();
    await shot(alice.p, senderUi + '-discussion');
    check((await api('profile', { author: bob.author, title })).found, 'independent public post');
    const aliceInbox = inbox(alice.p);
    const message = (p) => p.getByRole('button', { name: /^message$/i }).first();
    const composer = (p) => inbox(p).getByLabel('Write a private message');
    const sent = (p) => inbox(p).getByText('Stored by mailbox', { exact: true });
    const refresh = (p) => button(inbox(p), 'Check for messages').click();
    const publicPost = async (p, ui) => {
      await go(p, ui, path);
      await p.getByText(title, { exact: true }).first().waitFor();
      if (ui === 'modern') {
        await button(p, /^options$/i)
          .first()
          .click();
        await p
          .getByRole('menuitem', { name: /^save$/i })
          .first()
          .waitFor();
        check(!(await p.getByRole('menuitem', { name: /^message$/i }).count()), 'unexpected private menu action');
        await p.keyboard.press('Escape');
      } else {
        await p
          .getByText(/^save$/i)
          .first()
          .waitFor();
        check(!(await message(p).count()), 'unexpected private post action');
      }
      check(!(await p.locator('a[href$="/inbox/messages"],a[href$="/inbox/requests"]').count()), 'unexpected private badge');
    };
    if (scenario === 'discussion') {
      await step('Checking public posts and replies while both optional messaging controls fail to download');
      for (const ui of ['old', 'modern']) {
        const sibling = await newPage(alice.ctx);
        const refused = new Set();
        for (const control of ['dm-entry', 'dm-unread']) {
          await sibling.route('**/assets/' + control + '-*.js', (route) => {
            refused.add(control);
            return route.fulfill({ status: 503, body: '', headers: { 'cache-control': 'no-store' } });
          });
        }
        await publicPost(sibling, ui);
        await sibling.waitForLoadState('networkidle');
        check(refused.size === 2, 'missing fault injection for optional post controls in ' + ui);
        await sibling.locator('a[href$="/inbox"]').first().click();
        await sibling.locator('a[href$="/inbox/postreplies"]').first().click();
        await sibling.waitForURL(/postreplies$/);
        await sibling.close();
      }
      last = alice.p;
    }
    const reopenInbox = async (p, ui, tab) => {
      const route = '/inbox/' + tab;
      if (scenario !== 'discussion') return go(p, ui, route);
      await step('Following the unread ' + tab + ' link from the signed post in ' + ui);
      await p.setViewportSize({ width: 375, height: 812 });
      await go(p, ui, path);
      await p.getByText(title, { exact: true }).first().waitFor();
      const badge = p.getByRole('link', { name: tab + ' (1 unread)', exact: true });
      await badge.waitFor();
      check(!(await p.getByText(/Private-M2-/).count()), 'private preview on public post');
      await shot(p, ui + '-unread');
      // Check near the top and bottom of the classic account bar, where a
      // tap just outside the letters should still reach the link.
      const hit = await badge.evaluate((link) => {
        const { x, y, width, height } = link.getBoundingClientRect();
        return [-8, 8].every((dy) => link.contains(document.elementFromPoint(x + width / 2, y + height / 2 + dy)));
      });
      check(hit, 'unread link only responds on the text in ' + ui);
      await badge.click();
      await p.waitForURL((url) => url.hash === '#' + route);
      await inbox(p).waitFor();
      await p.setViewportSize({ width: 1280, height: 900 });
    };
    const openThread = async (p, key) => {
      await inbox(p).getByRole('button').filter({ hasText: key }).first().click();
      const clean = await p.evaluate((key) => {
        const dmStorage = Object.keys(localStorage)
          .filter((name) => name.startsWith('seedit.dm.'))
          .map((name) => [name, localStorage.getItem(name)]);
        const surfaces = JSON.stringify([location.href, document.title, history.state, dmStorage]);
        return !surfaces.includes(key) && !surfaces.includes('Private-M2-');
      }, key);
      check(clean, 'correspondent or message in navigation, title or localStorage');
    };
    const screen = async (p, name) => {
      await p.setViewportSize({ width: 375, height: 812 });
      await p.emulateMedia({ colorScheme: 'dark' });
      await p.locator('body.dark').waitFor();
      await p.evaluate(async () => {
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((item) => item.constructor.name === 'CSSTransition')
            .map((item) => item.finished),
        );
      });
      check(await inbox(p).evaluate((panel) => panel.scrollWidth <= panel.clientWidth + 1), 'inbox overflows at 375px');
      await checkTouchControls(p);
      await shot(p, name);
      await p.setViewportSize({ width: 1280, height: 900 });
      await p.emulateMedia({ colorScheme: 'light' });
    };

    await step('Starting a request from a signed post in ' + senderUi + ' after the recipient closes Seedit');
    if (senderUi === 'modern') {
      await alice.p
        .getByRole('button', { name: /^options$/i })
        .first()
        .click();
      await alice.p.getByRole('menuitem', { name: /^message$/i }).click();
    } else await message(alice.p).click();
    await composer(alice.p).waitFor();
    check(alice.p.url().endsWith('#/inbox/messages'), 'unsafe or missing DM route');
    check(await aliceInbox.getByText(bob.author, { exact: true }).first().isVisible(), 'wrong recipient');
    await composer(alice.p).fill(first);
    await screen(alice.p, senderUi + '-compose-mobile');
    if (lifecycle) {
      await step('Injecting a quota failure in the DM database before the first send');
      await alice.ctx.setOffline(true);
      await alice.p.waitForFunction(() => !navigator.onLine);
      await alice.p.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
          if (this.transaction.db.name === 'bitsocial-chat-m1-v1') {
            IDBObjectStore.prototype.put = put;
            throw new DOMException('Storage full', 'QuotaExceededError');
          }
          return put.apply(this, args);
        };
      });
      await button(aliceInbox, 'Send request').click();
      await aliceInbox.getByText(/save this change on this device/).waitFor();
      check((await composer(alice.p).inputValue()) === first, 'lost draft after failed save');
      check((await api('counts', { markers }))[1] === 0, 'transmitted before local save');
      await alice.ctx.setOffline(false);
      await alice.p.waitForFunction(() => navigator.onLine);
    }
    if (offline) {
      const cached = await alice.p.evaluate(async () => {
        const keys = await (await caches.open('seedit-native-dm-client')).keys();
        return { count: keys.length, controlled: Boolean(navigator.serviceWorker.controller) };
      });
      await step('Queued restart prerequisites ' + JSON.stringify(cached));
      check(cached.controlled && cached.count === 3, 'missing offline client assets');
      await step('Queuing a private request with the entire sender context offline');
      await alice.ctx.setOffline(true);
      await alice.p.waitForFunction(() => !navigator.onLine);
    }
    await button(aliceInbox, 'Send request').click();
    if (offline) {
      await aliceInbox.getByText('Queued on this device', { exact: true }).waitFor();
      check(!(await button(aliceInbox, /^block$/i).count()), 'cannot reliably block an unregistered thread');
      check((await api('counts', { markers }))[1] === 0, 'delivered a queued request while offline');
      await step('Restarting Seedit offline from the installed worker cache');
      await alice.p.close();
      if (webkit) {
        // Playwright's WebKit offline switch rejects even controlled navigations.
        // Refuse the actual site GETs and stop both mailboxes instead.
        await step('Withdrawing the app origin and both mailbox endpoints for the WebKit cold start');
        await api('outage');
        await alice.ctx.setOffline(false);
      }
      alice.p = await newPage(alice.ctx);
      await alice.p.goto(appOrigin + '/#/inbox/messages');
      await openThread(alice.p, bob.author);
      check(await alice.p.evaluate(() => !!navigator.serviceWorker.controller), 'restarted without a service worker');
      const logo = await alice.p.evaluate(async () => {
        const images = Array.from(document.querySelectorAll('img[src*="/sprout/"], img[src$="/logo/bitsocial.svg"]')).filter((image) => image.getClientRects().length);
        for (const image of images) {
          if (!image.naturalWidth || !(await caches.match(image.src, { ignoreSearch: true }))) return false;
        }
        return images.length > 0;
      });
      check(logo, 'logo missing from the offline app shell');
      await inbox(alice.p).getByText(first, { exact: true }).waitFor();
      await inbox(alice.p)
        .getByText(webkit ? /Queued on this device|Delivery unconfirmed/ : /^Queued on this device$/)
        .waitFor();
      check((await api('counts', { markers }))[1] === 0, 'transmitted during outage');
      await shot(alice.p, 'offline-restart');
      await step('Reconnecting after confirming that the queued request survived the restart');
      if (webkit) {
        await api('restore');
        await refresh(alice.p);
      } else await alice.ctx.setOffline(false);
      await alice.p.waitForFunction(() => navigator.onLine);
    }
    await sent(alice.p).first().waitFor({ timeout: 35000 });
    check((await composer(alice.p).count()) === 0, 'second pre-consent send');
    check((await api('counts', { markers }))[1] === 1, 'offline request missing');
    await shot(alice.p, senderUi + '-waiting');
    await alice.p.close();

    await step('Opening the private request in ' + recipientUi + ' and accepting it');
    bob.p = await newPage(bob.ctx);
    if (lifecycle) {
      await step('Losing the refill receipt after storing the request, then closing the recipient');
      await bob.p.addInitScript(() => {
        const request = window.fetch;
        window.fetch = async (...args) => {
          const response = await request(...args);
          if (response.ok && response.url.endsWith('/m1/stock')) throw new TypeError('lost refill confirmation');
          return response;
        };
      });
      await go(bob.p, recipientUi, '/inbox/requests');
      await inbox(bob.p)
        .getByText(/sync your inbox/)
        .waitFor();
      check(refills.length > 0, 'did not attempt a refill');
      await bob.p.close();
      bob.p = await newPage(bob.ctx);
      const attempts = refills.length;
      const retried = bob.p.waitForResponse((response) => response.url().endsWith('/m1/stock') && response.ok());
      await go(bob.p, recipientUi, '/inbox/requests');
      await retried;
      check(refills.length === attempts + 1 && !!refills[0] && refills.every((body) => body === refills[0]), 'changed or missing refill on retry');
    } else await reopenInbox(bob.p, recipientUi, 'requests');
    const bobInbox = inbox(bob.p);
    await bob.p.locator('a[href$="/inbox/requests"][aria-label]').first().waitFor();
    check(!(await bobInbox.getByText(first, { exact: true }).count()), 'unsolicited text in request list');
    let duplicate;
    if (lifecycle) {
      await step('Checking that two tabs share one request and one read marker');
      duplicate = await newPage(bob.ctx);
      await go(duplicate, recipientUi, '/inbox/requests');
      await duplicate.locator('a[href$="/inbox/requests"][aria-label]').first().waitFor();
      check((await inbox(duplicate).getByRole('button').filter({ hasText: alice.author }).count()) === 1, 'duplicate contact');
      await bob.p.bringToFront();
      last = bob.p;
    }
    await openThread(bob.p, alice.author);
    await bob.p.locator('a[href$="/inbox/requests"][aria-label]').first().waitFor({ state: 'detached' });
    if (duplicate) {
      await duplicate.locator('a[href$="/inbox/requests"][aria-label]').first().waitFor({ state: 'detached' });
      await duplicate.close();
    }
    await bobInbox.getByText(first, { exact: true }).waitFor();
    check((await bobInbox.locator('img,a,iframe,video').count()) === 0, 'automatic preview');
    check((await composer(bob.p).count()) === 0, 'reply before accepting');
    await screen(bob.p, recipientUi + '-request-mobile');
    await button(bobInbox, 'Accept').click();
    await composer(bob.p).fill(reply);
    if (scenario === 'discussion') {
      await step('Cancelling navigation during a refresh as the reply commits');
      await bob.p.evaluate((author) => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, key) {
          if (this.transaction.db.name === 'bitsocial-chat-m1-v1' && key === author) {
            IDBObjectStore.prototype.put = put;
            this.transaction.addEventListener('complete', () => {
              window.dispatchEvent(new Event('online'));
              window.addEventListener('beforeunload', (event) => event.preventDefault(), { once: true });
              window.cancelledDuringCommit = !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
            });
          }
          return put.call(this, value, key);
        };
      }, bob.author);
    }
    await button(bobInbox, 'Send privately').click();
    if (scenario === 'discussion') {
      await bob.p.waitForFunction(() => window.cancelledDuringCommit);
      await bobInbox.locator('textarea:not([readonly])').waitFor();
      const retained = await composer(bob.p).inputValue();
      await refresh(bob.p);
      await bobInbox.getByText(reply, { exact: true }).waitFor();
      check(!retained, 'a committed reply remained in the draft after cancelled navigation');
    }
    await sent(bob.p).first().waitFor();
    await shot(bob.p, recipientUi + '-replied');
    check((await api('counts', { markers }))[0] === 1, 'offline reply missing');
    await bob.p.close();
    await step('Reading the offline reply after the sender reopens ' + senderUi);
    alice.p = await newPage(alice.ctx);
    await reopenInbox(alice.p, senderUi, 'messages');
    await inbox(alice.p).getByText(reply, { exact: true }).waitFor();
    await openThread(alice.p, bob.author);
    await alice.p.locator('a[href$="/inbox/messages"][aria-label]').first().waitFor({ state: 'detached' });
    await composer(alice.p).waitFor();
    await shot(alice.p, senderUi + '-reply');
    await step('Stopping and restarting the recipient mailbox to test retry');
    await api('stop');
    await composer(alice.p).fill(after);
    const uncaught = await alice.p.evaluateHandle(() => {
      let failed = false;
      const mark = () => {
        failed = true;
      };
      window.addEventListener('error', mark);
      window.addEventListener('unhandledrejection', mark);
      return () => {
        window.removeEventListener('error', mark);
        window.removeEventListener('unhandledrejection', mark);
        return failed;
      };
    });
    outagePage = alice.p;
    await button(inbox(alice.p), 'Send privately').click();
    await inbox(alice.p)
      .getByText(/Delivery unconfirmed/)
      .waitFor();
    outagePage = undefined;
    check(!(await uncaught.evaluate((read) => read())), 'uncaught browser error during outage');
    await uncaught.dispose();
    check(networkReports <= failedPuts, 'unexpected network error without a failed put');
    check((await api('counts', { markers }))[1] === 0, 'recipient received mail while its host was stopped');
    await api('restart');
    await button(inbox(alice.p), /^retry$/i)
      .first()
      .click();
    await sent(alice.p).nth(1).waitFor();
    check((await api('counts', { markers }))[1] === 1, 'wrong mailbox retry count');
    await screen(alice.p, senderUi + '-reply-mobile');

    await step('Checking both public profiles and classic post entry');
    const shortTargets = [];
    for (const ui of ['modern', 'old']) {
      if (scenario === 'discussion') await alice.p.setViewportSize({ width: 375, height: 812 });
      await go(alice.p, ui, '/u/' + bob.author);
      if (scenario === 'discussion') {
        const action = message(alice.p);
        await action.scrollIntoViewIfNeeded();
        const size = await action.boundingBox();
        await step('Profile message target in ' + ui + ' at phone width is ' + Math.round(size.width) + ' by ' + Math.round(size.height));
        if (size.width < 44 || size.height < 44) shortTargets.push(ui);
        await shot(alice.p, ui + '-profile-light');
        await alice.p.emulateMedia({ colorScheme: 'dark' });
        await alice.p.locator('body.dark').waitFor();
        await shot(alice.p, ui + '-profile-dark');
        await alice.p.emulateMedia({ colorScheme: 'light' });
      }
      await message(alice.p).click();
      await composer(alice.p).waitFor();
      await inbox(alice.p).getByText(reply, { exact: true }).waitFor();
    }
    check(!shortTargets.length, 'small profile message target in ' + shortTargets.join(', '));
    await alice.p.setViewportSize({ width: 1280, height: 900 });
    await go(alice.p, 'old', path);
    await message(alice.p).click();
    await inbox(alice.p).getByText(after, { exact: true }).waitFor();
    await composer(alice.p).waitFor();
    if (lifecycle) {
      await step('Denying access to the device database, then restoring access on reload');
      // Arm the fault on the real click. Otherwise the automatic pull can hit
      // the denial first and remove the very button the test is waiting for.
      const checkNow = button(inbox(alice.p), 'Check for messages');
      await checkNow.evaluate((target) => {
        target.addEventListener(
          'click',
          () => {
            const open = IDBFactory.prototype.open;
            IDBFactory.prototype.open = function (name, ...args) {
              if (name === 'bitsocial-chat-m1-v1') throw new DOMException('Access denied', 'SecurityError');
              return open.call(this, name, ...args);
            };
          },
          { capture: true, once: true },
        );
      });
      await checkNow.click();
      await inbox(alice.p)
        .getByText(/Check your browser storage/)
        .waitFor();
      check(!(await composer(alice.p).count()) && !(await inbox(alice.p).getByText(after, { exact: true }).count()), 'storage denial left a usable conversation');
      await alice.p.reload();
      await openThread(alice.p, bob.author);
      await inbox(alice.p).getByText(after, { exact: true }).waitFor();
      await composer(alice.p).waitFor();
    }

    await step('Checking explicit block, declined delivery and unblock');
    bob.p = await newPage(bob.ctx);
    await go(bob.p, 'old', '/inbox/messages');
    await inbox(bob.p).getByText(after, { exact: true }).waitFor();
    await openThread(bob.p, alice.author);
    await button(inbox(bob.p), /^block$/i).click();
    await button(inbox(bob.p), /^block$/i).click();
    await inbox(bob.p).getByText('No conversations yet', { exact: true }).waitFor();
    await composer(alice.p).fill(blocked);
    await button(inbox(alice.p), 'Send privately').click();
    await inbox(alice.p).getByText('Delivery failed', { exact: true }).waitFor();
    await refresh(bob.p);
    check((await inbox(bob.p).getByText(blocked, { exact: true }).count()) === 0, 'blocked text visible');
    await inbox(bob.p).getByText('Inbox settings', { exact: true }).click();
    await button(inbox(bob.p), /^unblock$/i).click();
    await button(inbox(bob.p), /^unblock$/i).waitFor({ state: 'detached' });
    if (lifecycle) {
      await step('Ignoring another real author and checking that the request stays gone after reopening');
      const carol = await account(0, 'old');
      await go(carol.p, 'old', '/u/' + bob.author);
      await message(carol.p).click();
      await composer(carol.p).fill(ignored);
      await button(inbox(carol.p), 'Send request').click();
      await sent(carol.p).first().waitFor();
      await step('Deleting a disposable local account while another tab has its inbox open');
      const erase = await accountTab(carol.ctx);
      await go(erase, 'modern', '/settings');
      const devicePresent = (author) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('bitsocial-chat-m1-v1');
          open.onerror = () => reject(new Error('device database unavailable'));
          open.onsuccess = () => {
            const db = open.result;
            const lookup = db.transaction('devices').objectStore('devices').getKey(author);
            lookup.onsuccess = () => resolve(Boolean(lookup.result));
            lookup.onerror = () => reject(new Error('device lookup failed'));
            db.close();
          };
        });
      check(await erase.evaluate(devicePresent, carol.author), 'missing device before explicit deletion');
      if (scenario === 'classic') {
        await step('Reopening the selected inbox while a different author’s cleanup is waiting for its lock');
        await holdLock(erase, 'bitsocial-chat/m1/' + alice.author);
        const key = 'seedit.dm.erase/' + alice.author;
        await erase.evaluate((key) => localStorage.setItem(key, 'removed-other-author'), key);
        await carol.p.reload();
        await openThread(carol.p, bob.author);
        await inbox(carol.p).getByText(ignored, { exact: true }).waitFor();
        check(await erase.evaluate((key) => !!localStorage.getItem(key), key), 'pending cleanup disappeared before lock release');
        await erase.evaluate(() => window.releaseDmTestLock());
        await erase.waitForFunction((key) => !localStorage.getItem(key), key);
        await step('Closing a deleting tab before it can acquire the current device lock');
        const closing = await newPage(carol.ctx);
        await go(closing, 'modern', '/settings');
        await holdLock(erase, 'bitsocial-chat/m1/' + carol.author);
        await button(closing, /^delete this account$/i).click();
        await erase.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith('seedit:retired:')));
        await inbox(carol.p).getByText(ignored, { exact: true }).waitFor({ state: 'detached' });
        check(!(await erase.evaluate((author) => localStorage.getItem('seedit.dm.erase/' + author), carol.author)), 'cleanup already began');
        await closing.close();
        await erase.evaluate(() => window.releaseDmTestLock());
        last = carol.p;
        await carol.p.reload();
        await openThread(carol.p, bob.author);
        await inbox(carol.p).getByText(ignored, { exact: true }).waitFor();
        last = erase;
      }
      if (scenario === 'rollback') {
        await step('Failing account removal in the ordinary release while the private tab is suspended');
        await erase.evaluate((author) => {
          // Reject the first account lock after Seedit has requested deletion,
          // before the hooks can remove the account from durable storage.
          // Keep the patched LockManager alive. WebKit can otherwise discard
          // this wrapper between installing the test hook and clicking Delete.
          const locks = navigator.locks;
          window.dmDeletionLocks = locks;
          const request = locks.request.bind(locks);
          locks.request = (name, ...args) => {
            const id = localStorage.getItem('seedit.dm.erase/' + author);
            if (!id || name !== 'bitsocialReactHooks-accountComments-' + id) return request(name, ...args);
            delete locks.request;
            delete window.dmDeletionLocks;
            return new Promise((_, reject) => {
              window.failAccountRemoval = () => reject(new DOMException('Test deletion interrupted', 'AbortError'));
            });
          };
        }, carol.author);
        await button(erase, /^delete this account$/i).click();
        await erase.waitForFunction(() => !!window.failAccountRemoval);
        await inbox(carol.p).getByText(ignored, { exact: true }).waitFor({ state: 'detached' });
        await erase.evaluate(() => window.failAccountRemoval());
        await erase.waitForFunction(() => !Object.keys(localStorage).some((key) => key.startsWith('seedit.dm.erase/') || key.startsWith('seedit:retired:')));
        await step('Opening the surviving account’s saved request without reloading the private tab');
        await openThread(carol.p, bob.author);
        await inbox(carol.p).getByText(ignored, { exact: true }).waitFor();
        await step('Aborting both device erasure transactions during account removal on the ordinary release');
        await erase.evaluate((author) => {
          window.dmEraseAborts = 0;
          const remove = IDBObjectStore.prototype.delete;
          IDBObjectStore.prototype.delete = function (key) {
            const request = remove.call(this, key);
            if (this.transaction.db.name === 'bitsocial-chat-m1-v1' && key === 'pending/' + author) {
              this.transaction.abort();
              window.dmEraseAborts++;
            }
            return request;
          };
        }, carol.author);
      }
      await button(erase, /^delete this account$/i).click();
      await inbox(carol.p).getByText(ignored, { exact: true }).waitFor({ state: 'detached' });
      if (scenario === 'rollback') {
        await erase.waitForFunction((author) => window.dmEraseAborts === 2 && !!localStorage.getItem('seedit.dm.erase/' + author), carol.author);
        check(await erase.evaluate(devicePresent, carol.author), 'expected an interrupted device erasure');
        await step('Reloading the ordinary release to complete erasure without an account mapping');
        await erase.reload();
      }
      await erase.waitForFunction(() => !Object.keys(localStorage).some((key) => key.startsWith('seedit.dm.')));
      check(!(await erase.evaluate(devicePresent, carol.author)), 'explicit deletion retained the device and keys');
      await erase.close();
      await carol.p.close();
      last = bob.p;
      await go(bob.p, 'modern', '/inbox/requests');
      await openThread(bob.p, carol.author);
      await inbox(bob.p).getByText(ignored, { exact: true }).waitFor();
      await button(inbox(bob.p), 'Ignore').click();
      await inbox(bob.p).getByText('No message requests', { exact: true }).waitFor();
      await go(bob.p, 'old', '/inbox/requests');
      await inbox(bob.p).getByText('No message requests', { exact: true }).waitFor();
      check(!(await inbox(bob.p).getByText(ignored, { exact: true }).count()), 'ignored private request is still visible');
    }

    await step('Changing accounts in another tab while a conversation has ' + (lifecycle ? 'a pending send' : 'an unsent draft'));
    const before = alice.p;
    await composer(before).fill(draft);
    // Test both directions. The delayed tab must end the previous session
    // when it switches accounts, and reject it when a sibling switches.
    if (lifecycle) await step('Delaying messaging startup while the settings UI is already usable');
    const slow = lifecycle ? await delayedSettings(alice.ctx) : undefined;
    const settings = lifecycle && !rollback ? slow.p : await accountTab(alice.ctx, legacy ? 'legacy' : 'stock');
    if (rollback) {
      await step('Checking the normal post actions in both interfaces after rollback');
      for (const ui of ['old', 'modern']) {
        await publicPost(settings, ui);
        const client = await settings.evaluate(() =>
          performance.getEntriesByType('resource').some(({ name }) => /dm-runtime|dm-entry|dm-unread|bitsocial_chat|native-dm-sdk|mail-client/.test(name)),
        );
        check(!client, 'stock post downloaded the messaging client');
      }
    }
    // Visit Settings only once, after checking the stock discussion. The
    // delayed tab is already there with its runtime request still on hold.
    if (settings !== slow?.p) await go(settings, 'modern', '/settings');
    await button(settings, 'Import account key').first().click();
    const attempts = traffic.filter((op) => op === 'put').length;
    if (lifecycle) {
      // Hold the real per-author lock to pause the send before the local commit.
      await holdLock(before, 'bitsocial-chat/m1/' + alice.author);
      await button(inbox(before), 'Send privately').click();
      await inbox(before).locator('textarea[readonly]').waitFor();
    }
    await importFreshKey(settings);
    if (lifecycle) {
      // An older build cannot signal the change. The blocked send itself
      // must recheck the selected account as soon as it gets the lock.
      if (!legacy) await composer(before).waitFor({ state: 'detached' });
      if (!rollback) slow.release();
      await before.evaluate(() => window.releaseDmTestLock());
      if (legacy) {
        await composer(before).waitFor({ state: 'detached', timeout: 3500 });
        await step('The pending send detected the switch without a logout notification');
      }
      check(traffic.filter((op) => op === 'put').length === attempts, 'stale account tried to send');
    }
    await settings.locator('dialog[open] input[name=email]').waitFor();
    await settings.keyboard.press('Escape');
    await settings.locator('dialog[open]').waitFor({ state: 'detached' });
    await step('Verifying the second account has no existing inbox');
    const restored = rollback ? await newPage(alice.ctx) : settings;
    if (rollback) await go(restored, 'modern', '/inbox/messages');
    else await restored.goto(appOrigin + '/#/inbox/messages');
    await inbox(restored).getByLabel('Invitation code').waitFor();
    check(!(await inbox(restored).getByText(reply, { exact: true }).count()), 'previous contact on new account');
    if (rollback) {
      const author = await inbox(restored).locator('bdi').first().textContent();
      check(author?.startsWith('12D3KooW') && author !== alice.author, 'reloaded the wrong account');
      const selected = await selection(restored, author);
      await step('Reloaded public signer matches selected account = ' + selected.matched + ', imported = ' + selected.imported);
      check(selected.matched && selected.imported, 'wrong public author or missing import after reload');
      await restored.evaluate(() => {
        location.hash = '/settings';
      });
      await button(restored, /^log out$/i)
        .first()
        .waitFor();
      await restored.evaluate(() => {
        location.hash = '/inbox/messages';
      });
      await inbox(restored).getByLabel('Invitation code').waitFor();
      await step('Releasing the delayed tab after the sibling changed identities');
      const delayed = slow.p;
      last = delayed;
      slow.release();
      await delayed.evaluate(() => {
        location.hash = '/inbox/messages';
      });
      await inbox(delayed)
        .getByText(/Use a hosted profile/)
        .waitFor();
      check(!(await inbox(delayed).getByText(reply, { exact: true }).count()), 'delayed startup revived the previous conversation');
      await delayed.close();
    }
    await step('Logging out the imported disposable identity via the real settings UI');
    last = settings;
    await settings.bringToFront();
    await settings.goto(appOrigin + '/#/settings');
    let contacted = false;
    const onMail = (request) => {
      if (hosts.some((host) => request.url().startsWith(host.origin + '/'))) contacted = true;
    };
    settings.on('request', onMail);
    await button(settings, /^log out$/i)
      .first()
      .click();
    await button(settings, /^import account key$/i)
      .first()
      .waitFor();
    await waitForSelection(settings, alice.author, (s) => !s.imported && ((s.returning && s.matched) || s.guest));
    last = restored;
    if (rollback) {
      await step('Refusing to enroll a previously unmarked identity after logout in the stock tab');
      const attempts = traffic.filter((op) => op === 'enroll').length;
      await restored.bringToFront();
      await inbox(restored).evaluate((panel) => {
        const code = panel.querySelector('input[name=invitation]');
        if (code) {
          code.value = 'expired-session';
          code.form.requestSubmit();
        }
      });
      check(traffic.filter((op) => op === 'enroll').length === attempts, 'tried to enroll a logged-out identity');
      await inbox(restored)
        .getByText(/Use a hosted profile/)
        .waitFor();
    }
    // Older builds select a browsing guest. With Forge enabled by default,
    // logging out can instead restore the first local identity on the device.
    const returned = rollback ? await newPage(alice.ctx) : settings;
    if (rollback) returned.on('request', onMail);
    last = returned;
    await returned.setViewportSize({ width: 375, height: 812 });
    await go(returned, senderUi, '/inbox/messages');
    const reopen = button(inbox(returned), 'Open inbox and resume delivery');
    const signedOut = inbox(returned).getByText(/Use a hosted profile/);
    await signedOut.or(reopen).waitFor();
    const selected = await selection(returned, alice.author);
    check(!selected.imported, 'previous imported signer still active');
    if (selected.returning) {
      await step('Verifying the earlier local account stays paused after logout and reload in ' + senderUi);
      check(selected.matched, 'wrong returning account');
      await reopen.waitFor();
      await returned.reload();
      await reopen.waitFor();
      await inbox(returned).getByText(alice.author, { exact: true }).waitFor();
      check(!contacted, 'contacted a mailbox before reopening');
      const sdk = await returned.evaluate(() => performance.getEntriesByType('resource').some(({ name }) => /bitsocial_chat|native-dm-sdk|mail-client/.test(name)));
      check(!sdk, 'opened the client on a paused account');
      const body = await returned.locator('body').innerText();
      check(!body.includes('Private-M2-') && !body.includes(bob.author), 'restored a contact or preview before reopening');
      await checkTouchControls(returned);
      await shot(returned, senderUi + '-paused');
      await reopen.click();
      await openThread(returned, bob.author);
      await inbox(returned).getByText(reply, { exact: true }).waitFor();
      check(!(await composer(returned).inputValue()), 'recovered a stale draft');
      check(!(await inbox(returned).getByText(draft, { exact: true }).count()), 'stored a stale send');
      check(traffic.filter((op) => op === 'put').length === attempts, 'sent a stale draft after reopening');
      await step('Verified the original reply only after explicitly reopening the selected inbox');
    } else {
      check(selected.guest && !selected.matched, 'did not switch to a clean guest');
      await signedOut.waitFor();
      check(!contacted, 'contacted a mailbox after logout');
    }
    await step('Checking the stale conversation in the first tab');
    last = before;
    await composer(before).waitFor({ state: 'detached', timeout: 3500 });
    check(!(await inbox(before).getByText(reply, { exact: true }).count()), 'previous session remained visible in another tab');
    if (lifecycle) {
      await step('Disabling, verifying the public revocation, then enrolling a replacement on the same host');
      last = bob.p;
      await inbox(bob.p).getByText('Inbox settings', { exact: true }).click();
      await inbox(bob.p).locator('summary').filter({ hasText: 'Disable private messages' }).click();
      const invite = inbox(bob.p).getByLabel('Invitation code');
      await invite.fill(hosts[1].registration);
      await button(inbox(bob.p), 'Disable private messages').click();
      await inbox(bob.p)
        .getByText(/device is no longer authorized/)
        .waitFor({ timeout: 30000 });
      check((await api('profile', { author: bob.author, sequence: 2 })).enabled === false, 'public authorization survived revocation');
      await invite.fill(hosts[1].registration);
      await button(inbox(bob.p), 'Enable private messages').click();
      await inbox(bob.p).getByText('No message requests', { exact: true }).waitFor({ timeout: 30000 });
      check((await api('profile', { author: bob.author, sequence: 3 })).enabled === true, 'public replacement missing');
      await go(bob.p, 'modern', '/inbox/messages');
      await inbox(bob.p).getByText('No conversations yet', { exact: true }).waitFor();
      await step('Deleting only the disposable device database and refusing to replace the owner silently');
      await bob.ctx.setOffline(true);
      await bob.p.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const deletion = indexedDB.deleteDatabase('bitsocial-chat-m1-v1');
            deletion.onsuccess = () => resolve();
            deletion.onerror = () => reject(new Error('device deletion failed'));
          }),
      );
      await bob.ctx.setOffline(false);
      await go(bob.p, 'old', '/inbox/messages');
      await invite.fill(hosts[1].registration);
      await button(inbox(bob.p), 'Enable private messages').click();
      await inbox(bob.p)
        .getByText(/mailbox has changed/)
        .waitFor();
      check(!(await inbox(bob.p).getByText(first, { exact: true }).count()), 'stale data after device deletion');
    }
    if (legacy) {
      const probe = selected.returning ? { ...alice, p: returned } : await account(0, 'modern');
      await go(probe.p, 'modern', '/inbox/messages');
      const sibling = selected.returning ? settings : await accountTab(probe.ctx, 'legacy');
      await go(sibling, 'modern', '/settings');
      await button(sibling, 'Import account key').first().click();
      await step('Changing the saved account while publication waits for the profile lock');
      const key = 'seedit/dm-profile/' + probe.author;
      const panel = inbox(probe.p);
      const marker = () => probe.p.evaluate(() => Object.entries(localStorage).find(([key]) => /^seedit\.dm\.v1\/[^/]+$/.test(key))?.[1]);
      const previous = await marker();
      check(previous, 'expected a published route');
      await holdLock(probe.p, key);
      await panel.getByText('Inbox settings', { exact: true }).click();
      await panel.locator('summary').filter({ hasText: 'Disable private messages' }).click();
      await panel.getByLabel('Invitation code').fill(hosts[0].registration);
      await button(panel, 'Disable private messages').click();
      await probe.p.waitForFunction(async (key) => (await navigator.locks.query()).pending.some((lock) => lock.name === key), key);
      await importFreshKey(sibling);
      await sibling.locator('dialog[open] input[name=email]').waitFor();
      await waitForSelection(probe.p, probe.author, (s) => s.imported && !s.matched);
      last = probe.p;
      await probe.p.evaluate(() => window.releaseDmTestLock());
      await panel.getByText(/Use a hosted profile/).waitFor();
      check((await marker()) === previous, 'stale publication committed a marker');
      // The earlier host request can finish. No subsequent public edit may start.
      check((await api('profile', { author: probe.author, sequence: 1 })).enabled, 'previous account profile changed');
      await step('The stale tab stopped before editing the profile or its publication marker');
    }
    const blocks = await api('scan', { title, markers });
    check(errors.length === 0, errors.join(','));
    return {
      passed: true,
      scenario,
      engine: browser.browserType().name(),
      blocks,
      requests: traffic.filter((item) => item === 'put').length,
      failedPuts,
      networkReports,
    };
  } catch (error) {
    if (last && !last.isClosed()) await shot(last, 'failure').catch(() => {});
    const ui =
      last && !last.isClosed()
        ? await last
            .locator('body')
            .innerText({ timeout: 2000 })
            .catch(() => '')
        : '';
    let diagnostic = (error.message + ' ' + ui.slice(-480) + ' ' + errors.join(',')).replaceAll(rpc, '[node]').replace(/12D3KooW\S+/g, '[author]');
    for (const marker of markers) diagnostic = diagnostic.replaceAll(marker, '[test data]');
    return { passed: false, diagnostic: diagnostic.slice(0, 1200), traffic };
  } finally {
    for (const ctx of contexts) await ctx.close();
  }
}
