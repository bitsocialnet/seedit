// @vitest-environment jsdom

import * as React from 'react';
import { createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useModernFeedViewStore from '../../stores/use-modern-feed-view-store';
import ModernFeed from './modern-feed';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({ statuses: [] as Record<string, unknown>[] }));

// the real module loads the hooks library's account store, which these mocked hooks leave uninitialized
vi.mock('../../hooks/use-sign-in', () => ({ useRequireSignIn: () => () => true, useSignIn: () => ({ available: false, signedIn: false }) }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({}),
  useCommunities: () => ({ communities: [], communityLoadStatuses: testState.statuses }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children }: { children: React.ReactNode }) => createElement('a', null, children),
  useLocation: () => ({ pathname: '/', search: '' }),
  useNavigate: () => vi.fn(),
  useParams: () => ({}),
}));
vi.mock('react-virtuoso', () => ({
  // the footer is what this test reads
  Virtuoso: ({ components, context }: { components: { Footer: ComponentType<{ context: unknown }> }; context: unknown }) => createElement(components.Footer, { context }),
}));
vi.mock('../../hooks/use-community-identifier', () => ({
  useCommunityIdentifiers: (addresses: string[]) => addresses.map((address) => ({ name: address })),
}));
vi.mock('../../hooks/use-state-string', () => ({ useFeedStateString: () => '' }));
vi.mock('../modern-post-card', () => ({ default: () => null }));
vi.mock('../development-feed-reset-button', () => ({ default: () => null }));
// boneyard measures its container, which jsdom cannot; the skeleton's presence is what matters here
vi.mock('boneyard-js/react', () => ({
  configureBoneyard: vi.fn(),
  Skeleton: ({ name, loading }: { name: string; loading: boolean }) => createElement('div', { 'data-skeleton': name, 'aria-busy': loading }),
}));

let container: HTMLDivElement;
let root: Root;

const footerText = () => container.querySelector('[role="status"]')?.textContent;

const render = (hasNewPosts = false, reset = vi.fn()) =>
  act(async () =>
    root.render(
      createElement(ModernFeed, {
        basePath: '/',
        communityAddresses: ['a.bso', 'b.bso'],
        feed: [],
        hasMore: true,
        loadMore: vi.fn(),
        reset,
        hasNewPosts,
        sessionKey: null,
        sortType: 'hot',
        timeFilterName: undefined,
      }),
    ),
  );

describe('ModernFeed footer', () => {
  beforeEach(() => {
    useModernFeedViewStore.setState({ feedView: 'card' });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('offers a reset for newer posts without automatically replacing the visible feed', async () => {
    vi.stubGlobal('scrollTo', vi.fn());
    const reset = vi.fn();
    const prompt = () => Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('show_new_posts'));
    await render(false, reset);
    expect(prompt()).toBeUndefined();
    await render(true, reset);
    expect(reset).not.toHaveBeenCalled();
    expect(prompt()).toBeDefined();
    await act(async () => prompt()!.click());
    expect(reset).toHaveBeenCalledOnce();
    await render(false, reset);
    expect(prompt()).toBeUndefined();
  });

  it('says an empty feed failed, and why, once every community failed to load', async () => {
    const unreachable = { firstLoadFailed: true, hasCachedData: false, state: 'failed', error: new Error('No name resolver can handle this address') };
    testState.statuses = [unreachable, { ...unreachable }];
    await render();
    expect(footerText()).toBe('No name resolver can handle this addressfailed');
  });

  it('shows placeholder posts while the first posts load, with the reason a failed community is still retrying', async () => {
    testState.statuses = [
      { firstLoadFailed: true, hasCachedData: false, state: 'fetching-ipns', lastRetriableError: new Error('Domain resolver did not find the text record') },
      { firstLoadFailed: true, hasCachedData: false, state: 'failed', error: new Error('timeout') },
    ];
    await render();
    expect(container.querySelector('[data-skeleton="modern-feed"]')).not.toBeNull();
    expect(footerText()).toBe('loading_feed');
    expect(container.textContent).toContain('Domain resolver did not find the text record');
    expect(container.textContent).toContain('timeout');
  });

  it('shows placeholder rows in the compact view', async () => {
    testState.statuses = [{ firstLoadFailed: false, hasCachedData: false, state: 'fetching-ipns' }];
    useModernFeedViewStore.setState({ feedView: 'compact' });
    await render();
    expect(container.querySelector('[data-skeleton="modern-feed-compact"]')).not.toBeNull();
    expect(container.querySelector('[data-skeleton="modern-feed"]')).toBeNull();
  });

  it('remembers the chosen view', () => {
    localStorage.removeItem('modernFeedView');
    useModernFeedViewStore.getState().setFeedView('compact');
    expect(localStorage.getItem('modernFeedView')).toBe('compact');
    expect(useModernFeedViewStore.getState().feedView).toBe('compact');
  });

  it('shows no placeholders once the feed has failed', async () => {
    const unreachable = { firstLoadFailed: true, hasCachedData: false, state: 'failed', error: new Error('unreachable') };
    testState.statuses = [unreachable, { ...unreachable }];
    await render();
    expect(container.querySelector('[data-skeleton]')).toBeNull();
  });
});
