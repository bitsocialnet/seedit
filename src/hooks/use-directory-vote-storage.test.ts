// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { topicFor, type PubsubVoterOptions } from '@bitsocial/pubsub-voting';
import { getVendoredDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import type { AccountVoteSigner } from '../lib/directory-vote-signer';
import { __resetDirectoryVoteVisitsForTests } from '../lib/directory-vote-visits';
import useDirectoryVotesStore, { getDirectoryVoteKey, type StoredDirectoryVote } from '../stores/use-directory-votes-store';
import { refreshDueDirectoryVotes, useDirectoryVote, type DirectoryVoteState } from './use-directory-vote';
import type { VoteTallyState } from './use-vote-tally';

// Runs the real store, hook, refresh, and publishing helpers over the bundled manifest; only the
// account, the chain, and the voter that signs and broadcasts are stand-ins.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => Promise<void>) => Promise<void> }).act as (cb: () => Promise<void>) => Promise<void>;

const mocks = vi.hoisted(() => ({
  headBlock: 0,
  /** Every ballot published, oldest first; `community` is undefined for a withdrawal. */
  ballots: [] as { blockNumber: number; community?: string }[],
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => account }));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({ default: { getState: () => ({ activeAccountId: 'account' }) } }));
vi.mock('../lib/directory-vote-signer', () => ({ getAccountVoteSigner: () => voteSigner }));
vi.mock('../lib/browser-libp2p-account', () => ({ getBrowserHeliaNode: () => helia, getBrowserNameResolvers: () => undefined }));
vi.mock('../lib/directory-vote-criteria', async (importOriginal) => {
  const original = await importOriginal<typeof import('../lib/directory-vote-criteria')>();
  return { ...original, loadDirectoryVoteCriteria: async () => original.getVendoredDirectoryVoteCriteria() };
});
vi.mock('../lib/pubsub-voter', () => ({
  isTestnetVotingChain: () => true,
  getVotingChainClient: () => ({ getBlockNumber: async () => BigInt(mocks.headBlock) }),
  getOrCreateBrowserPubsubVoter: () => ({
    createContest: async ({ criteria }: { criteria: Parameters<typeof topicFor>[0] }) => ({
      topic: await topicFor(criteria),
      checkEligibility: async () => ({ eligible: true }),
    }),
    createContestVote: async ({ criteria, votes }: { criteria: { blocksPerBucket: number }; votes: { community: { publicKey: string } }[] }) => ({
      publish: async () => {
        // The library signs the first block of the current bucket, so ballots in one bucket always tie.
        const blockNumber = Math.floor(mocks.headBlock / criteria.blocksPerBucket) * criteria.blocksPerBucket;
        mocks.ballots.push({ blockNumber, community: votes[0]?.community.publicKey });
        return { bundle: { blockNumber } };
      },
    }),
  }),
}));

const account = { id: 'account' };
const helia = {} as PubsubVoterOptions['helia'];
const voteSigner = { address: '0xAbC', signer: {} } as AccountVoteSigner;
const [criteria] = getVendoredDirectoryVoteCriteria().criteria;
const voteKey = getDirectoryVoteKey(voteSigner.address, criteria.contestId);
const communityA = { name: 'a.bso', publicKey: '12D3KooWCommunityA' };
const communityB = { name: 'b.bso', publicKey: '12D3KooWCommunityB' };

const startOfBucket = (bucket: number) => bucket * criteria.blocksPerBucket;
const storedVotes = (): Record<string, StoredDirectoryVote> => JSON.parse(localStorage.getItem('directory-votes') ?? '{}').state?.votes ?? {};
const refresh = () => refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

let root: Root;
let directory: DirectoryVoteState;

/** Click the vote button of a community: votes for it, or withdraws when it already has the vote. */
const toggleVote = async (community: { name: string; publicKey: string }) => {
  let outcome: unknown;
  await act(async () => {
    outcome = await directory.toggleVote(community);
  });
  return outcome;
};

beforeEach(async () => {
  localStorage.clear();
  useDirectoryVotesStore.setState({ votes: {} });
  __resetDirectoryVoteVisitsForTests();
  mocks.ballots = [];
  mocks.headBlock = startOfBucket(100) + 5;
  const voteTally = { state: 'joining', criteria, contest: { topic: await topicFor(criteria) } } as unknown as VoteTallyState;
  const Directory = () => {
    directory = useDirectoryVote(voteTally);
    return null;
  };
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Directory)));
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe('a vote cast in the same bucket as a withdrawal', () => {
  it.each([
    ['the same community', communityA],
    ['another community', communityB],
  ])('is re-signed in the next bucket when it is for %s', async (_label, community) => {
    await toggleVote(communityA);
    mocks.headBlock = startOfBucket(120) + 5;
    await expect(toggleVote(communityA)).resolves.toEqual({ status: 'withdrawn' });
    expect(directory.votedCommunity).toBeUndefined();

    mocks.headBlock = startOfBucket(120) + 900;
    await expect(toggleVote(community)).resolves.toEqual({ status: 'voted' });

    expect(storedVotes()[voteKey]).toMatchObject({ community, blockNumber: startOfBucket(120), resignNextBucket: true });
    mocks.headBlock = startOfBucket(121);
    await refresh();
    expect(mocks.ballots.at(-1)).toEqual({ blockNumber: startOfBucket(121), community: community.publicKey });
    expect(storedVotes()[voteKey]).not.toHaveProperty('resignNextBucket');
  });

  it('is re-signed in the next bucket when the refresh had re-signed that withdrawal', async () => {
    await toggleVote(communityA);
    await toggleVote(communityA);
    mocks.headBlock = startOfBucket(101) + 5;
    await act(refresh);
    expect(mocks.ballots.at(-1)).toEqual({ blockNumber: startOfBucket(101), community: undefined });
    expect(directory.votedCommunity).toBeUndefined();

    await toggleVote(communityB);

    expect(storedVotes()[voteKey]).toMatchObject({ community: communityB, blockNumber: startOfBucket(101), resignNextBucket: true });
    mocks.headBlock = startOfBucket(102);
    await refresh();
    expect(mocks.ballots.at(-1)).toEqual({ blockNumber: startOfBucket(102), community: communityB.publicKey });
  });
});

describe('a settled withdrawal', () => {
  it('is kept until its bucket has passed, then forgotten without being re-signed', async () => {
    await toggleVote(communityA);
    mocks.headBlock = startOfBucket(120) + 5;
    await toggleVote(communityA);
    expect(mocks.ballots).toHaveLength(2);

    mocks.headBlock = startOfBucket(121) - 1;
    await refresh();
    expect(storedVotes()).toHaveProperty([voteKey]);

    mocks.headBlock = startOfBucket(121);
    await refresh();
    expect(storedVotes()).toEqual({});
    expect(mocks.ballots).toHaveLength(2);
  });

  it('is not forgotten when the user voted and withdrew again in its bucket while the refresh was checking', async () => {
    await toggleVote(communityA);
    mocks.headBlock = startOfBucket(120) + 5;
    await toggleVote(communityA);
    // The refresh picks up the settled withdrawal, then both changes land before it takes the lock.
    const refreshing = refresh();
    const settled = storedVotes()[voteKey];
    const pending = { ...settled, resignNextBucket: true };
    useDirectoryVotesStore.getState().setVote(pending);
    mocks.headBlock = startOfBucket(121);
    await refreshing;

    expect(storedVotes()[voteKey]).toMatchObject({ blockNumber: startOfBucket(120), resignNextBucket: true });
  });
});
