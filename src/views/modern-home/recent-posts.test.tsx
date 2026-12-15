// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { PURE_P2P_STATS_STORAGE_KEY } from '../../lib/stats-providers';
import useStatsProvidersStore from '../../stores/use-stats-providers-store';
import RecentPosts from './recent-posts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  getProviderPopularPosts: vi.fn(),
  useCommunities: vi.fn(),
  p2pPosts: [] as Comment[],
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ id: 'account-id' }),
  useCommunities: (...args: unknown[]) => {
    testState.useCommunities(...args);
    return { communities: [] };
  },
  useCommunity: () => undefined,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => createElement('a', { href: to }, children),
}));
vi.mock('../../hooks/use-community-display-name', () => ({
  useCommunityLink: (address: string) => ({ name: address, path: `/s/${address}` }),
}));
vi.mock('../../hooks/use-community-identifier', () => ({
  getCommunityIdentifier: (address: string) => ({ name: address }),
  getCommunityIdentifiers: (addresses: string[]) => addresses.map((name) => ({ name })),
}));
vi.mock('../../hooks/use-default-subscriptions', () => ({
  useFilteredDefaultSubscriptions: () => [{ address: 'music.bso', publicKey: 'key-music' }],
}));
vi.mock('../../hooks/use-popular-posts', () => ({
  default: () => ({ popularPosts: testState.p2pPosts, isLoading: false }),
}));
vi.mock('../../lib/stats-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/stats-provider')>()),
  getProviderPopularPosts: (...args: unknown[]) => testState.getProviderPopularPosts(...args),
}));
vi.mock('../../components/modern-community-avatar', () => ({
  default: () => null,
}));
vi.mock('../../components/modern-layout', () => ({
  modernStyles: {},
}));

const makePost = (cid: string, title: string): Comment =>
  ({
    cid,
    communityAddress: 'music.bso',
    postCid: cid,
    replyCount: 2,
    state: 'succeeded',
    timestamp: Math.floor(Date.now() / 1000) - 60,
    title,
  }) as Comment;

let container: HTMLDivElement;
let root: Root;

describe('RecentPosts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStatsProvidersStore.getState().setUsePureP2PStats(false);
    testState.p2pPosts = [makePost('p2p-cid', 'Loaded over P2P')];
    const providerPromise = Promise.resolve([makePost('provider-cid', 'Loaded from provider')]);
    testState.getProviderPopularPosts.mockReturnValue(providerPromise);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.removeItem(PURE_P2P_STATS_STORAGE_KEY);
  });

  it('uses the stats provider by default without loading communities over P2P', async () => {
    await act(async () => {
      root.render(createElement(RecentPosts));
    });

    expect(testState.getProviderPopularPosts).toHaveBeenCalledWith([{ address: 'music.bso', publicKey: 'key-music' }]);
    expect(testState.useCommunities).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Loaded from provider');
  });

  it('skips the stats provider and loads over P2P when pure P2P stats is enabled', async () => {
    useStatsProvidersStore.getState().setUsePureP2PStats(true);

    await act(async () => {
      root.render(createElement(RecentPosts));
    });

    expect(testState.getProviderPopularPosts).not.toHaveBeenCalled();
    expect(testState.useCommunities).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Loaded over P2P');
  });

  it('falls back to P2P when the stats provider returns no usable posts', async () => {
    const emptyPromise = Promise.resolve([]);
    testState.getProviderPopularPosts.mockReturnValue(emptyPromise);

    await act(async () => {
      root.render(createElement(RecentPosts));
    });

    expect(testState.getProviderPopularPosts).toHaveBeenCalledWith([{ address: 'music.bso', publicKey: 'key-music' }]);
    expect(testState.useCommunities).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Loaded over P2P');
  });
});
