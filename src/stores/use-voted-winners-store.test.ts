// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const load = async (state: unknown) => {
  localStorage.setItem('directory-voted-winners', typeof state === 'string' ? state : JSON.stringify({ state, version: 0 }));
  vi.resetModules();
  return (await import('./use-voted-winners-store')).default.getState();
};

describe('useVotedWinnersStore', () => {
  beforeEach(() => localStorage.clear());

  it('restores the saved winners', async () => {
    const winners = { memes: { address: 'voted.bso', publicKey: 'KeyVoted' } };

    expect(await load({ winners })).toEqual({ winners });
  });

  // Every page that links a community reads the winners while it renders, so a damaged save must not reach it.
  it.each([null, {}, { winners: null }, { winners: { memes: null } }, { winners: { memes: { publicKey: 'Key' } } }, 'not json'])(
    'starts empty from damaged saved winners: %j',
    async (state) => {
      expect(await load(state)).toEqual({ winners: {} });
    },
  );

  // /s/<code> stops being a directory route once the published index drops the code, so nothing may be named after it.
  it('names no community after a directory that no longer exists', async () => {
    const { findVotedDirectoryCode } = await import('./use-voted-winners-store');
    const winners = { retired: { address: 'voted.bso' }, memes: { address: 'other.bso' } };

    expect(findVotedDirectoryCode(winners, 'voted.bso')).toBeUndefined();
    expect(findVotedDirectoryCode(winners, 'Other.bso')).toBe('memes');
  });
});
