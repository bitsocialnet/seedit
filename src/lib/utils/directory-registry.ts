// Which directories exist, and their display metadata, come from the published defaults file in
// bitsocialnet/lists, so a release keeps learning about directories added after it was built.
// The bundled defaults and lists remain the offline fallback.

import { getDirectoryCodes, isWellFormedDirectoryCode, setPublishedDirectoryCodes, type SeeditDirectoryCode } from './directory-codes';
import { normalizeDirectoryDefaultsData, type DirectoryDefaultsData } from './directory-list-utils';
import { vendoredDirectoryDefaults } from './vendored-directory-lists';

export const DIRECTORY_DEFAULTS_URL = 'https://raw.githubusercontent.com/bitsocialnet/lists/master/seedit-directories/seedit-directories-defaults.json';
const CACHE_KEY = 'seedit-directory-defaults-cache';
const REVALIDATE_INTERVAL_MS = 60 * 60 * 1000;
const FETCH_RETRY_DELAY_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 10 * 1000;

/**
 * `pending` until this page load's first defaults request finishes; `published` once a request has succeeded;
 * `fallback` while every request has failed, so only bundled or cached codes are known.
 */
export type DirectoryRegistryStatus = 'pending' | 'published' | 'fallback';

export interface DirectoryRegistrySnapshot {
  codes: readonly SeeditDirectoryCode[];
  defaults: DirectoryDefaultsData;
  status: DirectoryRegistryStatus;
  /** False until this page load's first defaults request finishes, even when a cached copy already supplies codes. */
  settled: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Unknown route formats are ignored. A malformed entry for a supported route invalidates the index. */
export const normalizePublishedDirectoryDefaults = (raw: unknown): DirectoryDefaultsData | null => {
  if (!isRecord(raw) || !isRecord(raw.directories) || Array.isArray(raw.directories)) return null;
  const entries = Object.entries(raw.directories);
  const directories = entries.filter(([code]) => isWellFormedDirectoryCode(code));
  if (entries.length && !directories.length) return null;
  if (directories.some(([code, entry]) => !isRecord(entry) || entry.directoryCode !== code)) return null;
  return normalizeDirectoryDefaultsData({ ...raw, directories: Object.fromEntries(directories) });
};

const readCachedDefaults = (): DirectoryDefaultsData | null => {
  try {
    const cached = globalThis.localStorage?.getItem(CACHE_KEY);
    return cached ? normalizePublishedDirectoryDefaults(JSON.parse(cached)) : null;
  } catch {
    return null;
  }
};

const writeCachedDefaults = (defaults: DirectoryDefaultsData) => {
  try {
    globalThis.localStorage?.setItem(CACHE_KEY, JSON.stringify(defaults));
  } catch {
    // Storage can be full or blocked; the in-memory copy still serves this session.
  }
};

let publishedDefaults = readCachedDefaults();
if (publishedDefaults) setPublishedDirectoryCodes(Object.keys(publishedDefaults.directories));

const createSnapshot = (status: DirectoryRegistryStatus): DirectoryRegistrySnapshot => ({
  codes: getDirectoryCodes(),
  defaults: publishedDefaults ?? vendoredDirectoryDefaults,
  status,
  settled: status !== 'pending',
});

// A cached copy can predate a directory published since, so only this page load's request settles the codes.
let snapshot = createSnapshot('pending');
const listeners = new Set<() => void>();
let inFlightFetch: Promise<void> | null = null;
let revalidationTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
let lastFetchSuccessAt = 0;
let lastFetchAttemptAt = 0;

export const getDirectoryRegistrySnapshot = (): DirectoryRegistrySnapshot => snapshot;

export const fetchPublishedDirectoryDefaults = (timeoutMs = FETCH_TIMEOUT_MS): Promise<unknown> => {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  return fetch(DIRECTORY_DEFAULTS_URL, { cache: 'no-cache', signal: controller.signal })
    .then((response) => {
      if (!response.ok) throw new Error(`Directory defaults request failed with ${response.status}`);
      return response.json();
    })
    .finally(() => globalThis.clearTimeout(timeout));
};

const shouldRevalidate = (): boolean => {
  const now = Date.now();
  if (lastFetchSuccessAt > 0 && now - lastFetchSuccessAt < REVALIDATE_INTERVAL_MS) return false;
  return lastFetchAttemptAt === 0 || now - lastFetchAttemptAt >= FETCH_RETRY_DELAY_MS;
};

const getNextRevalidationDelay = (): number => {
  const now = Date.now();
  if (lastFetchSuccessAt > 0 && now - lastFetchSuccessAt < REVALIDATE_INTERVAL_MS) return REVALIDATE_INTERVAL_MS - (now - lastFetchSuccessAt);
  if (lastFetchAttemptAt > 0 && now - lastFetchAttemptAt < FETCH_RETRY_DELAY_MS) return FETCH_RETRY_DELAY_MS - (now - lastFetchAttemptAt);
  return 0;
};

/** While anything is subscribed, refresh hourly (or retry after a failure) even if the tab never changes visibility. */
const scheduleRevalidation = () => {
  if (revalidationTimer) globalThis.clearTimeout(revalidationTimer);
  revalidationTimer = null;
  if (listeners.size === 0) return;

  revalidationTimer = globalThis.setTimeout(() => {
    revalidationTimer = null;
    if (!revalidateDirectoryRegistry()) scheduleRevalidation();
  }, getNextRevalidationDelay());
};

/** Refresh the published defaults at most hourly. The returned request never rejects. */
export const revalidateDirectoryRegistry = (): Promise<void> | null => {
  if (inFlightFetch) return inFlightFetch;
  if (!shouldRevalidate()) return null;

  lastFetchAttemptAt = Date.now();
  let changed = false;
  inFlightFetch = fetchPublishedDirectoryDefaults()
    .then((payload) => {
      const remoteDefaults = normalizePublishedDirectoryDefaults(payload);
      if (!remoteDefaults) throw new Error('Invalid directory defaults response');
      lastFetchSuccessAt = Date.now();
      // A lagging CDN edge can serve an older file than the one already cached.
      if ((remoteDefaults.updatedAt ?? 0) < (publishedDefaults?.updatedAt ?? 0)) return;

      changed = JSON.stringify(remoteDefaults) !== JSON.stringify(publishedDefaults);
      publishedDefaults = remoteDefaults;
      setPublishedDirectoryCodes(Object.keys(remoteDefaults.directories));
      writeCachedDefaults(remoteDefaults);
    })
    .catch((error) => console.warn('Failed to refresh Seedit directory defaults:', error))
    .finally(() => {
      inFlightFetch = null;
      const status = lastFetchSuccessAt > 0 ? 'published' : 'fallback';
      // Hourly refreshes usually change nothing; only a change of codes or status re-renders subscribers.
      if (changed || status !== snapshot.status) {
        snapshot = createSnapshot(status);
        listeners.forEach((listener) => listener());
      }
      scheduleRevalidation();
    });

  return inFlightFetch;
};

const handleVisibilityChange = () => {
  if (document.visibilityState === 'visible') void revalidateDirectoryRegistry();
};

export const subscribeToDirectoryRegistry = (listener: () => void): (() => void) => {
  listeners.add(listener);
  if (listeners.size === 1 && typeof document !== 'undefined') document.addEventListener('visibilitychange', handleVisibilityChange);
  if (!revalidateDirectoryRegistry()) scheduleRevalidation();

  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', handleVisibilityChange);
    if (revalidationTimer) globalThis.clearTimeout(revalidationTimer);
    revalidationTimer = null;
  };
};
