// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { topicFor, type PubsubVoterOptions } from '@bitsocial/pubsub-voting';
import { getVendoredDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import type { AccountVoteSigner } from '../lib/directory-vote-signer';
import { useDirectoryVote, type DirectoryVoteState } from './use-directory-vote';
import type { VoteTallyState } from './use-vote-tally';

// A browser that blocks site data throws on every read of `localStorage`. zustand's persist then
// returns the plain store without a `persist` API, so the votes live in memory only. This runs the
// real store and hook that way; the storage is blocked before any module reads it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => Promise<void>) => Promise<void> }).act as (cb: () => Promise<void>) => Promise<void>;

const mocks = vi.hoisted(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    },
  });
  return { ballots: [] as (string | undefined)[] };
});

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
  getVotingChainClient: () => ({ getBlockNumber: async () => BigInt(1_000_005) }),
  getOrCreateBrowserPubsubVoter: () => ({
    createContest: async ({ criteria }: { criteria: Parameters<typeof topicFor>[0] }) => ({
      topic: await topicFor(criteria),
      checkEligibility: async () => ({ eligible: true }),
    }),
    createContestVote: async ({ votes }: { votes: { community: { publicKey: string } }[] }) => ({
      publish: async () => {
        mocks.ballots.push(votes[0]?.community.publicKey);
        return { bundle: { blockNumber: 1_000_000 } };
      },
    }),
  }),
}));

const account = { id: 'account' };
const helia = {} as PubsubVoterOptions['helia'];
const voteSigner = { address: '0xAbC', signer: {} } as AccountVoteSigner;
const [criteria] = getVendoredDirectoryVoteCriteria().criteria;
const community = { name: 'a.bso', publicKey: '12D3KooWCommunityA' };

let root: Root;
let directory: DirectoryVoteState;

const toggleVote = async () => {
  let outcome: unknown;
  await act(async () => {
    outcome = await directory.toggleVote(community);
  });
  return outcome;
};

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  mocks.ballots = [];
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
  vi.restoreAllMocks();
});

describe('a vote while the browser blocks site data', () => {
  it('is reported as cast and kept for the session, so the next click withdraws it', async () => {
    await expect(toggleVote()).resolves.toEqual({ status: 'voted' });
    expect(directory.votedCommunity).toEqual(community);

    await expect(toggleVote()).resolves.toEqual({ status: 'withdrawn' });
    expect(directory.votedCommunity).toBeUndefined();
    expect(mocks.ballots).toEqual([community.publicKey, undefined]);
  });

  it('ignores a storage event instead of throwing', () => {
    expect(() => window.dispatchEvent(new StorageEvent('storage', { key: 'directory-votes' }))).not.toThrow();
  });
});
