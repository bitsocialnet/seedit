// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Criteria, PubsubVoterOptions } from '@bitsocial/pubsub-voting';
import type { AccountVoteSigner } from '../lib/directory-vote-signer';
import { __resetDirectoryVoteVisitsForTests, recordDirectoryVoteVisits } from '../lib/directory-vote-visits';
import useDirectoryVotesStore from '../stores/use-directory-votes-store';
import { refreshDueDirectoryVotes } from './use-directory-vote';
import { useDirectoryVoteRefresh } from './use-directory-vote-refresh';

const mocks = vi.hoisted(() => ({
  account: undefined as unknown,
  refreshAccountDirectoryVotes: vi.fn(),
  criteria: [] as Criteria[],
  headBlock: BigInt(0),
  loadDirectoryVoteCriteria: vi.fn(),
  publishDirectoryVote: vi.fn(),
  topics: {} as Record<string, string>,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => mocks.account }));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({ default: { getState: () => ({}) } }));

vi.mock('./use-directory-vote', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./use-directory-vote')>()),
  refreshAccountDirectoryVotes: (...args: unknown[]) => mocks.refreshAccountDirectoryVotes(...args),
}));

vi.mock('@bitsocial/pubsub-voting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@bitsocial/pubsub-voting')>()),
  topicFor: (criteria: Criteria) => Promise.resolve(mocks.topics[criteria.contestId]),
}));

vi.mock('../lib/directory-vote-criteria', () => ({
  loadDirectoryVoteCriteria: (...args: unknown[]) => {
    mocks.loadDirectoryVoteCriteria(...args);
    return Promise.resolve({ criteria: mocks.criteria });
  },
}));

vi.mock('../lib/directory-vote-publishing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/directory-vote-publishing')>()),
  publishDirectoryVote: (...args: unknown[]) => mocks.publishDirectoryVote(...args),
}));

vi.mock('../lib/pubsub-voter', () => ({
  getOrCreateBrowserPubsubVoter: () => ({ voter: true }),
  getVotingChainClient: () => ({ getBlockNumber: () => Promise.resolve(mocks.headBlock) }),
}));

const voteSigner = { address: '0xAbC', signer: { address: () => '0xAbC', signBallot: vi.fn() } } as unknown as AccountVoteSigner;
const helia = {} as PubsubVoterOptions['helia'];
const criteria = { contestId: 'seedit-dir-a-vote-test-1', bucketChainId: 84532, blocksPerBucket: 1800, voteExpiryBuckets: 720 } as Criteria;
const storedVote = {
  address: '0xabc',
  contestId: criteria.contestId,
  topic: 'topic-a',
  community: { name: 'community.bso', publicKey: '12D3KooWCommunity' },
  blockNumber: 1800,
};
const storedVoteKey = `0xabc:${criteria.contestId}`;

/** What another tab does when it changes a vote: save the whole map, then this tab gets a storage event. */
const saveVotesFromOtherTab = (votes: Record<string, unknown>) => {
  localStorage.setItem('directory-votes', JSON.stringify({ state: { votes }, version: 0 }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'directory-votes' }));
};

