// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contest, ContestTally, Criteria, PubsubVoter } from '@bitsocial/pubsub-voting';
import { getVendoredDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import useVotedWinnersStore from '../stores/use-voted-winners-store';
import { holdVoteContest, useVoteTally, watchVotedWinners } from './use-vote-tally';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  criteria: undefined as Criteria | undefined,
  criteriaByDirectoryCode: new Map<string, Criteria>(),
  notifyCriteria: undefined as (() => void) | undefined,
  voter: undefined as PubsubVoter | undefined,
  voterState: { state: 'unavailable' } as ReturnType<typeof import('./use-pubsub-voter').usePubsubVoter>,
}));

vi.mock('./use-directory-vote-criteria', () => ({
  useDirectoryVoteCriteria: () => testState.criteria,
}));

vi.mock('../lib/directory-vote-criteria', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/directory-vote-criteria')>()),
  getCachedDirectoryVoteCriteria: () => ({ criteriaByDirectoryCode: testState.criteriaByDirectoryCode }),
  subscribeDirectoryVoteCriteria: (listener: () => void) => {
    testState.notifyCriteria = listener;
    return () => {
      testState.notifyCriteria = undefined;
    };
  },
}));

vi.mock('../lib/pubsub-voter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/pubsub-voter')>()),
  getOrCreateBrowserPubsubVoter: () => testState.voter,
}));

vi.mock('./use-directory-list', () => ({
  getDirectoryListSnapshot: (directoryCode: string) => ({
    list: { directoryCode, communities: [{ address: `${directoryCode}.bso`, publicKey: `KeyListed-${directoryCode}` }] },
  }),
}));

vi.mock('./use-pubsub-voter', () => ({
  usePubsubVoter: () => testState.voterState,
}));

interface ContestHarness {
  contest: Contest;
  emitError: (error: unknown) => void;
  emitUpdate: () => void;
  setTally: (tally: ContestTally) => void;
  stop: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
}

const createContestHarness = (criteria: Criteria, initialTally?: ContestTally, updateError?: Error): ContestHarness => {
  let tally = initialTally;
  const updateListeners: Array<() => void> = [];
  const errorListeners: Array<(error: unknown) => void> = [];
  const stop = vi.fn(async () => undefined);
  const update = vi.fn(async () => {
    if (updateError) throw updateError;
    for (const listener of updateListeners) listener();
  });
  const on = vi.fn((event: 'update' | 'error', callback: (() => void) | ((error: unknown) => void)) => {
    if (event === 'update') updateListeners.push(callback as () => void);
    else errorListeners.push(callback as (error: unknown) => void);
  });
  const contest = {
    criteria,
    topic: `bitsocial-votes/${criteria.contestId}`,
    get tally() {
      return tally;
    },
    update,
    stop,
    on,
  } as unknown as Contest;

  return {
    contest,
    emitError: (error) => {
      for (const listener of errorListeners) listener(error);
    },
    emitUpdate: () => {
      for (const listener of updateListeners) listener();
    },
    setTally: (nextTally) => {
      tally = nextTally;
    },
    stop,
    update,
    on,
  };
};

const createVoter = (contest: Contest) =>
  ({
    createContest: vi.fn(async () => contest),
  }) as unknown as PubsubVoter;

const TestComponent = ({ directoryCode = 'b' }: { directoryCode?: string }) => {
  const result = useVoteTally(directoryCode);
  const first = result.state === 'ready' ? result.tally.ranking[0] : undefined;
  return createElement('output', {
    'data-chain-verified': first?.chainVerified,
    'data-error': result.error?.message,
    'data-name-resolved': first?.nameResolved,
    'data-reason': result.state === 'unavailable' ? result.reason : undefined,
    'data-state': result.state,
    'data-weight': first?.weight.toString(),
  });
};

const flush = async () => {
  await act(async () => {
    for (let index = 0; index < 6; index += 1) await Promise.resolve();
  });
};

let container: HTMLDivElement;
let root: Root;

const renderHook = async () => {
  await act(async () => {
    root.render(createElement(TestComponent));
  });
  await flush();
};

