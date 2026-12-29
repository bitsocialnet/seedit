// @vitest-environment jsdom

import { act, useSyncExternalStore, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useContentOptionsStore from '../../stores/use-content-options-store';
import { usePinnedPostsStore } from '../../stores/use-pinned-posts-store';
import CommunityView from './community';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.hoisted(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  } satisfies Storage);
});

afterAll(() => vi.unstubAllGlobals());

const testState = vi.hoisted(() => ({
  resolvedAddress: 'first.bso',
  community: { title: 'First community', updatedAt: 1, createdAt: 1, started: true, settings: {} } as Record<string, unknown>,
  directoryList: { revision: 1 },
  routeError: null as Error | null,
  accountComments: [] as Comment[],
  feed: [{ cid: 'first-post' }] as Comment[],
  hasMore: true,
  feedStatus: vi.fn(() => ''),
  isOffline: false,
  isNsfw: false,
  blocked: false,
  block: vi.fn(),
  unblock: vi.fn(),
  loadMore: vi.fn<() => void | Promise<void>>(),
  reset: vi.fn(),
  viewRender: vi.fn(),
  sidebarRender: vi.fn(),
  sidebarLabel: 'original subscription',
  sidebarListeners: new Set<() => void>(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccountComments: () => ({ accountComments: testState.accountComments }),
  useCommunity: () => testState.community,
  useBlock: ({ address }: { address: string }) => ({
    blocked: testState.blocked,
    block: () => testState.block(address),
    unblock: () => testState.unblock(address),
  }),
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-virtuoso', () => ({
  Virtuoso: ({ components, context, totalCount }: { components: { Footer: ComponentType<{ context: unknown }> }; context?: unknown; totalCount: number }) => {
    const Footer = components.Footer;
    return (
      <div data-testid='feed' data-count={totalCount}>
        <Footer context={context} />
      </div>
    );
  },
}));

vi.mock('../../hooks/use-feed-pagination', () => ({ FEED_POSTS_PER_PAGE: 25, useInfiniteFeedEnabled: () => false }));
vi.mock('../../hooks/use-state-string', () => ({ useFeedStateString: testState.feedStatus }));
vi.mock('../../hooks/use-is-community-offline', () => ({ default: () => ({ isOffline: testState.isOffline }) }));
vi.mock('../../hooks/use-is-nsfw-community', () => ({ useIsNsfwCommunity: () => testState.isNsfw }));
vi.mock('../../hooks/use-resolved-community-route', () => ({
  default: () => ({
    communityAddress: testState.resolvedAddress,
    directoryCode: 'news',
    directoryList: testState.directoryList,
    directoryRevision: testState.directoryList?.revision,
    error: testState.routeError,
  }),
}));
vi.mock('../../hooks/use-time-filter', () => ({
  default: () => ({ timeFilterName: '24h', timeFilterSeconds: 86400, sessionKey: 'community' }),
  isValidTimeFilterName: () => true,
  isValidTopTimeFilterName: () => true,
}));
vi.mock('../../hooks/use-progressive-feed', () => ({
  default: (options: unknown) => {
    testState.viewRender();
    return { feed: testState.feed, hasMore: testState.hasMore, loadMore: testState.loadMore, reset: testState.reset, requestKey: JSON.stringify(options) };
  },
}));

vi.mock('../../hooks/use-directory-block', () => ({ default: () => ({ blocked: false }) }));
vi.mock('../../components/post', () => ({ default: () => null }));
vi.mock('../../components/error-display', () => ({ default: ({ error }: { error?: Error | null }) => (error ? <span>error: {error.message}</span> : null) }));
vi.mock('../../components/empty-feed-message', () => ({ default: () => <span>empty feed</span> }));
vi.mock('../../components/over-18-warning', () => ({ default: () => <span>NSFW warning</span> }));
vi.mock('../../components/development-feed-reset-button', () => ({ default: () => null }));
vi.mock('../../components/top-time-filter', () => ({ default: () => null }));
vi.mock('../../components/sidebar', () => ({
  default: function SidebarProbe({
    community,
    communityAddress,
    directoryRevision,
  }: {
    community?: { title?: string };
    communityAddress?: string;
    directoryRevision?: number;
  }) {
    testState.sidebarRender();
    const label = useSyncExternalStore(
      (listener) => {
        testState.sidebarListeners.add(listener);
        return () => testState.sidebarListeners.delete(listener);
      },
      () => testState.sidebarLabel,
    );
    return <aside data-testid='sidebar'>{[community?.title, communityAddress, directoryRevision, label].join(' / ')}</aside>;
  },
}));

const createPendingLoad = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { loadMore: vi.fn(() => promise), resolve };
};

