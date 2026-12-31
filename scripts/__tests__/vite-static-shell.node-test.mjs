import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { APP_PRELOAD_ATTRIBUTE as ATTRIBUTE } from '../vite-app-preload.mjs';
import { STATIC_SHELL_ATTRIBUTE, STATIC_SHELL_VARIANTS, injectStaticShell, inlineStartupStylesheets } from '../vite-static-shell.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('inlines startup stylesheets in place and keeps a disabled link for the runtime helper', () => {
  const html = [
    `<link rel="modulepreload" crossorigin href="./assets/app-A.js" ${ATTRIBUTE}>`,
    `<link rel="preload" as="style" crossorigin href="./assets/app-B.css" ${ATTRIBUTE}>`,
    '<link rel="stylesheet" href="./assets/other.css">',
  ].join('');
  const css = '.a{background:url(../assets/buttons/x.png)}.b{background:url("data:image/png;base64,AA")}.c{background:url(/abs.png)}';
  const output = inlineStartupStylesheets(html, ATTRIBUTE, './', (fileName) => {
    assert.equal(fileName, 'assets/app-B.css');
    return css;
  });
  assert.equal(
    output,
    [
      `<link rel="modulepreload" crossorigin href="./assets/app-A.js" ${ATTRIBUTE}>`,
      '<style>.a{background:url(assets/buttons/x.png)}.b{background:url("data:image/png;base64,AA")}.c{background:url(/abs.png)}</style>',
      `<link rel="stylesheet" crossorigin href="./assets/app-B.css" ${ATTRIBUTE} disabled>`,
      '<link rel="stylesheet" href="./assets/other.css">',
    ].join(''),
  );
  assert.throws(() => inlineStartupStylesheets(html, ATTRIBUTE, './', () => '</style><script>'), /cannot be inlined/);
});

test('adds the shell templates and insertion script after an empty root', () => {
  const output = injectStaticShell('<body><div id="root"></div></body>', { 'desktop-light': '<div class="app">shell</div>' }, 'modern');
  assert.match(output, /<div id="root"><\/div><template id="static-shell-desktop-light"><div class="app">shell<\/div><\/template><script>/);
  assert.throws(() => injectStaticShell('<body><div id="root">x</div></body>', {}, 'modern'), /no empty/);
  assert.throws(() => injectStaticShell('<body><div id="root"></div></body>', {}, undefined), /unknown ui mode/);
  assert.throws(() => injectStaticShell('<body><div id="root"></div></body>', { 'desktop-light': '' }, 'modern'), /desktop-light variant rendered nothing/);
});

const variants = { 'desktop-light': 'desktop light', 'desktop-dark': 'desktop dark', 'mobile-light': 'mobile light', 'mobile-dark': 'mobile dark' };

const loadFirstPaint = ({ search = '', hash = '', storage = {}, languages = ['en-US'], width = 1280, uiMode = 'modern', systemDark } = {}) => {
  const markup = Object.fromEntries(Object.entries(variants).map(([name, text]) => [name, `<div class="app">${text}</div>`]));
  const html = injectStaticShell('<!doctype html><html><body><div id="root"></div></body></html>', markup, uiMode);
  const dom = new JSDOM(html, { url: `https://seedit.test/${search}${hash}`, runScripts: 'outside-only' });
  for (const [key, value] of Object.entries(storage)) dom.window.localStorage.setItem(key, value);
  Object.defineProperty(dom.window.navigator, 'languages', { value: languages });
  Object.defineProperty(dom.window, 'innerWidth', { value: width });
  if (systemDark !== undefined) {
    dom.window.matchMedia = (query) => ({ matches: query === '(prefers-color-scheme: dark)' && systemDark });
  }
  // Run the inline script as the parser would, now that storage and the viewport are set.
  dom.window.eval(dom.window.document.querySelector('body > script').textContent);
  const shell = dom.window.document.getElementById('root').firstElementChild;
  return {
    shell: shell?.hasAttribute(STATIC_SHELL_ATTRIBUTE) ? shell.textContent : null,
    bodyTheme: dom.window.document.body.className,
  };
};

const loadWithShell = (options) => {
  const { shell, bodyTheme } = loadFirstPaint(options);
  return shell ? `${shell} / body ${bodyTheme}` : 'no shell';
};

test('shows the shell variant matching the visitor on the home page', () => {
  assert.equal(loadWithShell(), 'desktop light / body light');
  assert.equal(loadWithShell({ hash: '#/', storage: { theme: 'dark' } }), 'desktop dark / body dark');
  assert.equal(loadWithShell({ width: 375 }), 'mobile light / body light');
  assert.equal(loadWithShell({ storage: { i18nextLng: 'en' }, languages: ['fr-FR'] }), 'desktop light / body light');
  assert.equal(loadWithShell({ storage: { uiMode: 'modern' } }), 'desktop light / body light');
  assert.equal(loadWithShell({ uiMode: 'old', storage: { uiMode: 'old' } }), 'desktop light / body light');
  assert.equal(loadWithShell({ storage: { modernNavCollapsed: 'false', modernFeedView: 'card' } }), 'desktop light / body light');
  assert.equal(loadWithShell({ uiMode: 'old', storage: { uiMode: 'old', modernNavCollapsed: 'true', modernFeedView: 'compact' } }), 'desktop light / body light');
});

