// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { Criteria } from '@bitsocial/pubsub-voting';
import { nextDirectoryVoteRecord, useDirectoryVote, type DirectoryVoteState } from './use-directory-vote';
import type { VoteTallyState } from './use-vote-tally';
import useDirectoryVotesStore from '../stores/use-directory-votes-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: undefined as unknown,
  resolveDirectoryCommunity: undefined as unknown as (address: string, abortSignal?: AbortSignal) => Promise<unknown>,
  publishDirectoryVote: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  voter: {} as unknown,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({
  default: { getState: () => ({ activeAccountId: (testState.account as { id?: string } | undefined)?.id }) },
}));

vi.mock('../lib/directory-vote-signer', () => ({
  getAccountVoteSigner: (account: unknown) => (account ? { address: (account as { voter?: string }).voter ?? '0xvoter', signer: {} } : undefined),
}));

vi.mock('../lib/browser-libp2p-account', () => ({
  getBrowserHeliaNode: (account: unknown) => (account ? {} : undefined),
  getBrowserNameResolvers: () => [],
}));

vi.mock('../lib/pubsub-voter', () => ({
  getOrCreateBrowserPubsubVoter: () => testState.voter,
  isTestnetVotingChain: () => false,
}));

vi.mock('../lib/directory-vote-publishing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/directory-vote-publishing')>()),
  resolveDirectoryCommunity: (address: string, _nameResolvers: unknown, abortSignal?: AbortSignal) => testState.resolveDirectoryCommunity(address, abortSignal),
  publishDirectoryVote: (...args: unknown[]) => testState.publishDirectoryVote(...args),
}));

const criteria = { contestId: 'seedit-dir-a-vote-test-1', blocksPerBucket: 1800, voteExpiryBuckets: 720 } as Criteria;
const base = { address: '0xabc', contestId: criteria.contestId, topic: 'topic-a' };
const community = { name: 'community.bso', publicKey: '12D3KooWCommunity' };
const other = { name: 'other.bso', publicKey: '12D3KooWOther' };

describe('nextDirectoryVoteRecord', () => {
  it('stores a first vote without a re-sign flag', () => {
    expect(nextDirectoryVoteRecord(undefined, { ...base, community: community, blockNumber: 1800 }, criteria)).toEqual({
      ...base,
      community: community,
      blockNumber: 1800,
    });
  });

  it('flags a community switch in the same bucket so it is re-signed in the next one', () => {
    const previous = { ...base, community: community, blockNumber: 1800 };

    expect(nextDirectoryVoteRecord(previous, { ...base, community: other, blockNumber: 1800 }, criteria)).toEqual({
      ...base,
      community: other,
      blockNumber: 1800,
      resignNextBucket: true,
    });
    expect(nextDirectoryVoteRecord(previous, { ...base, community: other, blockNumber: 3600 }, criteria)).toEqual({ ...base, community: other, blockNumber: 3600 });
  });

  // The later-bucket withdrawal used to be dropped, so a vote cast after it in that bucket was not flagged and could lose the tie-break.
  it('keeps a same-bucket withdrawal pending and a later-bucket withdrawal unflagged', () => {
    const previous = { ...base, community: community, blockNumber: 1800 };

    expect(nextDirectoryVoteRecord(previous, { ...base, community: undefined, blockNumber: 1800 }, criteria)).toEqual({
      ...base,
      community: undefined,
      blockNumber: 1800,
      resignNextBucket: true,
    });
    expect(nextDirectoryVoteRecord(previous, { ...base, community: undefined, blockNumber: 3600 }, criteria)).toEqual({
      ...base,
      community: undefined,
      blockNumber: 3600,
    });
  });

  it('ignores a previous ballot on an older manifest topic', () => {
    const previous = { ...base, topic: 'old-topic', community: community, blockNumber: 1800 };

    // This used to expect no record at all, but a withdrawal is now remembered until its bucket has passed.
    expect(nextDirectoryVoteRecord(previous, { ...base, community: undefined, blockNumber: 1800 }, criteria)).toEqual({
      ...base,
      community: undefined,
      blockNumber: 1800,
    });
  });
});