describe('useVoteTally', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.criteria = getVendoredDirectoryVoteCriteria().criteriaByDirectoryCode.get('memes');
    testState.voterState = { state: 'unavailable' };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    await flush();
    container.remove();
  });

  it('joins one contest and exposes its provisional verification flags', async () => {
    const tally: ContestTally = {
      contestId: testState.criteria!.contestId,
      ranking: [{ community: { name: 'community.bso', publicKey: '12D3KooWboard' }, weight: BigInt(3), chainVerified: false, nameResolved: false }],
    };
    const harness = createContestHarness(testState.criteria!, tally);
    const voter = createVoter(harness.contest);
    testState.voterState = { state: 'ready', voter };

    await renderHook();

    expect(voter.createContest).toHaveBeenCalledOnce();
    expect(voter.createContest).toHaveBeenCalledWith({ criteria: testState.criteria });
    expect(harness.update).toHaveBeenCalledOnce();
    expect(container.querySelector('output')).toMatchObject({
      dataset: expect.objectContaining({ state: 'ready', weight: '3', chainVerified: 'false', nameResolved: 'false' }),
    });

    harness.setTally({
      contestId: testState.criteria!.contestId,
      ranking: [{ community: { name: 'community.bso', publicKey: '12D3KooWboard' }, weight: BigInt(4), chainVerified: true, nameResolved: true }],
    });
    await act(async () => harness.emitUpdate());

    expect(container.querySelector('output')).toMatchObject({
      dataset: expect.objectContaining({ state: 'ready', weight: '4', chainVerified: 'true', nameResolved: 'true' }),
    });
  });

  it('reports directories without a published contest as unavailable', async () => {
    testState.criteria = undefined;
    const createContest = vi.fn();
    testState.voterState = { state: 'ready', voter: { createContest } as unknown as PubsubVoter };

    await renderHook();

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'unavailable', reason: 'no-contest' });
    expect(createContest).not.toHaveBeenCalled();
  });

  it('reports gateway mode without a browser voter as unavailable', async () => {
    await renderHook();

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'unavailable', reason: 'no-voter' });
  });

  it('keeps the last tally on a contest error', async () => {
    const tally: ContestTally = { contestId: testState.criteria!.contestId, ranking: [] };
    const harness = createContestHarness(testState.criteria!, tally);
    testState.voterState = { state: 'ready', voter: createVoter(harness.contest) };
    await renderHook();

    await act(async () => harness.emitError(new Error('RPC unavailable')));

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready' });
  });

  it('shows the votes it still holds when the rejoin of a returning visitor reports an error', async () => {
    const tally: ContestTally = { contestId: testState.criteria!.contestId, ranking: [] };
    const harness = createContestHarness(testState.criteria!, tally);
    testState.voterState = { state: 'ready', voter: createVoter(harness.contest) };
    await renderHook();
    await act(async () => root.unmount());
    await flush();

    let finishRejoin = () => {};
    harness.update.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishRejoin = resolve;
        }),
    );
    root = createRoot(container);
    await renderHook();
    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'joining' });

    await act(async () => harness.emitError(new Error('restore incomplete')));

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready' });
    await act(async () => finishRejoin());
    await flush();
  });

  it('surfaces an initial contest update failure', async () => {
    const harness = createContestHarness(testState.criteria!, undefined, new Error('join failed'));
    testState.voterState = { state: 'ready', voter: createVoter(harness.contest) };

    await renderHook();

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'failed', error: 'join failed' });
  });

  it('retries a failed join by itself, and at once when another reader opens', async () => {
    vi.useFakeTimers();
    try {
      const harness = createContestHarness(testState.criteria!, { contestId: testState.criteria!.contestId, ranking: [] });
      const createContest = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(harness.contest);
      testState.voterState = { state: 'ready', voter: { createContest } as unknown as PubsubVoter };
      await renderHook();
      expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'failed', error: 'offline' });

      await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
      expect(createContest).toHaveBeenCalledTimes(2);

      await act(async () => root.render(createElement(React.Fragment, null, createElement(TestComponent), createElement(TestComponent))));
      await flush();
      expect(createContest).toHaveBeenCalledTimes(3);
      expect([...container.querySelectorAll('output')].map(({ dataset }) => dataset.state)).toEqual(['ready', 'ready']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a restored tally when the initial refresh reports a transient error', async () => {
    const tally: ContestTally = { contestId: testState.criteria!.contestId, ranking: [] };
    const harness = createContestHarness(testState.criteria!, tally, new Error('refresh failed'));
    testState.voterState = { state: 'ready', voter: createVoter(harness.contest) };

    await renderHook();

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready' });
  });

  it('reuses one contest adapter without accumulating library callbacks across remounts', async () => {
    const tally: ContestTally = { contestId: testState.criteria!.contestId, ranking: [] };
    const harness = createContestHarness(testState.criteria!, tally);
    const voter = createVoter(harness.contest);
    testState.voterState = { state: 'ready', voter };
    await renderHook();

    await act(async () => root.unmount());
    await flush();
    root = createRoot(container);
    await renderHook();

    expect(voter.createContest).toHaveBeenCalledOnce();
    expect(harness.on).toHaveBeenCalledTimes(2);
    expect(harness.update).toHaveBeenCalledTimes(2);
    expect(harness.stop).toHaveBeenCalledOnce();
  });
});

