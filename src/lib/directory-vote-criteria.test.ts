// @vitest-environment jsdom

import './test-utils/jsdom-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import vendoredManifestSource from '../data/seedit-directory-criteria.jsonc?raw';
import {
  __resetDirectoryVoteCriteriaForTests,
  DIRECTORY_VOTE_CRITERIA_URL,
  getCachedDirectoryVoteCriteria,
  getVendoredDirectoryVoteCriteria,
  loadDirectoryVoteCriteria,
  parseDirectoryVoteCriteria,
  subscribeDirectoryVoteCriteria,
} from './directory-vote-criteria';
import { getDirectoryCodeFromContestId } from './directory-vote-contest-id';
import { vendoredDirectoryDefaults } from './utils/vendored-directory-lists';

const withUpdatedMemesContest = (suffix: number) =>
  vendoredManifestSource.replace('"contestId": "seedit-dir-memes-vote-test-1"', `"contestId": "seedit-dir-memes-vote-test-${suffix}"`);

describe('directory-vote-criteria', () => {
  beforeEach(() => {
    __resetDirectoryVoteCriteriaForTests();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('has one test contest for each bundled directory, on the testnet gate', () => {
    const manifest = getVendoredDirectoryVoteCriteria();

    expect([...manifest.criteriaByDirectoryCode.keys()].sort()).toEqual(Object.keys(vendoredDirectoryDefaults.directories).sort());
    expect(manifest.criteriaByDirectoryCode.get('memes')?.contestId).toBe('seedit-dir-memes-vote-test-1');
    expect(manifest.criteria.every(({ bucketChainId }) => bucketChainId === 84532)).toBe(true);
  });

  it('parses JSONC and maps contest ids in both directions', () => {
    const manifest = parseDirectoryVoteCriteria(`// downloaded from the canonical lists repository\n${vendoredManifestSource}`);

    expect(getDirectoryCodeFromContestId('seedit-dir-gaming-vote-test-12')).toBe('gaming');
    expect(getDirectoryCodeFromContestId('seedit-dir-news-vote-1')).toBe('news');
    expect(getDirectoryCodeFromContestId('not-a-directory-contest')).toBeUndefined();
    expect(manifest.criteriaByDirectoryCode.get('gaming')?.contestId).toBe('seedit-dir-gaming-vote-test-1');
  });

  it('rejects a contest id that does not encode a directory code', () => {
    const source = vendoredManifestSource.replace('"contestId": "seedit-dir-memes-vote-test-1"', '"contestId": "random-community-vote"');

    expect(() => parseDirectoryVoteCriteria(source)).toThrow('does not encode a directory code');
  });

  it('rejects two contests that map to the same directory code', () => {
    const manifest = JSON.parse(vendoredManifestSource);
    const memesContest = manifest.contests.find((contest: { contestId: string }) => contest.contestId === 'seedit-dir-memes-vote-test-1');
    manifest.contests.push({ ...memesContest, contestId: 'seedit-dir-memes-vote-test-2' });

    expect(() => parseDirectoryVoteCriteria(JSON.stringify(manifest))).toThrow('more than one contest for s/memes');
  });

  it('fetches, validates, and caches the canonical runtime manifest', async () => {
    const remoteSource = withUpdatedMemesContest(2);
    const fetchMock = vi.fn().mockResolvedValue(new Response(remoteSource, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const remote = await loadDirectoryVoteCriteria();

    expect(fetchMock).toHaveBeenCalledWith(DIRECTORY_VOTE_CRITERIA_URL, expect.objectContaining({ cache: 'no-cache', signal: expect.any(AbortSignal) }));
    expect(remote.criteriaByDirectoryCode.get('memes')?.contestId).toBe('seedit-dir-memes-vote-test-2');

    expect(await loadDirectoryVoteCriteria()).toBe(remote);
    expect(fetchMock).toHaveBeenCalledOnce();

    __resetDirectoryVoteCriteriaForTests();
    fetchMock.mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const cached = await loadDirectoryVoteCriteria();
    expect(cached.criteriaByDirectoryCode.get('memes')?.contestId).toBe('seedit-dir-memes-vote-test-2');
  });

  it('notifies subscribers only when runtime criteria change', async () => {
    getCachedDirectoryVoteCriteria();
    const listener = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(new Response(vendoredManifestSource, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const unsubscribe = subscribeDirectoryVoteCriteria(listener);
    await loadDirectoryVoteCriteria();

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();

    __resetDirectoryVoteCriteriaForTests();
    localStorage.clear();
    getCachedDirectoryVoteCriteria();
    fetchMock.mockResolvedValue(new Response(withUpdatedMemesContest(2), { status: 200 }));
    const changedListener = vi.fn();
    const unsubscribeChanged = subscribeDirectoryVoteCriteria(changedListener);
    await loadDirectoryVoteCriteria();

    expect(changedListener).toHaveBeenCalledOnce();
    unsubscribeChanged();
  });

  it('keeps the contest object of every directory a fetched manifest did not change', async () => {
    const before = getCachedDirectoryVoteCriteria();
    const unchangedCodes = [...before.criteriaByDirectoryCode.keys()].filter((code) => code !== 'memes');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(withUpdatedMemesContest(2), { status: 200 })));

    const after = await loadDirectoryVoteCriteria();

    // The tally of an open directory page is keyed by this object: a new one for the same contest would stop the page's votes.
    expect(unchangedCodes.length).toBeGreaterThan(0);
    for (const code of unchangedCodes) expect(after.criteriaByDirectoryCode.get(code)).toBe(before.criteriaByDirectoryCode.get(code));
    expect(after.criteria).toEqual([...after.criteriaByDirectoryCode.values()]);
    expect(after.criteriaByDirectoryCode.get('memes')).not.toBe(before.criteriaByDirectoryCode.get('memes'));
    expect(after.criteriaByDirectoryCode.get('memes')?.contestId).not.toBe(before.criteriaByDirectoryCode.get('memes')?.contestId);
  });

  it('keeps every contest object when a fetched manifest only writes its fields in another order', async () => {
    const before = getCachedDirectoryVoteCriteria();
    const reverseKeys = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(reverseKeys);
      if (!value || typeof value !== 'object') return value;
      return Object.fromEntries(
        Object.entries(value)
          .reverse()
          .map(([key, nested]) => [key, reverseKeys(nested)]),
      );
    };
    const reordered = JSON.stringify(reverseKeys(JSON.parse(vendoredManifestSource)));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(reordered, { status: 200 })));

    expect(await loadDirectoryVoteCriteria()).toBe(before);
  });

  it('falls back to the vendored manifest when storage is blocked and throws on every call', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);

    expect(getCachedDirectoryVoteCriteria().criteria).toHaveLength(11);
  });

  it('falls back to the vendored manifest when the network and cache are unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const manifest = await loadDirectoryVoteCriteria();

    expect(manifest.criteria).toHaveLength(11);
    expect(manifest.criteriaByDirectoryCode.get('memes')?.contestId).toBe('seedit-dir-memes-vote-test-1');
    expect(getCachedDirectoryVoteCriteria()).toBe(manifest);
  });

  it('warns once about a manifest that is not published yet, however often it is requested', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => new Response('404: Not Found', { status: 404 })),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000_000);

    expect((await loadDirectoryVoteCriteria()).criteriaByDirectoryCode.get('memes')?.contestId).toBe('seedit-dir-memes-vote-test-1');
    now.mockReturnValue(1_000_000_000 + 24 * 60 * 60 * 1000);
    await loadDirectoryVoteCriteria();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledOnce();
    expect(error).not.toHaveBeenCalled();
  });
});
