import { describe, expect, it } from 'vitest';
import type { DirectoryList } from '../lib/utils/directory-list-utils';
import { VENDORED_DIRECTORY_CODES } from '../lib/utils/directory-codes';
import { resolveCommunityRouteSnapshot } from './use-resolved-community-route';

const funnyList: DirectoryList = {
  schemaVersion: 1,
  revision: 2,
  directoryCode: 'funny',
  communities: [
    { address: 'first-funny.bso', score: 1, addedAt: 1 },
    { address: 'best-funny.bso', score: 8, addedAt: 2 },
  ],
};

describe('resolveCommunityRouteSnapshot', () => {
  it('resolves a known directory route to its deterministic exact winner', () => {
    expect(resolveCommunityRouteSnapshot('funny', funnyList, false, null)).toMatchObject({
      communityAddress: 'best-funny.bso',
      directoryCode: 'funny',
      isDirectory: true,
      isResolving: false,
      winner: { address: 'best-funny.bso' },
    });
  });

  it('resolves a directory with votes to the community they chose, which the published list did not', () => {
    const revision = (votedWinner?: { address: string; publicKey?: string }, list: DirectoryList | null = funnyList) =>
      resolveCommunityRouteSnapshot('funny', list, false, null, undefined, votedWinner);

    expect(revision({ address: 'submitted.bso', publicKey: 'KeySubmitted' })).toMatchObject({
      communityAddress: 'submitted.bso',
      directoryCode: 'funny',
      // Without the revision, joining from the route subscribes to the exact community and records no directory choice.
      directoryRevision: undefined,
    });
    expect(revision({ address: 'first-funny.bso' })).toMatchObject({ communityAddress: 'first-funny.bso', directoryRevision: undefined });
    // The votes confirm the published winner.
    expect(revision({ address: 'best-funny.bso' })).toMatchObject({ communityAddress: 'best-funny.bso', directoryRevision: 2 });
    expect(revision()).toMatchObject({ communityAddress: 'best-funny.bso', directoryRevision: 2 });
    // A directory published after this build has no bundled list until its request completes.
    expect(revision({ address: 'submitted.bso' }, null)).toMatchObject({ communityAddress: 'submitted.bso', isResolving: false });
  });

  it('keeps explicit and unreserved community references independent from directory data', () => {
    expect(resolveCommunityRouteSnapshot('funny.bso', funnyList, false, null, undefined, { address: 'submitted.bso' })).toMatchObject({
      communityAddress: 'funny.bso',
      directoryCode: undefined,
      directoryList: null,
      isDirectory: false,
    });
    expect(resolveCommunityRouteSnapshot('unreserved-name', null, false, null).communityAddress).toBe('unreserved-name.bso');
  });

  it('waits for the published directories before resolving a well-formed code as a community', () => {
    const unsettled = { codes: VENDORED_DIRECTORY_CODES, settled: false };
    expect(resolveCommunityRouteSnapshot('dogs', null, false, null, unsettled)).toMatchObject({
      communityAddress: undefined,
      directoryCode: undefined,
      isResolving: true,
    });
    expect(resolveCommunityRouteSnapshot('dogs', null, false, null, { ...unsettled, settled: true })).toMatchObject({ communityAddress: 'dogs.bso', isResolving: false });
    expect(resolveCommunityRouteSnapshot('dogs', null, true, null, { codes: [...VENDORED_DIRECTORY_CODES, 'dogs'], settled: true })).toMatchObject({
      directoryCode: 'dogs',
      isResolving: true,
    });
    // addresses that can never be directory codes resolve immediately
    expect(resolveCommunityRouteSnapshot('dogs.bso', null, false, null, unsettled)).toMatchObject({ communityAddress: 'dogs.bso', isResolving: false });
    expect(resolveCommunityRouteSnapshot('unreserved-name', null, false, null, unsettled)).toMatchObject({
      communityAddress: 'unreserved-name.bso',
      isResolving: false,
    });
  });

  it('reports resolution only when a directory has no usable fallback winner', () => {
    expect(resolveCommunityRouteSnapshot('funny', null, true, null)).toMatchObject({ communityAddress: undefined, isResolving: true });
  });
});