test('follows the system theme unless a theme was saved', () => {
  assert.equal(loadWithShell({ systemDark: true }), 'desktop dark / body dark');
  assert.equal(loadWithShell({ systemDark: true, width: 375 }), 'mobile dark / body dark');
  assert.equal(loadWithShell({ systemDark: false }), 'desktop light / body light');
  assert.equal(loadWithShell({ systemDark: true, storage: { theme: 'light' } }), 'desktop light / body light');
  assert.equal(loadWithShell({ systemDark: false, storage: { theme: 'dark' } }), 'desktop dark / body dark');
});

test('applies the theme before React even when the shell is skipped', () => {
  assert.deepEqual(loadFirstPaint({ storage: { uiMode: 'old' }, systemDark: true }), { shell: null, bodyTheme: 'dark' });
  assert.deepEqual(loadFirstPaint({ search: '?ui=old', storage: { theme: 'light' }, systemDark: true }), { shell: null, bodyTheme: 'light' });
  assert.deepEqual(loadFirstPaint({ hash: '#/settings', storage: { theme: 'dark' }, systemDark: false }), { shell: null, bodyTheme: 'dark' });
});

test('skips the shell when the first frame would differ', () => {
  assert.equal(loadWithShell({ hash: '#/s/all' }), 'no shell');
  assert.equal(loadWithShell({ languages: ['de-DE', 'en'] }), 'no shell');
  assert.equal(loadWithShell({ storage: { i18nextLng: 'de' } }), 'no shell');
  assert.equal(loadWithShell({ storage: { theme: 'sepia' } }), 'no shell');
  assert.equal(loadWithShell({ storage: { uiMode: 'old' } }), 'no shell');
  assert.equal(loadWithShell({ uiMode: 'old', storage: { uiMode: 'modern' } }), 'no shell');
  assert.equal(loadWithShell({ search: '?ui=old' }), 'no shell');
  assert.equal(loadWithShell({ storage: { 'content-options': '{"state":{"hideDefaultCommunities":true},"version":0}' } }), 'no shell');
  assert.equal(loadWithShell({ storage: { modernNavCollapsed: 'true' } }), 'no shell');
  assert.equal(loadWithShell({ storage: { modernFeedView: 'compact' } }), 'no shell');
});

test('renders the shell in a build:profile environment', () => {
  const variant = { 'desktop-light': STATIC_SHELL_VARIANTS['desktop-light'] };
  const output = execFileSync(process.execPath, [path.join(packageRoot, 'scripts/static-shell/render.mjs'), JSON.stringify(variant)], {
    cwd: packageRoot,
    encoding: 'utf8',
    env: { ...process.env, REACT_PERF_PROFILE: '1' },
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.match(JSON.parse(output).variants['desktop-light'], /^<div class="[^"]*\blight\b/);
});

test('renders every variant from the same account-free state', () => {
  // Variants render one after another in one process. Effects from an earlier render must not reach a later one,
  // as an account created by the missing-account recovery would replace the account icon with its avatar.
  const copies = Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`copy-${index}`, STATIC_SHELL_VARIANTS['mobile-dark']]));
  const output = execFileSync(process.execPath, [path.join(packageRoot, 'scripts/static-shell/render.mjs'), JSON.stringify(copies)], {
    cwd: packageRoot,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  // React numbers useId values with one counter for every root in the process, so each render gets new ones.
  const [first, ...rest] = Object.values(JSON.parse(output).variants).map((markup) => markup.replace(/_r_[0-9a-z]+_/g, '_r_'));
  rest.forEach((markup, index) => assert.ok(markup === first, `render ${index + 2} differs from the first render`));
});

test('writes the full shell JSON before exiting when its reader is slow', async () => {
  const copies = Object.fromEntries(Array.from({ length: 24 }, (_, index) => [`copy-${index}`, STATIC_SHELL_VARIANTS['mobile-dark']]));
  const child = spawn(process.execPath, [path.join(packageRoot, 'scripts/static-shell/render.mjs'), JSON.stringify(copies)], {
    cwd: packageRoot,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const finished = once(child, 'close');
  let output = '';
  child.stdout.setEncoding('utf8');
  for await (const chunk of child.stdout) {
    // Let the pipe fill so the renderer has to finish an asynchronous write.
    if (!output) await delay(250);
    output += chunk;
  }
  const [code] = await finished;
  assert.equal(code, 0);
  assert.deepEqual(Object.keys(JSON.parse(output).variants), Object.keys(copies));
});
