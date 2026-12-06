import { afterEach, describe, expect, it, vi } from 'vitest';
import { isForgeImagesHostname } from './forge-images-config';
import { getRuntimeProviders } from './providers';

describe('isForgeImagesHostname', () => {
  it.each([
    'seedit.app',
    's.seedit.app',
    'seedit.eth.limo',
    'seedit.online',
    'seedit.today',
    'seedit.bso.limo',
    'localhost',
    'seedit.localhost',
    'SEEDIT.APP',
    'seedit.app.',
  ])("accepts %s, on Seedit's Forge Images widget", (hostname) => {
    expect(isForgeImagesHostname(hostname)).toBe(true);
  });

  it.each(['my-seedit-fork.example', 'fork.eth.limo', 'notseedit.app', 'seedit.app.evil.example', 'seedit.eth.link', 'seedit.netlify.app', '127.0.0.1', ''])(
    'rejects %s, which Turnstile refuses',
    (hostname) => {
      expect(isForgeImagesHostname(hostname)).toBe(false);
    },
  );
});

describe('getRuntimeProviders on a hostname Forge Images does not accept', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves Forge Images out on web only', () => {
    vi.stubGlobal('window', { location: { hostname: 'my-seedit-fork.example' } });
    expect(getRuntimeProviders('web').map(({ id }) => id)).toEqual([]);
    expect(getRuntimeProviders('electron').map(({ id }) => id)).toContain('forge');
  });
});
