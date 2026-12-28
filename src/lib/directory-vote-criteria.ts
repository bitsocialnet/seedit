import { deriveDirectoryCriteria, type Criteria } from '@bitsocial/pubsub-voting';
import stripJsonComments from 'strip-json-comments';
import vendoredManifestSource from '../data/seedit-directory-criteria.jsonc?raw';
import { getDirectoryCodeFromContestId } from './directory-vote-contest-id';

export const DIRECTORY_VOTE_CRITERIA_URL = 'https://raw.githubusercontent.com/bitsocialnet/lists/master/seedit-directory-criteria.jsonc';

const LOCALSTORAGE_KEY = 'seedit-directory-vote-criteria-cache';
const LOCALSTORAGE_TIMESTAMP_KEY = 'seedit-directory-vote-criteria-cache-timestamp';
const CACHE_MAX_AGE_MS = 60 * 60 * 1000;
const FETCH_RETRY_DELAY_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 10 * 1000;

interface DirectoryVoteCriteria {
  criteria: Criteria[];
  criteriaByDirectoryCode: ReadonlyMap<string, Criteria>;
}

let cachedCriteria: DirectoryVoteCriteria | undefined;
let inFlightFetch: Promise<DirectoryVoteCriteria> | undefined;
let lastFetchAttemptAt: number | undefined;
let lastFetchSuccessAt: number | undefined;
// The canonical manifest is not published yet, so every request fails until it is: say so once, not on every retry.
let hasWarnedFetchFailure = false;
const criteriaListeners = new Set<() => void>();

export const parseDirectoryVoteCriteria = (source: string): DirectoryVoteCriteria => {
  const manifest = JSON.parse(stripJsonComments(source));
  const criteria = deriveDirectoryCriteria(manifest);
  const criteriaByDirectoryCode = new Map<string, Criteria>();

  for (const contestCriteria of criteria) {
    const directoryCode = getDirectoryCodeFromContestId(contestCriteria.contestId);
    if (!directoryCode) {
      throw new Error(`Directory vote contestId does not encode a directory code: ${contestCriteria.contestId}`);
    }
    if (criteriaByDirectoryCode.has(directoryCode)) {
      throw new Error(`Directory vote manifest defines more than one contest for s/${directoryCode}`);
    }
    criteriaByDirectoryCode.set(directoryCode, contestCriteria);
  }

  return { criteria, criteriaByDirectoryCode };
};

export const getVendoredDirectoryVoteCriteria = (): DirectoryVoteCriteria => parseDirectoryVoteCriteria(vendoredManifestSource);

const getLocalStorage = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

const readCachedSource = (): { source: string; savedAt?: number } | undefined => {
  const storage = getLocalStorage();
  if (!storage) return undefined;

  try {
    const source = storage.getItem(LOCALSTORAGE_KEY);
    if (!source) return undefined;
    parseDirectoryVoteCriteria(source);
    const savedAtValue = Number(storage.getItem(LOCALSTORAGE_TIMESTAMP_KEY));
    return { source, ...(Number.isFinite(savedAtValue) && savedAtValue > 0 ? { savedAt: savedAtValue } : {}) };
  } catch (error) {
    console.warn('Invalid directory vote criteria cache, clearing it:', error);
    // Blocked storage can throw on every call; the vendored manifest must still load.
    try {
      storage.removeItem(LOCALSTORAGE_KEY);
      storage.removeItem(LOCALSTORAGE_TIMESTAMP_KEY);
    } catch {}
    return undefined;
  }
};

const saveCachedSource = (source: string) => {
  try {
    const storage = getLocalStorage();
    storage?.setItem(LOCALSTORAGE_KEY, source);
    storage?.setItem(LOCALSTORAGE_TIMESTAMP_KEY, Date.now().toString());
  } catch (error) {
    console.warn('Failed to cache directory vote criteria:', error);
  }
};