describe('useDirectoryVote voteForAddress', () => {
  const voteTally = { state: 'joining', criteria: { ...criteria, bucketChainId: 84532 } } as VoteTallyState;
  const key = `0xvoter:${criteria.contestId}`;

  it('flags the new vote for re-signing when another tab re-signed the old one in the same bucket meanwhile', async () => {
    const oldVote = { ...base, address: '0xvoter', community: community, blockNumber: 1800 };
    const reSignedInOtherTab = { ...oldVote, blockNumber: 2 * 1800, refreshedAt: 1_000 };
    useDirectoryVotesStore.setState({ votes: { [key]: oldVote } });
    testState.account = { pkc: {} };
    testState.resolveDirectoryCommunity = async () => other;
    testState.publishDirectoryVote.mockReset();
    testState.publishDirectoryVote.mockImplementationOnce(async () => {
      // The other tab saved its refresh, but this tab has not received the storage event yet.
      localStorage.setItem('directory-votes', JSON.stringify({ state: { votes: { [key]: reSignedInOtherTab } }, version: 0 }));
      return { status: 'published', topic: 'topic-a', blockNumber: 2 * 1800 + 3 };
    });
    let state: DirectoryVoteState | undefined;
    const Harness = () => {
      state = useDirectoryVote(voteTally);
      return null;
    };
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Harness)));

    let outcome: unknown;
    await act(async () => {
      outcome = await state!.voteForAddress('other.bso', { source: 'row', key: 'other.bso' });
    });
    act(() => root.unmount());

    expect(outcome).toEqual({ status: 'voted' });
    expect(useDirectoryVotesStore.getState().votes[key]).toEqual({ ...base, address: '0xvoter', community: other, blockNumber: 2 * 1800 + 3, resignNextBucket: true });
  });
});

describe('useDirectoryVote toggleVote', () => {
  const voteTally = { state: 'joining', criteria: { ...criteria, bucketChainId: 84532 } } as VoteTallyState;
  const key = `0xvoter:${criteria.contestId}`;

  const voteDuringEligibilityCheck = async (meanwhile: (root: ReturnType<typeof createRoot>, rerender: () => Promise<void>) => Promise<void>) => {
    const { publishDirectoryVote } = await vi.importActual<typeof import('../lib/directory-vote-publishing')>('../lib/directory-vote-publishing');
    testState.publishDirectoryVote.mockReset();
    testState.publishDirectoryVote.mockImplementation((options) => publishDirectoryVote(options as Parameters<typeof publishDirectoryVote>[0]));
    let finishCheck: (result: unknown) => void = () => {};
    const createContestVote = vi.fn(async () => ({ publish: async () => ({ bundle: { blockNumber: 1800 } }) }));
    testState.voter = {
      createContest: async () => ({ topic: 'topic-a', checkEligibility: () => new Promise((resolve) => (finishCheck = resolve)) }),
      createContestVote,
    };
    useDirectoryVotesStore.setState({ votes: {} });
    testState.account = { id: 'account-a', pkc: {} };
    let state: DirectoryVoteState | undefined;
    const Harness = () => {
      state = useDirectoryVote(voteTally);
      return null;
    };
    const root = createRoot(document.createElement('div'));
    const rerender = () => act(async () => root.render(createElement(Harness))) as Promise<void>;
    await rerender();

    let pending: Promise<unknown> | undefined;
    await act(async () => {
      pending = state!.toggleVote(community);
    });
    await meanwhile(root, rerender);
    let outcome: unknown;
    await act(async () => {
      finishCheck({ eligible: true });
      outcome = await pending;
    });
    act(() => root.unmount());
    return { outcome, createContestVote };
  };

  it('signs nothing for an account the user switched away from during the eligibility check', async () => {
    const { outcome, createContestVote } = await voteDuringEligibilityCheck(async (_root, rerender) => {
      testState.account = { id: 'account-b', voter: '0xother', pkc: {} };
      await rerender();
    });

    expect(outcome).toEqual({ status: 'cancelled' });
    expect(createContestVote).not.toHaveBeenCalled();
    expect(useDirectoryVotesStore.getState().votes[key]).toBeUndefined();
  });

  it('still sends the vote when only the page is left during the eligibility check', async () => {
    const { outcome, createContestVote } = await voteDuringEligibilityCheck(async (root) => {
      await act(async () => root.render(null));
    });

    expect(outcome).toEqual({ status: 'voted' });
    expect(createContestVote).toHaveBeenCalledTimes(1);
    expect(useDirectoryVotesStore.getState().votes[key]?.community).toEqual(community);
  });
});

