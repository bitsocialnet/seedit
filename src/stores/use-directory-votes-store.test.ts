// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useDirectoryVotesStore, { type StoredDirectoryVote } from './use-directory-votes-store';

const STORAGE_KEY = 'directory-votes';
const vote = (contestId: string): StoredDirectoryVote => ({
  address: '0xabc',
  contestId,
  topic: 'topic',
  community: { publicKey: '12D3KooWCommunity' },
  blockNumber: 1800,
});
const storedKeys = () => Object.keys(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').state.votes);

describe('useDirectoryVotesStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useDirectoryVotesStore.setState({ votes: {} });
  });

  it('keeps a vote another tab saved when this tab writes next', async () => {
    useDirectoryVotesStore.getState().setVote(vote('a'));
    // Another tab, loaded with the same votes, casts one more and saves.
    const otherTab = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    otherTab.state.votes['0xabc:b'] = vote('b');
    localStorage.setItem(STORAGE_KEY, JSON.stringify(otherTab));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    await vi.waitFor(() => expect(useDirectoryVotesStore.getState().votes).toHaveProperty(['0xabc:b']));

    useDirectoryVotesStore.getState().removeVote('0xabc', 'a');

    expect(storedKeys()).toEqual(['0xabc:b']);
  });

  it('keeps a vote the browser could not save, also when the saved votes are read again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    useDirectoryVotesStore.getState().setVote(vote('a'));
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    const changed = { ...vote('a'), community: { publicKey: '12D3KooWOther' } };

    expect(() => useDirectoryVotesStore.getState().setVote(changed)).not.toThrow();
    await useDirectoryVotesStore.persist.rehydrate();
    expect(useDirectoryVotesStore.getState().votes['0xabc:a']).toEqual(changed);

    // Saved with the next vote, once there is room again.
    setItem.mockRestore();
    useDirectoryVotesStore.getState().setVote(vote('b'));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').state.votes).toEqual({ '0xabc:a': changed, '0xabc:b': vote('b') });
    warn.mockRestore();
  });

  it('gives way to what another tab saves after a save failed here, so it cannot hide or erase that vote', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    useDirectoryVotesStore.getState().setVote(vote('a'));
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    useDirectoryVotesStore.getState().setVote({ ...vote('a'), community: { publicKey: '12D3KooWOther' } });
    setItem.mockRestore();

    const votesOfOtherTab = { '0xabc:a': { ...vote('a'), community: { publicKey: '12D3KooWNewest' } }, '0xabc:b': vote('b') };
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { votes: votesOfOtherTab }, version: 0 }));
    await useDirectoryVotesStore.persist.rehydrate();
    expect(useDirectoryVotesStore.getState().votes).toEqual(votesOfOtherTab);

    useDirectoryVotesStore.getState().setVote(vote('c'));
    expect(storedKeys()).toEqual(['0xabc:a', '0xabc:b', '0xabc:c']);
    warn.mockRestore();
  });

  it('ignores saves to other storage keys', () => {
    useDirectoryVotesStore.getState().setVote(vote('a'));
    const before = useDirectoryVotesStore.getState().votes;

    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));

    expect(useDirectoryVotesStore.getState().votes).toBe(before);
  });
});
