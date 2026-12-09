// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthorFeedTab } from './use-author-feed';
import useOwnProfileFeed from './use-own-profile-feed';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE = '12D3KooWProfile';

interface CommentFixture {
  cid?: string;
  index?: number;
  parentCid?: string;
  timestamp: number;
}

const testState = vi.hoisted(() => ({
  accountComments: [] as CommentFixture[],
  feed: [] as CommentFixture[],
  feedHasMore: false,
  feedOptions: undefined as Record<string, unknown> | undefined,
  loadMore: () => {},
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  // Filters and orders this device's history the way the hooks library does.
  useAccountComments: ({ filter, order }: { filter?: (comment: CommentFixture) => boolean; order?: 'asc' | 'desc' }) => {
    const comments = filter ? testState.accountComments.filter(filter) : [...testState.accountComments];
    comments.sort((a, b) => (order === 'desc' ? b.timestamp - a.timestamp : a.timestamp - b.timestamp));
    return { accountComments: comments };
  },
  useFeed: (options: Record<string, unknown>) => {
    testState.feedOptions = options;
    const reads = (options.communities as unknown[]).length > 0;
    return { feed: reads ? testState.feed : [], hasMore: reads && testState.feedHasMore, loadMore: testState.loadMore };
  },
}));

let result: ReturnType<typeof useOwnProfileFeed>;
const FeedProbe = ({ tab, sortType, profileAddress }: { tab: AuthorFeedTab; sortType: 'new' | 'old'; profileAddress?: string }) => {
  result = useOwnProfileFeed(tab, sortType, profileAddress);
  return null;
};

describe('useOwnProfileFeed', () => {
  let container: HTMLDivElement;
  let root: Root;
  const render = (tab: AuthorFeedTab, { sortType = 'new', profileAddress = PROFILE }: { sortType?: 'new' | 'old'; profileAddress?: string } = {}) =>
    act(async () => root.render(<FeedProbe tab={tab} sortType={sortType} profileAddress={profileAddress} />));
  const ids = () => result.comments.map((comment) => comment.cid ?? `pending-${comment.index}`);

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    // The profile has a post from another device and one from this device; this device also replied elsewhere and has
    // a profile post still publishing.
    testState.feed = [
      { cid: 'from-other-device', timestamp: 300 },
      { cid: 'from-this-device', timestamp: 200 },
    ];
    testState.accountComments = [
      { index: 0, cid: 'from-this-device', timestamp: 200 },
      { index: 1, cid: 'reply-elsewhere', parentCid: 'someone', timestamp: 250 },
      { index: 2, timestamp: 400 },
    ];
    testState.feedHasMore = false;
    testState.feedOptions = undefined;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists a post made on another device with this device's posts, once each", async () => {
    await render('submitted');
    expect(ids()).toEqual(['pending-2', 'from-other-device', 'from-this-device']);
    expect(testState.feedOptions).toMatchObject({ communities: [{ publicKey: PROFILE }], sortType: 'new' });

    await render('overview', { sortType: 'old' });
    expect(ids()).toEqual(['from-this-device', 'reply-elsewhere', 'from-other-device', 'pending-2']);
    expect(testState.feedOptions).toMatchObject({ sortType: 'old' });
  });

  it("lists only this device's replies on the comments tab", async () => {
    await render('comments');
    expect(ids()).toEqual(['reply-elsewhere']);
    expect(testState.feedOptions?.communities).toEqual([]);
    expect(result.hasMore).toBe(false);
  });

  it("lists this device's history before the account has a profile", async () => {
    testState.feedHasMore = true;
    await render('overview', { profileAddress: '' });
    expect(ids()).toEqual(['pending-2', 'reply-elsewhere', 'from-this-device']);
    expect(result.hasMore).toBe(false);
  });

  it('loads more of the profile while it has pages left', async () => {
    testState.feedHasMore = true;
    testState.accountComments.push({ index: 3, cid: 'old-post-elsewhere', timestamp: 100 });
    await render('overview');
    expect(result.hasMore).toBe(true);
    expect(result.loadMore).toBe(testState.loadMore);
    // This device's comments older than the last loaded post wait for the profile's next page.
    expect(ids()).toEqual(['pending-2', 'from-other-device', 'reply-elsewhere', 'from-this-device']);
  });
});
