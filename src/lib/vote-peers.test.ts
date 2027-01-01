import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PubsubVoter } from '@bitsocial/pubsub-voting';
import { hangUpVotePeers, setVoterNode, waitForVotePeers } from './vote-peers';

const createNode = (subscribers: Record<string, string[]>, topics: string[]) => {
  const voter = {} as PubsubVoter;
  const hangUp = vi.fn(async (_peer: string) => undefined);
  setVoterNode(voter, {
    libp2p: { hangUp, services: { pubsub: { getTopics: () => topics, getSubscribers: (topic: string) => subscribers[topic] ?? [] } } },
  } as never);
  return { voter, hungUp: () => hangUp.mock.calls.map(([peer]) => peer) };
};

describe('vote peers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hangs up on the peers of a left contest, except those that share a joined topic', async () => {
    const { voter, hungUp } = createNode({ biz: ['votes-only', 'shared'], board: ['shared', 'board-only'] }, ['board']);
    hangUpVotePeers(voter, 'biz');
    await vi.advanceTimersByTimeAsync(4_000);
    expect(hungUp()).toEqual([]);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(hungUp()).toEqual(['votes-only']);
  });

  it('keeps the connection when another contest is joined before it hangs up', async () => {
    const topics: string[] = [];
    const { voter, hungUp } = createNode({ biz: ['votes'], g: ['votes'] }, topics);
    hangUpVotePeers(voter, 'biz');
    topics.push('g');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(hungUp()).toEqual([]);
  });

  it('waits for the first peer of a contest, and gives up after a while', async () => {
    const subscribers: Record<string, string[]> = {};
    const { voter } = createNode(subscribers, ['biz']);
    const found = vi.fn();
    void waitForVotePeers(voter, 'biz').then(found);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(found).not.toHaveBeenCalled();
    subscribers.biz = ['votes'];
    await vi.advanceTimersByTimeAsync(250);
    expect(found).toHaveBeenCalledOnce();

    const gaveUp = vi.fn();
    void waitForVotePeers(voter, 'g').then(gaveUp);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(gaveUp).toHaveBeenCalledOnce();
  });
});