describe('Community feed updates', () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderCommunity = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/s/news/hot']}>
          <Link to='/s/news/new'>new posts</Link>
          <Routes>
            <Route path='/s/:communityAddress/:sortType' element={<CommunityView />} />
          </Routes>
        </MemoryRouter>,
      );
    });
  };

  const clickText = async (label: string) => {
    const control = [...container.querySelectorAll('span')].find((node) => node.textContent === label);
    expect(control).toBeDefined();
    await act(async () => control?.click());
  };

  beforeEach(() => {
    vi.clearAllMocks();
    testState.resolvedAddress = 'first.bso';
    testState.community = { title: 'First community', updatedAt: 1, createdAt: 1, started: true, settings: {} };
    testState.directoryList = { revision: 1 };
    testState.routeError = null;
    testState.accountComments = [];
    testState.feed = [{ cid: 'first-post' }] as Comment[];
    testState.hasMore = true;
    testState.isOffline = false;
    testState.isNsfw = false;
    testState.blocked = false;
    testState.loadMore = vi.fn();
    testState.sidebarLabel = 'original subscription';
    useContentOptionsStore.setState({ hideNsfwCommunities: false, blurNsfwThumbnails: true, showCommunityAppearance: false });
    usePinnedPostsStore.setState({ pinnedPostsCount: 0 });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('honors the appearance setting, block status and NSFW media preference in the classic feed', async () => {
    testState.community.suggested = { bannerUrl: 'https://art.test/banner', primaryColor: '#5d221a' };
    const artwork = () => container.querySelector('img[src="https://art.test/banner"]');
    await renderCommunity();
    expect(artwork()).toBeNull();
    await act(async () => useContentOptionsStore.getState().setShowCommunityAppearance(true));
    expect(artwork()).not.toBeNull();
    testState.resolvedAddress = 'blocked.bso';
    testState.blocked = true;
    await renderCommunity();
    expect(artwork()).toBeNull();
    testState.resolvedAddress = 'sensitive.bso';
    testState.blocked = false;
    testState.isNsfw = true;
    await renderCommunity();
    expect(artwork()).toBeNull();
    await act(async () => useContentOptionsStore.getState().setBlurNsfwThumbnails(false));
    expect(artwork()).not.toBeNull();
  });

  it('only follows community loading status while it can be displayed', async () => {
    await renderCommunity();
    expect(testState.feedStatus).toHaveBeenLastCalledWith(undefined);
    testState.isOffline = true;
    await renderCommunity();
    expect(testState.feedStatus).toHaveBeenLastCalledWith(['first.bso']);
    testState.feed = [];
    testState.blocked = true;
    await renderCommunity();
    expect(testState.feedStatus).toHaveBeenLastCalledWith(undefined);
  });

  it("opens an author community as the author's profile", async () => {
    testState.resolvedAddress = '12D3KooWAuthor';
    testState.community = { title: 'Me', updatedAt: 1, createdAt: 1, started: true, settings: {}, suggested: { uiType: 'author' } };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/s/12D3KooWAuthor/hot']}>
          <Routes>
            <Route path='/s/:communityAddress/:sortType' element={<CommunityView />} />
            <Route path='/u/:authorAddress' element={<span>profile page</span>} />
          </Routes>
        </MemoryRouter>,
      );
    });
    expect(container.textContent).toBe('profile page');
  });

  it('shows why a directory route has no community when its list failed to load', async () => {
    testState.resolvedAddress = undefined as unknown as string;
    testState.directoryList = null as unknown as { revision: number };
    testState.routeError = new Error('Directory list request failed with 404');
    testState.feed = [];

    await renderCommunity();

    expect(container.textContent).toContain('error: Directory list request failed with 404');
  });

  it('shows first publication in the feed even without the desktop sidebar', async () => {
    testState.community = { createdAt: 1 };
    testState.feed = [];
    await renderCommunity();
    expect(container.textContent).toContain('publishing_community');

    testState.community = { createdAt: 1, updatedAt: 2 };
    await renderCommunity();
    expect(container.textContent).not.toContain('publishing_community');
  });

  it('shows a community whose first load failed as failed instead of loading', async () => {
    testState.community = { state: 'failed', error: new Error('No name resolver can handle this address') };
    testState.feed = [];

    await renderCommunity();

    expect(container.textContent).toContain('error: No name resolver can handle this address');
    expect(container.textContent).toContain('failed');
    expect(container.textContent).not.toContain('loading');
  });

  it('shows why a community without a record keeps retrying while it still loads', async () => {
    testState.community = { state: 'fetching-ipns', firstLoadFailed: true, lastRetriableError: new Error('IPNS name could not be resolved') };
    testState.feed = [];

    await renderCommunity();

    expect(container.textContent).toContain('error: IPNS name could not be resolved');
    expect(container.textContent).toContain('loading');
    expect(container.textContent).not.toContain('failed');
  });

  it('does not show the retriable error of a community that has a record', async () => {
    testState.community = { state: 'succeeded', updatedAt: 1, firstLoadFailed: false, lastRetriableError: new Error('refresh timed out') };
    testState.feed = [];

    await renderCommunity();

    expect(container.textContent).not.toContain('refresh timed out');
  });

  it('keeps showing a community that has not loaded yet as loading', async () => {
    testState.community = { state: 'fetching-ipns' };
    testState.feed = [];

    await renderCommunity();

    expect(container.textContent).toContain('loading');
    expect(container.textContent).not.toContain('failed');
  });

  it('preserves pending pagination through feed updates and then uses the latest callback', async () => {
    let finishLoading!: () => void;
    const firstLoadMore = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishLoading = resolve;
        }),
    );
    testState.loadMore = firstLoadMore;
    await renderCommunity();
    expect(container.querySelector('button')?.textContent).toBe('load_more');
    await act(async () => container.querySelector('button')?.click());
    expect(firstLoadMore).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('looking_for_more_posts');

    const nextLoadMore = vi.fn();
    testState.loadMore = nextLoadMore;
    testState.feed = [...testState.feed, { cid: 'next-post' } as Comment];
    await renderCommunity();

    expect(container.querySelector('[data-testid="feed"]')?.getAttribute('data-count')).toBe('2');
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toContain('looking_for_more_posts');
    expect(nextLoadMore).not.toHaveBeenCalled();

    await act(async () => finishLoading());
    await act(async () => container.querySelector('button')?.click());
    expect(nextLoadMore).toHaveBeenCalledOnce();
    expect(firstLoadMore).toHaveBeenCalledOnce();
  });

  it('resets pagination on a sort change without losing a same-community confirmation or accepting stale completions', async () => {
    const first = createPendingLoad();
    const destination = createPendingLoad();
    testState.loadMore = first.loadMore;
    testState.blocked = true;
    await renderCommunity();
    await clickText('unblock_community');
    await act(async () => container.querySelector('button')?.click());
    expect(first.loadMore).toHaveBeenCalledOnce();
    expect(container.querySelector('button')).toBeNull();

    testState.loadMore = destination.loadMore;
    await act(async () => container.querySelector('a')?.click());
    expect(container.textContent).toContain('are_you_sure');
    expect(container.querySelector('button')?.textContent).toBe('load_more');
    await act(async () => container.querySelector('button')?.click());
    expect(destination.loadMore).toHaveBeenCalledOnce();

    await act(async () => first.resolve());
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toContain('looking_for_more_posts');
    await act(async () => destination.resolve());
    expect(container.querySelector('button')?.textContent).toBe('load_more');
    expect(container.textContent).toContain('are_you_sure');
    expect(testState.unblock).not.toHaveBeenCalled();
  });

  it('preserves an unblock confirmation for the same community and resets it when the directory resolves to another address', async () => {
    testState.blocked = true;
    await renderCommunity();
    await clickText('unblock_community');
    expect(container.textContent).toContain('are_you_sure');

    testState.feed = [...testState.feed, { cid: 'next-post' } as Comment];
    await renderCommunity();
    expect(container.textContent).toContain('are_you_sure');

    testState.resolvedAddress = 'second.bso';
    await renderCommunity();
    expect(container.textContent).not.toContain('are_you_sure');
    expect(container.textContent).toContain('unblock_community');
    expect(testState.unblock).not.toHaveBeenCalled();

    await clickText('unblock_community');
    await clickText('yes');
    expect(testState.unblock).toHaveBeenCalledOnce();
    expect(testState.unblock).toHaveBeenCalledWith('second.bso');
    expect(testState.block).not.toHaveBeenCalled();
    expect(testState.reset).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain('are_you_sure');
  });

  it('counts optimistic posts for display but requires online protocol posts for manual pagination', async () => {
    testState.feed = [];
    testState.accountComments = [
      { cid: 'local-post', postCid: 'local-post', communityAddress: 'first.bso', state: 'succeeded', timestamp: Date.now() / 1000 } as Comment,
    ];
    await renderCommunity();
    expect(container.querySelector('[data-testid="feed"]')?.getAttribute('data-count')).toBe('1');
    expect(container.querySelector('button')).toBeNull();

    testState.feed = [{ cid: 'peer-post' } as Comment];
    await renderCommunity();
    expect(container.querySelector('[data-testid="feed"]')?.getAttribute('data-count')).toBe('2');
    expect(container.querySelector('button')?.textContent).toBe('load_more');

    testState.isOffline = true;
    await renderCommunity();
    expect(container.querySelector('button')).toBeNull();
    testState.isOffline = false;
    await renderCommunity();
    expect(container.querySelector('button')?.textContent).toBe('load_more');
    testState.hasMore = false;
    await renderCommunity();
    expect(container.querySelector('button')).toBeNull();
  });

  it('isolates the sidebar from feed updates while updating its props and subscriptions', async () => {
    await renderCommunity();
    expect(testState.sidebarRender).toHaveBeenCalledOnce();
    testState.feed = [...testState.feed, { cid: 'next-post' } as Comment];
    await renderCommunity();
    expect(testState.sidebarRender).toHaveBeenCalledOnce();

    testState.community = { ...testState.community, title: 'Updated community' };
    testState.directoryList = { revision: 2 };
    await renderCommunity();
    expect(testState.sidebarRender).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="sidebar"]')?.textContent).toContain('Updated community / first.bso / 2');

    await act(async () => {
      testState.sidebarLabel = 'updated subscription';
      for (const listener of testState.sidebarListeners) listener();
    });
    expect(testState.sidebarRender).toHaveBeenCalledTimes(3);
    expect(container.querySelector('[data-testid="sidebar"]')?.textContent).toContain('updated subscription');
  });

  it('ignores pinned-count and unrelated content-option changes while retaining the NSFW preference subscription', async () => {
    testState.isNsfw = true;
    await renderCommunity();
    const initialRenders = testState.viewRender.mock.calls.length;
    await act(async () => {
      usePinnedPostsStore.getState().setPinnedPostsCount(2);
      useContentOptionsStore.getState().setBlurNsfwThumbnails(false);
    });
    expect(testState.viewRender).toHaveBeenCalledTimes(initialRenders);
    expect(container.textContent).not.toContain('NSFW warning');

    await act(async () => useContentOptionsStore.getState().setHideNsfwCommunities(true));
    expect(container.textContent).toContain('NSFW warning');
    expect(container.querySelector('[data-testid="feed"]')).toBeNull();
  });
});