describe('useDirectoryVote toggleVote against the stored vote', () => {
  const voteTally = { state: 'joining', criteria: { ...criteria, bucketChainId: 84532 }, contest: { topic: 'topic-a' } } as unknown as VoteTallyState;
  const key = `0xvoter:${criteria.contestId}`;
  const standing = { address: '0xvoter', contestId: criteria.contestId, topic: 'topic-a', community, blockNumber: 1800 };

  let state: DirectoryVoteState;
  let root: ReturnType<typeof createRoot>;
  const Harness = () => {
    state = useDirectoryVote(voteTally);
    return null;
  };
  const render = () => act(async () => root.render(createElement(Harness))) as Promise<void>;

  const start = async () => {
    testState.publishDirectoryVote.mockReset();
    testState.publishDirectoryVote.mockResolvedValue({ status: 'published', topic: 'topic-a', blockNumber: 3600 });
    testState.account = { id: 'account-a', pkc: {} };
    useDirectoryVotesStore.setState({ votes: { [key]: standing } });
    root = createRoot(document.createElement('div'));
    await render();
  };

  it('withdraws nothing when another tab changed the vote this page still shows', async () => {
    await start();
    // Saved by the other tab; its storage event has not arrived here yet.
    localStorage.setItem('directory-votes', JSON.stringify({ state: { votes: { [key]: { ...standing, community: other } } }, version: 0 }));

    let outcome: unknown;
    await act(async () => {
      outcome = await state.toggleVote(community);
    });

    expect(outcome).toEqual({ status: 'cancelled' });
    expect(testState.publishDirectoryVote).not.toHaveBeenCalled();
    expect(state.votedCommunity).toEqual(other);
    act(() => root.unmount());
  });

  it('withdraws the vote the page shows', async () => {
    await start();
    let outcome: unknown;
    await act(async () => {
      outcome = await state.toggleVote(community);
    });

    expect(outcome).toEqual({ status: 'withdrawn' });
    expect(testState.publishDirectoryVote).toHaveBeenCalledWith(expect.objectContaining({ community: undefined }));
    act(() => root.unmount());
  });

  it('marks a vote as being sent only for the account that sends it', async () => {
    await start();
    const finish: ((result: unknown) => void)[] = [];
    testState.publishDirectoryVote.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
    const published = { status: 'published', topic: 'topic-a', blockNumber: 3600 };
    const switchTo = async (account: unknown) => {
      testState.account = account;
      await render();
    };
    const first = testState.account;
    const second = { id: 'account-b', voter: '0xother', pkc: {} };

    let firstVote: Promise<unknown> | undefined;
    await act(async () => void (firstVote = state.toggleVote(other)));
    expect(state.pendingVote).toEqual({ source: 'row', key: other.publicKey });

    await switchTo(second);
    expect(state.pendingVote).toBeUndefined();
    let secondVote: Promise<unknown> | undefined;
    await act(async () => void (secondVote = state.toggleVote(community)));

    // The first account's vote finishing leaves the second account's mark alone.
    await act(async () => {
      finish[0](published);
      await firstVote;
    });
    expect(state.pendingVote).toEqual({ source: 'row', key: community.publicKey });
    await switchTo(first);
    expect(state.pendingVote).toBeUndefined();

    await act(async () => {
      finish[1](published);
      await secondVote;
    });
    await switchTo(second);
    expect(state.pendingVote).toBeUndefined();
    act(() => root.unmount());
  });

  it('still marks a vote as being sent when the page is left and opened again', async () => {
    await start();
    let finish: (result: unknown) => void = () => {};
    testState.publishDirectoryVote.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    let vote: Promise<unknown> | undefined;
    await act(async () => void (vote = state.toggleVote(other)));

    await act(async () => root.render(null));
    await render();
    expect(state.pendingVote).toEqual({ source: 'row', key: other.publicKey });

    await act(async () => {
      finish({ status: 'published', topic: 'topic-a', blockNumber: 3600 });
      await vote;
    });
    expect(state.pendingVote).toBeUndefined();
    act(() => root.unmount());
  });

  it('frees the buttons when the page is left while the community still resolves', async () => {
    await start();
    testState.resolveDirectoryCommunity = (_address, abortSignal) =>
      new Promise((_resolve, reject) => abortSignal?.addEventListener('abort', () => reject(new Error('aborted'))));
    let vote: Promise<unknown> | undefined;
    await act(async () => void (vote = state.voteForAddress('other.bso', { source: 'row', key: 'other.bso' })));
    expect(state.pendingVote).toEqual({ source: 'row', key: 'other.bso' });

    await act(async () => root.render(null));
    await render();
    expect(state.pendingVote).toBeUndefined();
    expect(await vote).toEqual({ status: 'cancelled' });
    act(() => root.unmount());
  });

  it('keeps the mark of a second vote when the first one settles', async () => {
    await start();
    const finish: ((result: unknown) => void)[] = [];
    testState.publishDirectoryVote.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
    testState.resolveDirectoryCommunity = async (publicKey) => ({ publicKey });
    const published = { status: 'published', topic: 'topic-a', blockNumber: 3600 };

    let votes: Promise<unknown>[] = [];
    await act(async () => void (votes = [state.toggleVote(other), state.voteForAddress('12D3KooWThird', { source: 'form' })]));
    expect(state.pendingVote).toEqual({ source: 'form' });

    await act(async () => {
      finish[0](published);
      await votes[0];
    });
    expect(state.pendingVote).toEqual({ source: 'form' });

    await vi.waitFor(() => expect(finish).toHaveLength(2));
    await act(async () => {
      finish[1](published);
      await votes[1];
    });
    expect(state.pendingVote).toBeUndefined();
    act(() => root.unmount());
  });
});