describe('watchVotedWinners', () => {
  const contest = (contestId: string, bucketChainId = 1) => ({ contestId, bucketChainId }) as Criteria;
  const vote = (publicKey: string, weight = 1, chainVerified = true) => ({ community: { publicKey }, weight: BigInt(weight), chainVerified });
  const winners = () => Object.fromEntries(Object.entries(useVotedWinnersStore.getState().winners).map(([code, { address }]) => [code, address]));
  const saveWinner = (address: string, publicKey = address) => useVotedWinnersStore.setState({ winners: { memes: { address, publicKey } } });
  let peers: string[];

  const watch = async (...harnesses: ContestHarness[]) => {
    const byContest = new Map(harnesses.map((harness) => [harness.contest.criteria, harness.contest]));
    testState.voter = { createContest: vi.fn(async ({ criteria }: { criteria: Criteria }) => byContest.get(criteria)) } as unknown as PubsubVoter;
    const stop = watchVotedWinners({ helia: { libp2p: { services: { pubsub: { getSubscribers: () => peers } } } } as never });
    await vi.advanceTimersByTimeAsync(0);
    return stop;
  };
  const joinMemes = async (ranking: ContestTally['ranking']) => {
    const memes = contest('memes-1');
    testState.criteriaByDirectoryCode = new Map([['memes', memes]]);
    const harness = createContestHarness(memes, { contestId: 'memes-1', ranking });
    const stop = await watch(harness);
    return {
      stop,
      leave: harness.stop,
      emit: async (next: ContestTally['ranking']) => {
        harness.setTally({ contestId: 'memes-1', ranking: next });
        harness.emitUpdate();
        await vi.advanceTimersByTimeAsync(0);
      },
    };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    useVotedWinnersStore.setState({ winners: {} });
    testState.criteriaByDirectoryCode = new Map();
    peers = ['peer'];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves the most voted community of every directory and follows later votes', async () => {
    const [memes, news] = [contest('memes-1'), contest('news-1')];
    testState.criteriaByDirectoryCode = new Map([
      ['memes', memes],
      ['news', news],
    ]);
    const memesHarness = createContestHarness(memes, { contestId: 'memes-1', ranking: [vote('KeyNew', 3), vote('KeyListed-memes', 2)] });
    const newsHarness = createContestHarness(news, { contestId: 'news-1', ranking: [vote('KeyListed-news')] });
    const stop = await watch(memesHarness, newsHarness);
    // A listed community keeps its listed name, though it was voted for by key.
    expect(winners()).toEqual({ memes: 'KeyNew', news: 'news.bso' });

    memesHarness.setTally({ contestId: 'memes-1', ranking: [vote('KeyListed-memes', 4), vote('KeyNew', 3)] });
    memesHarness.emitUpdate();
    expect(winners()).toEqual({ memes: 'memes.bso', news: 'news.bso' });

    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(memesHarness.stop).toHaveBeenCalledOnce();
    expect(newsHarness.stop).toHaveBeenCalledOnce();
  });

  it('keeps the same saved object when votes change no winner, and forgets the winner without votes', async () => {
    const { stop, emit } = await joinMemes([vote('KeyNew')]);
    const { winners: saved } = useVotedWinnersStore.getState();
    await emit([vote('KeyNew', 7)]);
    expect(useVotedWinnersStore.getState().winners).toBe(saved);

    await emit([]);
    expect(winners()).toEqual({});
    stop();
  });

  it('never joins a testnet contest, and forgets the winner of a directory whose contest no longer counts', async () => {
    const testnet = contest('memes-test-1', 84532);
    testState.criteriaByDirectoryCode = new Map([['memes', testnet]]);
    saveWinner('KeyOld');
    const stop = await watch(createContestHarness(testnet, { contestId: 'memes-test-1', ranking: [vote('KeyTestnet')] }));

    expect(testState.voter!.createContest).not.toHaveBeenCalled();
    expect(winners()).toEqual({});
    stop();
  });

  it('moves to the contests of a new manifest without leaving the unchanged ones', async () => {
    const [memes, oldNews, newNews] = [contest('memes-1'), contest('news-1'), contest('news-2')];
    const harnesses = [memes, oldNews, newNews].map((criteria) => createContestHarness(criteria, { contestId: criteria.contestId, ranking: [vote(criteria.contestId)] }));
    testState.criteriaByDirectoryCode = new Map([
      ['memes', memes],
      ['news', oldNews],
    ]);
    const stop = await watch(...harnesses);

    testState.criteriaByDirectoryCode = new Map([
      ['memes', memes],
      ['news', newNews],
    ]);
    testState.notifyCriteria!();
    await vi.advanceTimersByTimeAsync(0);

    expect(winners()).toEqual({ memes: 'memes-1', news: 'news-2' });
    expect(harnesses[0].stop).not.toHaveBeenCalled();
    expect(harnesses[1].stop).toHaveBeenCalledOnce();
    stop();
  });

  it('keeps the saved winner while a vote is not checked on chain', async () => {
    saveWinner('KeySaved');
    const { stop, emit } = await joinMemes([vote('KeyNew', 1, false)]);
    expect(winners()).toEqual({ memes: 'KeySaved' });

    await emit([vote('KeyNew')]);
    expect(winners()).toEqual({ memes: 'KeyNew' });
    stop();
  });

  // The first tally is computed before any peer has answered, so it is empty for a visitor without a local copy of the votes.
  it('believes an empty tally once peers had a minute to answer, but not without peers', async () => {
    saveWinner('KeySaved');
    peers = [];
    const offline = await joinMemes([]);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(winners()).toEqual({ memes: 'KeySaved' });
    offline.stop();

    peers = ['peer'];
    const online = await joinMemes([]);
    expect(winners()).toEqual({ memes: 'KeySaved' });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(winners()).toEqual({});
    online.stop();
  });

  it('starts the minute again when the peers leave or the device sleeps in between', async () => {
    saveWinner('KeySaved');
    const { stop } = await joinMemes([]);
    await vi.advanceTimersByTimeAsync(5_000);
    peers = [];
    await vi.advanceTimersByTimeAsync(48_000);
    peers = ['another peer'];
    await vi.advanceTimersByTimeAsync(20_000);
    expect(winners()).toEqual({ memes: 'KeySaved' });

    vi.setSystemTime(Date.now() + 3_600_000);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(winners()).toEqual({ memes: 'KeySaved' });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(winners()).toEqual({});
    stop();
  });

  // Anyone can send a vote without Seedit Gold; it stays in the tally until the chain check evicts it, and can be sent again.
  it('does not let unchecked votes hold the winner back for longer than a minute', async () => {
    const { stop, emit } = await joinMemes([vote('KeySpam', 9, false), vote('KeyReal')]);
    expect(winners()).toEqual({});

    await vi.advanceTimersByTimeAsync(61_000);
    expect(winners()).toEqual({ memes: 'KeyReal' });

    // Judged by its last checked votes, a community does not lose the directory to votes nobody checked.
    await emit([vote('KeyReal', 9, false), vote('KeyOther', 1)]);
    expect(winners()).toEqual({ memes: 'KeyReal' });
    stop();
  });

  it('keeps the saved winner while its own votes are unchecked', async () => {
    saveWinner('KeyWinner');
    const { stop } = await joinMemes([vote('KeyWinner', 9, false), vote('KeyOther')]);
    await vi.advanceTimersByTimeAsync(61_000);

    expect(winners()).toEqual({ memes: 'KeyWinner' });
    stop();
  });

  it('keeps the saved winner while the name of the leading community does not resolve', async () => {
    saveWinner('saved.bso', 'KeySaved');
    const named = (nameResolved: boolean) => [{ ...vote('KeySaved', 2), community: { publicKey: 'KeySaved', name: 'saved.bso' }, nameResolved }, vote('KeyOther')];
    const { stop, emit } = await joinMemes(named(false));
    expect(winners()).toEqual({ memes: 'saved.bso' });

    await emit(named(true));
    expect(winners()).toEqual({ memes: 'saved.bso' });
    stop();
  });

  // A votes node has room for a few hundred tabs.
  it('leaves a contest once peers had a minute to answer, and keeps its winner', async () => {
    const { stop, leave } = await joinMemes([vote('KeyWinner')]);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(leave).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(11_000);
    expect(leave).toHaveBeenCalledOnce();
    testState.notifyCriteria!();
    await vi.advanceTimersByTimeAsync(0);
    expect(winners()).toEqual({ memes: 'KeyWinner' });
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(leave).toHaveBeenCalledOnce();
  });

  it('stays in a contest without peers until they had a minute to answer', async () => {
    peers = [];
    const { stop, leave } = await joinMemes([vote('KeyWinner')]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(leave).not.toHaveBeenCalled();

    peers = ['peer'];
    await vi.advanceTimersByTimeAsync(71_000);
    expect(leave).toHaveBeenCalledOnce();
    stop();
  });

  it('stays for votes that are still being checked on chain, but not for longer than three minutes', async () => {
    const { stop, leave, emit } = await joinMemes([vote('KeyWinner'), vote('KeySlow', 9, false)]);
    await vi.advanceTimersByTimeAsync(71_000);
    expect(leave).not.toHaveBeenCalled();
    await emit([vote('KeySlow', 9), vote('KeyWinner')]);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(leave).toHaveBeenCalledOnce();
    expect(winners()).toEqual({ memes: 'KeySlow' });
    stop();

    const spammed = await joinMemes([vote('KeyWinner'), vote('KeySpam', 9, false)]);
    await vi.advanceTimersByTimeAsync(170_000);
    expect(spammed.leave).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(spammed.leave).toHaveBeenCalledOnce();
    spammed.stop();
  });

  // The voting library stops looking names up in a contest it has left.
  it('stays while the name of a voted community does not resolve, so that it can still win', async () => {
    const named = (nameResolved: boolean) => [{ ...vote('KeyNamed'), community: { publicKey: 'KeyNamed', name: 'named.bso' }, nameResolved }];
    const { stop, leave, emit } = await joinMemes(named(false));
    await vi.advanceTimersByTimeAsync(71_000);
    expect(leave).not.toHaveBeenCalled();

    await emit(named(true));
    await vi.advanceTimersByTimeAsync(11_000);
    expect(leave).toHaveBeenCalledOnce();
    expect(winners()).toEqual({ memes: 'named.bso' });
    stop();
  });

  it('follows the votes again while a directory page has the contest open', async () => {
    const { stop, leave, emit } = await joinMemes([vote('KeyWinner')]);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(leave).toHaveBeenCalledOnce();
    await emit([vote('KeyMissed')]);
    expect(winners()).toEqual({ memes: 'KeyWinner' });

    const closePage = holdVoteContest(testState.voter!, testState.criteriaByDirectoryCode.get('memes')!);
    await vi.advanceTimersByTimeAsync(0);
    expect(winners()).toEqual({ memes: 'KeyMissed' });
    await emit([vote('KeyNew')]);
    expect(winners()).toEqual({ memes: 'KeyNew' });

    closePage();
    await vi.advanceTimersByTimeAsync(0);
    expect(leave).toHaveBeenCalledTimes(2);
    stop();
  });

  it('joins again by itself after a failed join', async () => {
    const memes = contest('memes-1');
    testState.criteriaByDirectoryCode = new Map([['memes', memes]]);
    const harness = createContestHarness(memes, { contestId: 'memes-1', ranking: [vote('KeyNew')] });
    const stop = await watch(harness);
    stop();
    useVotedWinnersStore.setState({ winners: {} });
    testState.voter = { createContest: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(harness.contest) } as unknown as PubsubVoter;
    const stopAgain = watchVotedWinners({ helia: { libp2p: { services: { pubsub: { getSubscribers: () => peers } } } } as never });
    await vi.advanceTimersByTimeAsync(0);
    expect(winners()).toEqual({});

    await vi.advanceTimersByTimeAsync(60_000);
    expect(winners()).toEqual({ memes: 'KeyNew' });
    stopAgain();
  });
});
