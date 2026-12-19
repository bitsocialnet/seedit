import { SUPPORTED_LANGUAGES } from './languages';

// Initial translation requests can finish before the service worker controls the page.
// Keep only languages i18next requests, independent of Workbox's versioned app shell.
const openCache = async () => caches.open('seedit-translations');

async function parseBundle(response: Response) {
  const translations = await response.json();
  // All supported languages include this label. Don't replace a working bundle with a JSON error page.
  if (typeof translations?.all !== 'string' || !translations.all) throw new Error('Invalid translation bundle');
  return translations;
}

async function readSaved(cache: Cache | undefined, url: string) {
  const saved = await cache?.match(url);
  if (saved) return parseBundle(saved);
}

export const translationBackend = {
  type: 'backend' as const,
  async read(language: string, namespace: string) {
    if (!SUPPORTED_LANGUAGES.includes(language) || namespace !== 'default') throw new Error('Unsupported translation bundle');

    const url = `./translations/${language}/${namespace}.json`;
    const cache = openCache().catch(() => undefined);
    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      try {
        response = await fetch(url, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`Translation request failed (${response.status})`);
        const translations = await parseBundle(response.clone());
        // A full or disabled cache must not prevent use of a fresh translation.
        await (await cache)?.put(url, response).catch(() => undefined);
        return translations;
      } catch (error) {
        const saved = await readSaved(await cache, url).catch(() => undefined);
        if (saved) return saved;
        // Retry a transient failure only once, on a first online visit without a usable fallback.
        if (attempt || !navigator.onLine || (response && response.status < 500)) throw error;
      }
    }
  },
};
