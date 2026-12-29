// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useContentOptionsStore from '../../stores/use-content-options-store';
import ModernCommunity from './modern-community';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  route: {} as Record<string, unknown>,
  feedHasMore: undefined as boolean | undefined,
  nsfw: false,
  community: undefined as Record<string, unknown> | undefined,
  loading: false,
  navigatedTo: undefined as string | undefined,
  directoryBlocked: false,
  recent: { visitCommunity: vi.fn(), forgetCommunity: vi.fn() },
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => createElement('a', { href: to }, children),
  Navigate: ({ to }: { to: string }) => {
    testState.navigatedTo = to;
    return null;
  },
  useParams: () => ({ communityAddress: 'news' }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useBlock: () => ({ blocked: false, block: vi.fn(), unblock: vi.fn() }),
  useCommunity: () => testState.community,
}));
vi.mock('../../hooks/use-resolved-community-route', () => ({ default: () => testState.route }));
vi.mock('../../hooks/use-directory-block', () => ({
  default: () => ({ blocked: testState.directoryBlocked, block: vi.fn(), unblock: vi.fn(async () => undefined) }),
}));
vi.mock('../../hooks/use-feed-route', () => ({
  default: () => ({ feed: [], hasMore: false, loadMore: vi.fn(), reset: vi.fn(), sortType: 'hot', timeFilterName: undefined, sessionKey: 'key' }),
}));
vi.mock('../../hooks/use-community-feed-with-account-posts', () => ({ default: (_: string, feed: unknown[]) => feed }));
vi.mock('../../hooks/use-is-community-offline', () => ({ default: () => ({ isOffline: false, isOnlineStatusLoading: testState.loading }) }));
vi.mock('../../hooks/use-is-nsfw-community', () => ({ useIsNsfwCommunity: () => testState.nsfw }));
vi.mock('../../stores/use-recent-communities-store', () => ({ default: (select: (state: typeof testState.recent) => unknown) => select(testState.recent) }));
vi.mock('../../components/error-display', () => ({ default: ({ error }: { error: Error }) => createElement('p', { 'data-part': 'error' }, error.message) }));
vi.mock('../../components/modern-community-about', () => ({ default: () => null, ModernJoinButton: () => null }));
vi.mock('../../components/modern-community-avatar', () => ({ default: () => null }));
vi.mock('../../components/modern-feed', () => ({
  default: ({ hasMore }: { hasMore: boolean }) => {
    testState.feedHasMore = hasMore;
    return createElement('div', { 'data-part': 'feed' });
  },
}));
vi.mock('../../components/modern-icons', () => ({ MoreIcon: () => null, PlusIcon: () => null }));
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  modernStyles: {},
}));
vi.mock('../../components/over-18-warning', () => ({ default: () => null }));

let container: HTMLDivElement;
let root: Root;

const directoryRoute = { communityAddress: undefined, directoryCode: 'news', directoryList: null, winner: undefined, isDirectory: true };

