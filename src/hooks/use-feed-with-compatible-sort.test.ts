// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment, Community, CommunityIdentifier, CommunityLoadStatus, UseFeedOptions, UseFeedResult } from '@bitsocial/bitsocial-react-hooks';
import { hasLoadingFeedCommunities } from '../lib/utils/feed-sort-utils';
import useFeedWithCompatibleSort from './use-feed-with-compatible-sort';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const hookMocks = vi.hoisted(() => ({
  communities: [] as Array<Community | undefined>,
  communityLoadStatuses: [] as CommunityLoadStatus[],
  feedCalls: [] as UseFeedOptions[],
  feedResult: {
    feed: [] as Comment[],
    bufferedFeed: [] as Comment[],
    updatedFeed: [] as Comment[],
    hasMore: true,
    loadMore: vi.fn(async () => {}),
    expandTimeWindow: vi.fn(async () => {}),
    reset: vi.fn(async () => {}),
    communityKeysWithNewerPosts: [],
    communityKeysWithMore: [],
    communityKeysWithUnavailableSort: [],
    state: 'fetching-ipns',
    error: undefined,
    errors: [],
  } as UseFeedResult,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useCommunities: () => ({
    communities: hookMocks.communities,
    communityLoadStatuses: hookMocks.communityLoadStatuses,
  }),
  useFeed: (options: UseFeedOptions = {}) => {
    hookMocks.feedCalls.push(options);
    return hookMocks.feedResult;
  },
}));

const identifier = (name: string): CommunityIdentifier => ({ name });
const community = ({ pages, pageCids = {} }: { pages: string[]; pageCids?: Record<string, string> }) =>
  ({
    posts: {
      pages: Object.fromEntries(pages.map((sortType) => [sortType, { comments: [] }])),
      pageCids,
    },
  }) as Community;

const post = (cid: string, timestamp: number, upvoteCount: number, downvoteCount = 0): Comment => ({ cid, timestamp, upvoteCount, downvoteCount }) as Comment;

describe('hasLoadingFeedCommunities', () => {
  it('keeps a feed loading while one of its communities has no entry', () => {
    expect(hasLoadingFeedCommunities([community({ pages: ['hot'] }), undefined])).toBe(true);
  });

  it('keeps a feed loading while a community without a record fetches beside a loaded one', () => {
    expect(hasLoadingFeedCommunities([community({ pages: ['hot'] }), { updatingState: 'fetching-ipns' } as Community])).toBe(true);
  });

  it.each(['waiting-retry', 'failed', 'succeeded'])('does not wait for a %s community without a record', (updatingState) => {
    expect(hasLoadingFeedCommunities([{ updatingState } as Community])).toBe(false);
  });

  it('does not wait for a community whose first load failed, also before it reached the store', () => {
    const failedLoad = { firstLoadFailed: true } as CommunityLoadStatus;
    const loading = { firstLoadFailed: false } as CommunityLoadStatus;
    expect(hasLoadingFeedCommunities([community({ pages: ['hot'] }), undefined], [loading, failedLoad])).toBe(false);
    expect(hasLoadingFeedCommunities([community({ pages: ['hot'] }), { updatingState: 'stopped' } as Community], [loading, failedLoad])).toBe(false);
    expect(hasLoadingFeedCommunities([community({ pages: ['hot'] }), undefined], [loading, loading])).toBe(true);
  });

  it('keeps a feed loading while a new community has not started its first update beside a loaded one', () => {
    expect(hasLoadingFeedCommunities([community({ pages: ['hot'] }), { updatingState: 'stopped' } as Community])).toBe(true);
  });

  it.each(['fetching-ipns', 'stopped'])('does not wait for a %s community with a record and no posts', (updatingState) => {
    expect(hasLoadingFeedCommunities([{ updatedAt: 1, updatingState } as Community])).toBe(false);
  });
});

describe('useFeedWithCompatibleSort', () => {
  let container: HTMLDivElement;
  let root: Root;
  let result: ReturnType<typeof useFeedWithCompatibleSort>;

  const Harness = ({ options }: { options: UseFeedOptions }) => {
    result = useFeedWithCompatibleSort(options);
    return null;
  };

  beforeEach(() => {
    hookMocks.communities = [];
    hookMocks.communityLoadStatuses = [];
    hookMocks.feedCalls = [];
    hookMocks.feedResult = { ...hookMocks.feedResult, feed: [], updatedFeed: [], bufferedFeed: [] };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('refreshes loaded post data in place without inserting a buffered post or restoring a removed row', () => {
    const first = { ...post('first', 10, 1), updatedAt: 12 };
    const second = { ...post('second', 11, 2), updatedAt: 17 };
    const edited = { ...first, updatedAt: 18, content: 'edited', replyCount: 2 };
    const pending = post('new', 20, 7);
    hookMocks.feedResult = {
      ...hookMocks.feedResult,
      feed: [first, second],
      updatedFeed: [edited, { ...second, updatedAt: 14, content: 'stale' }, post('removed', 8, 2)],
      bufferedFeed: [pending],
    };
    act(() => root.render(createElement(Harness, { options: {} })));
    expect(result.feed).toEqual([edited, second]);
    hookMocks.feedResult = { ...hookMocks.feedResult, feed: [pending] };
    act(() => root.render(createElement(Harness, { options: {} })));
    expect(result.feed).toBe(hookMocks.feedResult.feed);
  });

  it('passes all communities to a single stable useFeed call as communities resolve and preserves feed order', () => {
    const identifiers = [identifier('one.bso'), identifier('two.bso')];
    const firstLoaded = post('first-loaded', 100, 1);
    const higherScoreLater = post('higher-score-later', 200, 50);
    hookMocks.feedResult = { ...hookMocks.feedResult, feed: [firstLoaded, higherScoreLater] };

    // Before either community finishes loading, useFeed still receives the full requested list.
    hookMocks.communities = [undefined, undefined];
    const options: UseFeedOptions = { communities: identifiers, sortType: 'hot' };
    act(() => root.render(createElement(Harness, { options })));
    expect(hookMocks.feedCalls).toHaveLength(1);
    expect(hookMocks.feedCalls[0].communities).toBe(identifiers);
    expect(result.isLoadingCommunities).toBe(true);
    // Preserves useFeed's append-only loadedFeed order instead of re-sorting already-displayed posts.
    expect(result.feed.map(({ cid }) => cid)).toEqual(['first-loaded', 'higher-score-later']);

    // As communities resolve one by one, useFeed continues receiving the exact same full list.
    hookMocks.communities = [community({ pages: ['hot'] }), undefined];
    act(() => root.render(createElement(Harness, { options })));
    expect(hookMocks.feedCalls).toHaveLength(2);
    expect(hookMocks.feedCalls[1].communities).toBe(identifiers);
    expect(result.isLoadingCommunities).toBe(true);

    hookMocks.communities = [community({ pages: ['hot'] }), community({ pages: ['hot'] })];
    act(() => root.render(createElement(Harness, { options })));
    expect(hookMocks.feedCalls).toHaveLength(3);
    expect(hookMocks.feedCalls[2].communities).toBe(identifiers);
    expect(result.isLoadingCommunities).toBe(false);
  });
});