describe('useDirectoryVote submitCommunity', () => {
  const voteTally = { state: 'joining', criteria: { ...criteria, bucketChainId: 84532 } } as VoteTallyState;

  const resolved = async (address: string) => ({ name: address, publicKey: '12D3KooWNewCommunity' });

  const mount = async (getCommunity: (target: unknown) => Promise<unknown>, resolveCommunity = resolved) => {
    testState.account = { pkc: { getCommunity: vi.fn(getCommunity) } };
    testState.resolveDirectoryCommunity = resolveCommunity;
    testState.publishDirectoryVote.mockReset();
    testState.publishDirectoryVote.mockResolvedValue({ status: 'published', topic: 'topic-a', blockNumber: 1800 });
    let state: DirectoryVoteState | undefined;
    const Harness = ({ tally }: { tally: VoteTallyState }) => {
      state = useDirectoryVote(tally);
      return null;
    };
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Harness, { tally: voteTally })));
    return {
      submitCommunity: () => state!.submitCommunity('new-community.bso'),
      switchDirectory: (tally: VoteTallyState) => act(async () => root.render(createElement(Harness, { tally }))),
      unmount: () => act(() => root.unmount()),
    };
  };

  const submit = async (getCommunity: (target: unknown) => Promise<unknown>) => {
    const { submitCommunity, unmount } = await mount(getCommunity);
    let outcome: unknown;
    await act(async () => {
      outcome = await submitCommunity();
    });
    unmount();
    return outcome;
  };

  it('votes for a community whose record loads', async () => {
    const outcome = await submit(async () => ({ address: 'new-community.bso' }));

    expect((testState.account as { pkc: { getCommunity: ReturnType<typeof vi.fn> } }).pkc.getCommunity).toHaveBeenCalledWith({
      name: 'new-community.bso',
      publicKey: '12D3KooWNewCommunity',
      abortSignal: expect.any(AbortSignal),
    });
    expect(testState.publishDirectoryVote).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ status: 'voted' });
  });

  it('rejects a community whose record cannot be loaded without publishing a vote', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outcome = await submit(async () => {
      throw new Error('ERR_GET_COMMUNITY_TIMED_OUT');
    });

    expect(testState.publishDirectoryVote).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: 'community-not-found' });
    warn.mockRestore();
  });

  it('cancels the check without voting when the directory is left while the record loads', async () => {
    let resolveRecord: (record: unknown) => void = () => {};
    let abortSignal: AbortSignal | undefined;
    const { submitCommunity, unmount } = await mount(
      (args) =>
        new Promise((resolve) => {
          abortSignal = (args as { abortSignal: AbortSignal }).abortSignal;
          resolveRecord = resolve;
        }),
    );

    const pending = submitCommunity();
    await act(async () => {});
    unmount();
    expect(abortSignal?.aborted).toBe(true);
    resolveRecord({ address: 'new-community.bso' });

    expect(await pending).toEqual({ status: 'cancelled' });
    expect(testState.publishDirectoryVote).not.toHaveBeenCalled();
  });

  it('cancels without checking or voting when the user moves to another directory while the community resolves', async () => {
    let finishResolving: () => void = () => {};
    const getCommunity = async () => ({ address: 'new-community.bso' });
    const { submitCommunity, switchDirectory, unmount } = await mount(
      getCommunity,
      (address) =>
        new Promise((resolve) => {
          finishResolving = () => resolve({ name: address, publicKey: '12D3KooWNewCommunity' });
        }),
    );

    const pending = submitCommunity();
    await switchDirectory({ state: 'joining', criteria: { ...criteria, contestId: 'seedit-dir-pol-vote-test-1', bucketChainId: 84532 } } as VoteTallyState);
    finishResolving();

    expect(await pending).toEqual({ status: 'cancelled' });
    expect((testState.account as { pkc: { getCommunity: ReturnType<typeof vi.fn> } }).pkc.getCommunity).not.toHaveBeenCalled();
    expect(testState.publishDirectoryVote).not.toHaveBeenCalled();
    unmount();
  });

  it('cancels without voting when the user switches accounts while the community resolves', async () => {
    let finishResolving: () => void = () => {};
    const { submitCommunity, switchDirectory, unmount } = await mount(
      async () => ({ address: 'new-community.bso' }),
      (address) =>
        new Promise((resolve) => {
          finishResolving = () => resolve({ name: address, publicKey: '12D3KooWNewCommunity' });
        }),
    );

    const pending = submitCommunity();
    testState.account = { ...(testState.account as object), voter: '0xother' };
    await switchDirectory({ ...voteTally });
    finishResolving();

    expect(await pending).toEqual({ status: 'cancelled' });
    expect(testState.publishDirectoryVote).not.toHaveBeenCalled();
    unmount();
  });
});
