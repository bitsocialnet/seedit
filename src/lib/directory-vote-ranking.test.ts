// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import type { ContestTally } from '@bitsocial/pubsub-voting';
import { pickVoteWinner, rankDirectoryCommunitiesByVoteTally } from './directory-vote-ranking';

const communities = [
  { address: 'manual-winner.bso', publicKey: '12D3KooWManual', score: 100, addedAt: 2 },
  { address: 'vote-winner.bso', publicKey: '12D3KooWVote', score: 1, addedAt: 1 },
  { address: 'no-votes.bso', publicKey: '12D3KooWNone', score: 50, addedAt: 3 },
];

describe('rankDirectoryCommunitiesByVoteTally', () => {
  it('keeps static list ranking while no live tally is available', () => {
    const ranked = rankDirectoryCommunitiesByVoteTally(communities, undefined, { orderByVotes: true });

    expect(ranked.map(({ community }) => community.address)).toEqual(['manual-winner.bso', 'no-votes.bso', 'vote-winner.bso']);
    expect(ranked.every(({ weight }) => weight === undefined)).toBe(true);
  });

  it('keeps the static ranking, manual scores included, while nobody has voted', () => {
    const ranking = [{ community: { publicKey: '12D3KooWVote' }, weight: BigInt(0), chainVerified: true }];
    for (const tally of [
      { contestId: 'seedit-dir-a-vote-1', ranking: [] },
      { contestId: 'seedit-dir-a-vote-1', ranking },
    ]) {
      const ranked = rankDirectoryCommunitiesByVoteTally(communities, tally, { orderByVotes: true });
      expect(ranked.map(({ community }) => community.address)).toEqual(['manual-winner.bso', 'no-votes.bso', 'vote-winner.bso']);
    }
  });

  it('matches by public key and makes bigint vote weight authoritative', () => {
    const tally: ContestTally = {
      contestId: 'seedit-dir-a-vote-test-1',
      ranking: [
        { community: { name: 'untrusted-alias.bso', publicKey: '12D3KooWVote' }, weight: BigInt(9), chainVerified: false, nameResolved: false },
        { community: { name: 'not-allowlisted.bso', publicKey: '12D3KooWOther' }, weight: BigInt(99), chainVerified: true, nameResolved: true },
        { community: { name: 'manual-winner.bso', publicKey: '12D3KooWManual' }, weight: BigInt(2), chainVerified: true, nameResolved: true },
      ],
    };

    const ranked = rankDirectoryCommunitiesByVoteTally(communities, tally, { orderByVotes: true });

    expect(ranked.map(({ community, weight }) => [community.address, weight?.toString()])).toEqual([
      ['not-allowlisted.bso', '99'],
      ['vote-winner.bso', '9'],
      ['manual-winner.bso', '2'],
      ['no-votes.bso', '0'],
    ]);
    expect(ranked[0]).toMatchObject({ nominated: true, community: { publicKey: '12D3KooWOther' } });
    expect(ranked[1]).toMatchObject({ chainVerified: false, nameResolved: false });
    expect(ranked[3]).toMatchObject({ chainVerified: true, weight: BigInt(0) });
  });

  it('uses the static non-score tie breakers when live weights match', () => {
    const tally: ContestTally = {
      contestId: 'seedit-dir-a-vote-test-1',
      ranking: communities.map((community) => ({ community: { publicKey: community.publicKey }, weight: BigInt(1), chainVerified: true })),
    };

    expect(rankDirectoryCommunitiesByVoteTally(communities, tally, { orderByVotes: true }).map(({ community }) => community.address)).toEqual([
      'vote-winner.bso',
      'manual-winner.bso',
      'no-votes.bso',
    ]);
  });

  it('appends voted communities missing from the list as nominations, hiding failed names', () => {
    const tally: ContestTally = {
      contestId: 'seedit-dir-a-vote-test-1',
      ranking: [
        { community: { name: 'nominee.bso', publicKey: '12D3KooWNominee' }, weight: BigInt(3), chainVerified: true, nameResolved: undefined },
        { community: { publicKey: '12D3KooWKeyOnly' }, weight: BigInt(1), chainVerified: false },
        { community: { name: 'squatted.bso', publicKey: '12D3KooWSquat' }, weight: BigInt(5), chainVerified: true, nameResolved: false },
        { community: { name: 'zero.bso', publicKey: '12D3KooWZero' }, weight: BigInt(0), chainVerified: true, nameResolved: true },
      ],
    };

    const ranked = rankDirectoryCommunitiesByVoteTally(communities, tally, { orderByVotes: true });

    expect(ranked.filter(({ nominated }) => nominated).map(({ community }) => community.address)).toEqual(['nominee.bso', '12D3KooWKeyOnly']);
    expect(ranked.map(({ community }) => community.address)).toEqual(['nominee.bso', '12D3KooWKeyOnly', 'vote-winner.bso', 'manual-winner.bso', 'no-votes.bso']);
  });

  it('keeps listed communities in file order and nominations last when votes must not reorder', () => {
    const tally: ContestTally = {
      contestId: 'seedit-dir-a-vote-test-1',
      ranking: [
        { community: { name: 'nominee.bso', publicKey: '12D3KooWNominee' }, weight: BigInt(7), chainVerified: true, nameResolved: true },
        { community: { name: 'vote-winner.bso', publicKey: '12D3KooWVote' }, weight: BigInt(9), chainVerified: true, nameResolved: true },
      ],
    };

    const ranked = rankDirectoryCommunitiesByVoteTally(communities, tally, { orderByVotes: false });

    expect(ranked.map(({ community, weight }) => [community.address, weight?.toString()])).toEqual([
      ['manual-winner.bso', '0'],
      ['no-votes.bso', '0'],
      ['vote-winner.bso', '9'],
      ['nominee.bso', '7'],
    ]);
  });

  it('matches a listed community without a public key by its resolved name', () => {
    const tally: ContestTally = {
      contestId: 'seedit-dir-a-vote-test-1',
      ranking: [{ community: { name: 'keyless.bso', publicKey: '12D3KooWKeyless' }, weight: BigInt(4), chainVerified: true, nameResolved: true }],
    };

    const ranked = rankDirectoryCommunitiesByVoteTally([...communities, { address: 'keyless.bso', addedAt: 4 }], tally, { orderByVotes: true });

    expect(ranked[0]).toMatchObject({ community: { address: 'keyless.bso' }, weight: BigInt(4) });
    expect(ranked.some(({ nominated }) => nominated)).toBe(false);
  });

  it('matches a community listed by its key alone', () => {
    const tally: ContestTally = {
      contestId: 'seedit-dir-a-vote-test-1',
      ranking: [{ community: { name: 'named-by-voters.bso', publicKey: '12D3KooWKeyOnly' }, weight: BigInt(4), chainVerified: true, nameResolved: true }],
    };

    const ranked = rankDirectoryCommunitiesByVoteTally([...communities, { address: '12D3KooWKeyOnly', addedAt: 4 }], tally, { orderByVotes: true });

    expect(ranked[0]).toMatchObject({ community: { address: '12D3KooWKeyOnly' }, weight: BigInt(4) });
    expect(ranked.some(({ nominated }) => nominated)).toBe(false);
  });
});