describe('refreshDueDirectoryVotes', () => {
  beforeEach(() => {
    mocks.criteria = [criteria];
    mocks.headBlock = BigInt(0);
    mocks.topics = { [criteria.contestId]: 'topic-a' };
    mocks.loadDirectoryVoteCriteria.mockClear();
    mocks.publishDirectoryVote.mockReset();
    mocks.publishDirectoryVote.mockResolvedValue({ status: 'published', topic: 'topic-a', blockNumber: 999_000 });
    useDirectoryVotesStore.setState({ votes: {} });
    __resetDirectoryVoteVisitsForTests();
  });

  it('does nothing for a wallet without stored votes', async () => {
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.loadDirectoryVoteCriteria).not.toHaveBeenCalled();
  });

  it('re-signs a due vote the user cast, recording the new block and when it was refreshed', async () => {
    useDirectoryVotesStore.getState().setVote(storedVote);
    mocks.headBlock = BigInt(361 * 1800);
    const before = Date.now();

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).toHaveBeenCalledWith(expect.objectContaining({ criteria, address: '0xAbC', community: storedVote.community }));
    const [refreshed] = Object.values(useDirectoryVotesStore.getState().votes);
    expect(refreshed).toEqual({ ...storedVote, blockNumber: 999_000, refreshedAt: expect.any(Number) });
    expect(refreshed.refreshedAt).toBeGreaterThanOrEqual(before);
  });

  it('re-signs a refreshed vote again only after a visit to its directory', async () => {
    useDirectoryVotesStore.getState().setVote({ ...storedVote, refreshedAt: 1_000 });
    recordDirectoryVoteVisits(['a'], 1_000);
    mocks.headBlock = BigInt(361 * 1800);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
    expect(mocks.publishDirectoryVote).not.toHaveBeenCalled();

    recordDirectoryVoteVisits(['a'], 1_001);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).toHaveBeenCalledTimes(1);
  });

  it('counts a visit made while the refresh was publishing toward the next refresh', async () => {
    useDirectoryVotesStore.getState().setVote(storedVote);
    mocks.headBlock = BigInt(361 * 1800);
    const now = vi.spyOn(Date, 'now').mockReturnValue(5_000);
    mocks.publishDirectoryVote.mockImplementationOnce(async () => {
      now.mockReturnValue(9_000);
      recordDirectoryVoteVisits(['a'], 6_000);
      return { status: 'published', topic: 'topic-a', blockNumber: 1800 };
    });
    try {
      await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
      expect(Object.values(useDirectoryVotesStore.getState().votes)[0].refreshedAt).toBe(5_000);

      // The re-signed vote is still in bucket 1, so it is due again at the same head.
      await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
    } finally {
      now.mockRestore();
    }

    expect(mocks.publishDirectoryVote).toHaveBeenCalledTimes(2);
  });

  it('ignores visits to other directories', async () => {
    useDirectoryVotesStore.getState().setVote({ ...storedVote, refreshedAt: 1_000 });
    recordDirectoryVoteVisits(['b'], 2_000);
    mocks.headBlock = BigInt(361 * 1800);

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).not.toHaveBeenCalled();
  });

  it('keeps an unvisited vote while it still counts, then forgets it once it has expired', async () => {
    const lapsing = { ...storedVote, refreshedAt: 1_000 };
    useDirectoryVotesStore.getState().setVote(lapsing);
    // Signed in bucket 1, so it counts through bucket 721.
    mocks.headBlock = BigInt(721 * 1800 + 1799);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
    expect(Object.values(useDirectoryVotesStore.getState().votes)).toEqual([lapsing]);

    mocks.headBlock = BigInt(722 * 1800);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).not.toHaveBeenCalled();
    expect(useDirectoryVotesStore.getState().votes).toEqual({});
  });

  it('keeps the vote of a wallet without a pass while its ballot counts, then forgets it', async () => {
    mocks.publishDirectoryVote.mockResolvedValue({ status: 'ineligible' });
    useDirectoryVotesStore.getState().setVote(storedVote);
    mocks.headBlock = BigInt(721 * 1800 + 1799);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
    expect(Object.values(useDirectoryVotesStore.getState().votes)).toEqual([storedVote]);

    mocks.headBlock = BigInt(722 * 1800);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
    expect(mocks.publishDirectoryVote).toHaveBeenCalledTimes(2);
    expect(useDirectoryVotesStore.getState().votes).toEqual({});
  });

  it('leaves a vote alone until half its expiry window has passed', async () => {
    useDirectoryVotesStore.getState().setVote(storedVote);
    mocks.headBlock = BigInt(360 * 1800);

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).not.toHaveBeenCalled();
  });

  it('does not republish or restore a vote the user changed while the refresh was checking', async () => {
    useDirectoryVotesStore.getState().setVote(storedVote);
    const changedVote = { ...storedVote, community: { name: 'other.bso', publicKey: '12D3KooWOther' }, blockNumber: 500 * 1800 };
    mocks.headBlock = BigInt(361 * 1800);
    mocks.topics = {};
    Object.defineProperty(mocks.topics, criteria.contestId, {
      get: () => {
        useDirectoryVotesStore.getState().setVote(changedVote);
        return 'topic-a';
      },
    });

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).not.toHaveBeenCalled();
    expect(Object.values(useDirectoryVotesStore.getState().votes)).toEqual([changedVote]);
  });

  it('keeps a vote another tab changed while the refresh was publishing', async () => {
    useDirectoryVotesStore.getState().setVote(storedVote);
    mocks.headBlock = BigInt(361 * 1800);
    const otherTabVote = { ...storedVote, community: { name: 'other.bso', publicKey: '12D3KooWOther' }, blockNumber: 361 * 1800 + 5 };
    mocks.publishDirectoryVote.mockImplementationOnce(async () => {
      saveVotesFromOtherTab({ [storedVoteKey]: otherTabVote });
      await Promise.resolve();
      return { status: 'published', topic: 'topic-a', blockNumber: 361 * 1800 + 7 };
    });

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).toHaveBeenCalledTimes(1);
    expect(useDirectoryVotesStore.getState().votes).toEqual({ [storedVoteKey]: otherTabVote });
    expect(JSON.parse(localStorage.getItem('directory-votes') ?? '{}').state.votes).toEqual({ [storedVoteKey]: otherTabVote });
  });

  it('still re-signs a due vote after another tab saved a vote in a different directory', async () => {
    useDirectoryVotesStore.getState().setVote(storedVote);
    mocks.headBlock = BigInt(361 * 1800);
    const otherDirectoryVote = { ...storedVote, contestId: 'seedit-dir-b-vote-test-1', topic: 'topic-b' };
    mocks.topics = {};
    Object.defineProperty(mocks.topics, criteria.contestId, {
      get: () => {
        saveVotesFromOtherTab({ [storedVoteKey]: storedVote, [`0xabc:${otherDirectoryVote.contestId}`]: otherDirectoryVote });
        return 'topic-a';
      },
    });

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).toHaveBeenCalledTimes(1);
    expect(useDirectoryVotesStore.getState().votes[storedVoteKey]).toEqual({ ...storedVote, blockNumber: 999_000, refreshedAt: expect.any(Number) });
    expect(useDirectoryVotesStore.getState().votes[`0xabc:${otherDirectoryVote.contestId}`]).toEqual(otherDirectoryVote);
  });

  it('re-signs a same-bucket change as soon as the next bucket starts', async () => {
    useDirectoryVotesStore.getState().setVote({ ...storedVote, resignNextBucket: true });
    mocks.headBlock = BigInt(1800 + 1799);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
    expect(mocks.publishDirectoryVote).not.toHaveBeenCalled();

    mocks.headBlock = BigInt(2 * 1800);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).toHaveBeenCalledTimes(1);
    expect(Object.values(useDirectoryVotesStore.getState().votes)).toEqual([{ ...storedVote, blockNumber: 999_000 }]);
  });

  it.each([
    ['the same bucket', 1800 + 100, 1800 + 100],
    ['an earlier bucket', 100, 1800],
  ])('keeps a change flagged when its re-sign still lands in %s, as a node behind the head can make it', async (_bucket, publishedBlock, storedBlock) => {
    useDirectoryVotesStore.getState().setVote({ ...storedVote, community: undefined, resignNextBucket: true });
    mocks.headBlock = BigInt(2 * 1800);
    mocks.publishDirectoryVote.mockResolvedValueOnce({ status: 'published', topic: 'topic-a', blockNumber: publishedBlock });

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
    expect(Object.values(useDirectoryVotesStore.getState().votes)).toEqual([{ ...storedVote, community: undefined, blockNumber: storedBlock, resignNextBucket: true }]);

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });
    expect(mocks.publishDirectoryVote).toHaveBeenCalledTimes(2);
    expect(Object.values(useDirectoryVotesStore.getState().votes)).toEqual([{ ...storedVote, community: undefined, blockNumber: 999_000 }]);
  });

  // This used to expect the record gone right after the re-sign, but a vote cast in the re-signed withdrawal's bucket has to see it.
  it('re-signs a pending same-bucket withdrawal with an empty ballot, then forgets it once that bucket has passed', async () => {
    useDirectoryVotesStore.getState().setVote({ ...storedVote, community: undefined, resignNextBucket: true });
    mocks.headBlock = BigInt(2 * 1800);

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).toHaveBeenCalledWith(expect.objectContaining({ community: undefined }));
    expect(Object.values(useDirectoryVotesStore.getState().votes)).toEqual([{ ...storedVote, community: undefined, blockNumber: 999_000 }]);

    mocks.headBlock = BigInt(999_000 + 1800);
    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).toHaveBeenCalledTimes(1);
    expect(useDirectoryVotesStore.getState().votes).toEqual({});
  });

  it('skips, but keeps, a vote whose contest topic changed', async () => {
    useDirectoryVotesStore.getState().setVote(storedVote);
    mocks.headBlock = BigInt(10_000 * 1800);
    mocks.topics = { [criteria.contestId]: 'topic-b' };

    await refreshDueDirectoryVotes({ voteSigner, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).not.toHaveBeenCalled();
    expect(Object.values(useDirectoryVotesStore.getState().votes)).toEqual([storedVote]);
  });
});

