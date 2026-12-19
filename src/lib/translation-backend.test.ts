import i18next from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translationBackend } from './translation-backend';

const english = './translations/en/default.json';
const italian = './translations/it/default.json';
const request = vi.fn<typeof fetch>();

async function start(lng: string) {
  const i18n = i18next.createInstance();
  await i18n.use(translationBackend).init({ lng, fallbackLng: 'en', ns: ['default'], defaultNS: 'default' });
  return i18n;
}

describe('translation backend', () => {
  beforeEach(() => {
    const saved = new Map<string, Response>();
    vi.stubGlobal('caches', {
      open: async () => ({
        put: async (url: string, response: Response) => saved.set(url, response.clone()),
        match: async (url: string) => saved.get(url)?.clone(),
      }),
    });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', request);
    request.mockImplementation(async (url) => Response.json(url === english ? { home: 'Home', all: 'All' } : { all: 'Tutti' }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    request.mockReset();
  });

  it('loads only the selected language and English and uses both on the first offline reload', async () => {
    await start('it');
    expect(request.mock.calls.map(([url]) => url).sort()).toEqual([english, italian]);

    request.mockRejectedValue(new TypeError('Offline'));
    const offline = await start('it');
    expect(offline.t('all')).toBe('Tutti');
    expect(offline.t('home')).toBe('Home');
    await offline.changeLanguage('en');
    expect(offline.t('all')).toBe('All');
    await offline.changeLanguage('it');
    expect(offline.t('all')).toBe('Tutti');
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('falls back to cached English without retrying an uncached language offline', async () => {
    await start('en');
    vi.stubGlobal('navigator', { onLine: false });
    request.mockRejectedValue(new TypeError('Offline'));
    expect((await start('it')).t('all')).toBe('All');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('revalidates used languages and keeps the last valid response across failures', async () => {
    await start('en');
    request.mockResolvedValueOnce(Response.json({ all: 'Updated' }));
    expect((await start('en')).t('all')).toBe('Updated');
    expect(request).toHaveBeenLastCalledWith(english, { cache: 'no-cache' });
    for (const response of [
      new Response('Unavailable', { status: 503 }),
      new Response('<html>'),
      Response.json(null),
      Response.json({}),
      Response.json({ error: 'maintenance' }),
    ]) {
      request.mockResolvedValueOnce(response);
      expect((await start('en')).t('all')).toBe('Updated');
    }
  });

  it('recovers from one transient failure on a new online visit', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect((await start('en')).t('all')).toBe('All');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    async () => {
      throw new Error('Read failed');
    },
    async () => Response.json({}),
  ])('treats an unreadable cache entry as a miss', async (match) => {
    vi.stubGlobal('caches', { open: async () => ({ match, put: async () => undefined }) });
    request.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect((await start('en')).t('all')).toBe('All');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('limits retries if an uncached origin stays unreachable', async () => {
    request.mockRejectedValue(new TypeError('Connection failed'));
    await start('en');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('still translates online if Cache Storage is unavailable or full', async () => {
    vi.stubGlobal('caches', undefined);
    expect((await start('en')).t('all')).toBe('All');
    vi.stubGlobal('caches', { open: async () => ({ put: vi.fn().mockRejectedValue(new Error('Quota exceeded')) }) });
    expect((await start('it')).t('all')).toBe('Tutti');
  });
});