/** A contest's content whatever order its fields are written in: its topic, the hash of the sorted fields, ignores that order too. */
const getContestContent = (contest: Criteria): string =>
  JSON.stringify(contest, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([first], [second]) => (first < second ? -1 : 1)))
      : value,
  );

/** A contest a new manifest did not change keeps its object. The tally of an open page is keyed by it: a second object for the same contest would stop that page's votes. */
const keepUnchangedContests = (parsed: DirectoryVoteCriteria, previous: DirectoryVoteCriteria | undefined): DirectoryVoteCriteria => {
  const previousContests = new Map(previous?.criteria.map((contest) => [getContestContent(contest), contest]));
  const criteriaByDirectoryCode = new Map(
    [...parsed.criteriaByDirectoryCode].map(([code, contest]) => [code, previousContests.get(getContestContent(contest)) ?? contest]),
  );
  const criteria = [...criteriaByDirectoryCode.values()];
  const isUnchanged = previous?.criteria.length === criteria.length && criteria.every((contest, index) => contest === previous.criteria[index]);
  return isUnchanged ? previous : { criteria, criteriaByDirectoryCode };
};

const notifyCriteriaListeners = () => {
  for (const listener of criteriaListeners) listener();
};

export const getCachedDirectoryVoteCriteria = (): DirectoryVoteCriteria => {
  if (cachedCriteria) return cachedCriteria;
  const cached = readCachedSource();
  if (cached) {
    cachedCriteria = parseDirectoryVoteCriteria(cached.source);
    lastFetchSuccessAt = cached.savedAt;
  } else {
    cachedCriteria = getVendoredDirectoryVoteCriteria();
  }
  return cachedCriteria;
};

const fetchDirectoryVoteCriteria = async (): Promise<DirectoryVoteCriteria> => {
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(DIRECTORY_VOTE_CRITERIA_URL, { cache: 'no-cache', signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const source = await response.text();
    const previous = cachedCriteria;
    cachedCriteria = keepUnchangedContests(parseDirectoryVoteCriteria(source), previous);
    lastFetchSuccessAt = Date.now();
    saveCachedSource(source);
    if (cachedCriteria !== previous) notifyCriteriaListeners();
    return cachedCriteria;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`Timed out fetching ${DIRECTORY_VOTE_CRITERIA_URL}`);
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
};

export const loadDirectoryVoteCriteria = async (): Promise<DirectoryVoteCriteria> => {
  const now = Date.now();
  if (cachedCriteria && lastFetchSuccessAt !== undefined && now - lastFetchSuccessAt < CACHE_MAX_AGE_MS) {
    return cachedCriteria;
  }
  if (inFlightFetch) return inFlightFetch;
  if (cachedCriteria && lastFetchAttemptAt !== undefined && now - lastFetchAttemptAt < FETCH_RETRY_DELAY_MS) {
    return cachedCriteria;
  }

  lastFetchAttemptAt = now;
  inFlightFetch = fetchDirectoryVoteCriteria()
    .catch((error) => {
      if (!hasWarnedFetchFailure) console.warn(`Failed to fetch directory vote criteria from ${DIRECTORY_VOTE_CRITERIA_URL}:`, error);
      hasWarnedFetchFailure = true;
      return getCachedDirectoryVoteCriteria();
    })
    .finally(() => {
      inFlightFetch = undefined;
    });
  return inFlightFetch;
};

export const subscribeDirectoryVoteCriteria = (listener: () => void) => {
  criteriaListeners.add(listener);
  void loadDirectoryVoteCriteria().catch((error) => console.error('Failed to load directory vote criteria', error));
  return () => {
    criteriaListeners.delete(listener);
  };
};

export const __resetDirectoryVoteCriteriaForTests = () => {
  cachedCriteria = undefined;
  inFlightFetch = undefined;
  lastFetchAttemptAt = undefined;
  lastFetchSuccessAt = undefined;
  hasWarnedFetchFailure = false;
  criteriaListeners.clear();
};