describe('ModernCommunity directory route', () => {
  beforeEach(() => {
    testState.feedHasMore = undefined;
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('keeps the feed loading while the directory resolves to its community', async () => {
    testState.route = { ...directoryRoute, isResolving: true, error: null };
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(testState.feedHasMore).toBe(true);
  });

  it('stops loading and shows the error once the directory list fails', async () => {
    testState.route = { ...directoryRoute, isResolving: false, error: new Error('directory list unavailable') };
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(testState.feedHasMore).toBe(false);
    expect(container.querySelector('[data-part="error"]')?.textContent).toBe('directory list unavailable');
  });
});

describe('ModernCommunity recent communities', () => {
  beforeEach(() => {
    testState.nsfw = false;
    testState.recent.visitCommunity.mockClear();
    testState.recent.forgetCommunity.mockClear();
    testState.route = { communityAddress: 'music.bso', directoryCode: undefined, directoryList: null, isResolving: false, error: null };
    useContentOptionsStore.setState({ hideNsfwCommunities: true, showCommunityAppearance: false, thumbnailDisplayOption: 'show' });
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    testState.loading = false;
    testState.directoryBlocked = false;
    testState.community = undefined;
    useContentOptionsStore.setState({ showCommunityAppearance: false, thumbnailDisplayOption: 'show' });
  });

  it('shows community artwork only by choice and keeps the title readable', async () => {
    const suggested = { primaryColor: '#dddddd', secondaryColor: '#ffffee', bannerUrl: 'https://art.test/banner', backgroundUrl: 'https://art.test/background' };
    testState.community = { address: 'music.bso', title: 'Music', updatedAt: 2, suggested };
    await act(async () => root.render(createElement(ModernCommunity)));
    const artwork = () => [...container.querySelectorAll<HTMLImageElement>('img[src^="https://art.test"]')];
    expect(artwork()).toHaveLength(0);
    await act(async () => useContentOptionsStore.getState().setShowCommunityAppearance(true));
    expect(artwork()).toHaveLength(2);
    for (const image of artwork()) {
      expect(image.crossOrigin).toBe('anonymous');
      expect(image.getAttribute('referrerpolicy')).toBe('no-referrer');
      expect(image.alt).toBe('');
    }
    const title = container.querySelector('h1')!;
    expect(title.style.color).toBe('rgb(0, 0, 0)');
    expect(title.style.backgroundColor).toBe('rgb(255, 255, 238)');
    await act(async () => useContentOptionsStore.getState().setShowCommunityAppearance(false));
    expect(artwork()).toHaveLength(0);
    expect(title.style.color).toBe('');
  });

  it('skips artwork on blocked directories and where thumbnail preferences hide it', async () => {
    testState.community = { address: 'music.bso', updatedAt: 2, suggested: { bannerUrl: 'https://art.test/banner' } };
    useContentOptionsStore.setState({ showCommunityAppearance: true, thumbnailDisplayOption: 'hide' });
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(container.querySelector('img[src="https://art.test/banner"]')).toBeNull();
    testState.directoryBlocked = true;
    await act(async () => useContentOptionsStore.getState().setThumbnailDisplayOption('show'));
    expect(container.querySelector('img[src="https://art.test/banner"]')).toBeNull();
    testState.directoryBlocked = false;
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(container.querySelector('img[src="https://art.test/banner"]')).not.toBeNull();
  });

  it('distinguishes a first publication from refreshing a stale record, then clears the status', async () => {
    testState.community = { createdAt: 1 };
    testState.loading = true;
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('publishing_community');

    testState.community = { createdAt: 1, updatedAt: 2 };
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('loading');

    testState.loading = false;
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('lists a visited community as recent', async () => {
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(testState.recent.visitCommunity).toHaveBeenCalledWith('music.bso');
    expect(testState.recent.forgetCommunity).not.toHaveBeenCalled();
  });

  it("keeps a community the user's NSFW setting hides off the recent list", async () => {
    testState.nsfw = true;
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(testState.recent.visitCommunity).not.toHaveBeenCalled();
    expect(testState.recent.forgetCommunity).toHaveBeenCalledWith('music.bso');
  });
});

describe('ModernCommunity profile', () => {
  beforeEach(() => {
    testState.nsfw = false;
    testState.navigatedTo = undefined;
    testState.route = { communityAddress: '12D3KooWAuthor', directoryCode: undefined, directoryList: null, isResolving: false, error: null };
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    testState.community = undefined;
    await act(async () => root.unmount());
  });

  it("opens an author community as the author's profile", async () => {
    testState.community = { address: '12D3KooWAuthor', updatedAt: 1, suggested: { uiType: 'author' } };
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(testState.navigatedTo).toBe('/u/12D3KooWAuthor');
  });

  it('shows any other community as a community', async () => {
    testState.community = { address: '12D3KooWAuthor', updatedAt: 1, suggested: {} };
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(testState.navigatedTo).toBeUndefined();
  });
});

describe('ModernCommunity blocked directory', () => {
  beforeEach(() => {
    testState.nsfw = false;
    testState.route = { communityAddress: 'news-posting.bso', directoryCode: 'news', directoryList: null, isResolving: false, error: null };
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    testState.directoryBlocked = false;
    await act(async () => root.unmount());
  });

  it('shows the feed while the directory is not blocked', async () => {
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(container.querySelector('[data-part="feed"]')).not.toBeNull();
  });

  // Also before a community that just took over the directory has been added to the blocked addresses.
  it('says the directory is blocked instead of showing its feed', async () => {
    testState.directoryBlocked = true;
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(container.querySelector('[data-part="feed"]')).toBeNull();
    expect(container.textContent).toContain('you_blocked_directory');
    expect(container.textContent).not.toContain('you_blocked_community');
  });
});

describe('ModernCommunity directory vote link', () => {
  beforeEach(() => {
    testState.nsfw = false;
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it("links a directory's community to the directory's candidates, as 5chan's directory boards do", async () => {
    testState.route = { communityAddress: 'news-posting.bso', directoryCode: 'news', directoryList: null, isResolving: false, error: null };
    await act(async () => root.render(createElement(ModernCommunity)));
    const voteLink = [...container.querySelectorAll('a')].find((link) => link.textContent === 'directory_vote_for_favorite');
    expect(voteLink?.getAttribute('href')).toBe('/communities/directories/news');
  });

  it('shows no vote link on a community opened by its address', async () => {
    testState.route = { communityAddress: 'news-posting.bso', directoryCode: undefined, directoryList: null, isResolving: false, error: null };
    await act(async () => root.render(createElement(ModernCommunity)));
    expect(container.textContent).not.toContain('directory_vote_for_favorite');
  });
});