describe('refreshAccountDirectoryVotes', () => {
  // The secp256k1 private key `1` and its well-known Ethereum address.
  const PRIVATE_KEY_ONE_BASE64 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
  const PRIVATE_KEY_ONE_ADDRESS = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';

  beforeEach(() => {
    mocks.criteria = [criteria];
    mocks.headBlock = BigInt(361 * 1800);
    mocks.topics = { [criteria.contestId]: 'topic-a' };
    mocks.publishDirectoryVote.mockReset();
    mocks.publishDirectoryVote.mockResolvedValue({ status: 'published', topic: 'topic-a', blockNumber: 999_000 });
    useDirectoryVotesStore.setState({ votes: {} });
    __resetDirectoryVoteVisitsForTests();
  });

  // The hook tests below replace this export, so load the module's own implementation.
  const loadActual = () => vi.importActual<typeof import('./use-directory-vote')>('./use-directory-vote');

  it.each([
    ['legacy', PRIVATE_KEY_ONE_ADDRESS],
    ['hkdf-v1', '0xdBfdca8C361C5C77B654feb98faa3F52Ec6732Ac'],
  ] as const)('re-signs the votes of the %s wallet', async (ethWalletDerivation, address) => {
    const account = { signer: { privateKey: PRIVATE_KEY_ONE_BASE64 }, ethWalletDerivation, signerSeedExposed: true };
    useDirectoryVotesStore.getState().setVote({ ...storedVote, address });
    const { refreshAccountDirectoryVotes } = await loadActual();

    await refreshAccountDirectoryVotes({ account, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).toHaveBeenCalledWith(expect.objectContaining({ address }));
  });

  it('does nothing for a malformed private key', async () => {
    useDirectoryVotesStore.getState().setVote({ ...storedVote, address: PRIVATE_KEY_ONE_ADDRESS });
    const { refreshAccountDirectoryVotes } = await loadActual();

    await refreshAccountDirectoryVotes({ account: { signer: { privateKey: 'AAAA' } }, helia, nameResolvers: undefined });

    expect(mocks.publishDirectoryVote).not.toHaveBeenCalled();
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void) => void }).act as (callback: () => void) => void;

const RefreshHarness = () => {
  useDirectoryVoteRefresh();
  return null;
};

describe('useDirectoryVoteRefresh', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mocks.account = {
      signer: { privateKey: 'account-key' },
      ethWalletDerivation: 'legacy',
      signerSeedExposed: true,
      pkc: { clients: { libp2pJsClients: { libp2pjs: { heliaNode: helia } } } },
    };
    mocks.refreshAccountDirectoryVotes.mockReset();
    mocks.refreshAccountDirectoryVotes.mockResolvedValue(undefined);
    useDirectoryVotesStore.setState({ votes: {} });
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  const mount = () => act(() => root.render(createElement(RefreshHarness)));

  it('does not load the refresh while no vote is stored', async () => {
    mount();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.refreshAccountDirectoryVotes).not.toHaveBeenCalled();
  });

  it("refreshes the account's votes on start once one is stored", async () => {
    useDirectoryVotesStore.getState().setVote(storedVote);

    mount();

    await vi.waitFor(() =>
      expect(mocks.refreshAccountDirectoryVotes).toHaveBeenCalledWith({
        account: { signer: { privateKey: 'account-key' }, ethWalletDerivation: 'legacy', signerSeedExposed: true },
        helia,
        nameResolvers: undefined,
      }),
    );
  });

  it('warns when a refresh fails, and tries again the next time the tab comes into view', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.refreshAccountDirectoryVotes.mockRejectedValueOnce(new Error('publishing failed'));
    useDirectoryVotesStore.getState().setVote(storedVote);

    mount();

    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await vi.waitFor(() => expect(mocks.refreshAccountDirectoryVotes).toHaveBeenCalledTimes(2));
    warn.mockRestore();
  });
});