describe('pickVoteWinner', () => {
  const pick = (ranking: ContestTally['ranking']) => {
    const tally = { contestId: 'seedit-dir-memes-vote-1', ranking };
    return pickVoteWinner(rankDirectoryCommunitiesByVoteTally(communities, tally, { orderByVotes: true }), tally)?.address;
  };

  it('is the community with the most votes, listed or nominated', () => {
    const listed = { community: { publicKey: '12D3KooWVote' }, weight: BigInt(2), chainVerified: true };
    expect(pick([listed])).toBe('vote-winner.bso');
    expect(pick([listed, { community: { name: 'nominee.bso', publicKey: '12D3KooWNominee' }, weight: BigInt(3), chainVerified: true, nameResolved: true }])).toBe(
      'nominee.bso',
    );
  });

  it('is nobody without votes, or while the leading votes are unconfirmed', () => {
    expect(pick([])).toBeUndefined();
    expect(pickVoteWinner(rankDirectoryCommunitiesByVoteTally(communities, undefined, { orderByVotes: true }), undefined)).toBeUndefined();
    expect(pick([{ community: { publicKey: '12D3KooWVote' }, weight: BigInt(2), chainVerified: false }])).toBeUndefined();
  });

  it('is nobody while a submitted community that is ahead waits for its name, which keeps it off the page', () => {
    const listed = { community: { publicKey: '12D3KooWVote' }, weight: BigInt(5), chainVerified: true };
    const waiting = (weight: number) => ({
      community: { name: 'nominee.bso', publicKey: '12D3KooWNominee' },
      weight: BigInt(weight),
      chainVerified: true,
      nameResolved: false,
    });

    expect(pick([waiting(10), listed])).toBeUndefined();
    expect(pick([listed, waiting(1)])).toBe('vote-winner.bso');

    // A tie goes to the listed community, but between submitted ones the waiting one can come first.
    expect(pick([waiting(5), listed])).toBe('vote-winner.bso');
    const submitted = { community: { publicKey: '12D3KooWSubmitted' }, weight: BigInt(5), chainVerified: true };
    expect(pick([waiting(5), submitted])).toBeUndefined();
  });
});
