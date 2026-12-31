// @vitest-environment jsdom
import { act, Profiler, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, expect, it, vi } from 'vitest';
import '@bitsocial/bitsocial-react-hooks';
import accounts from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import communities from '@bitsocial/bitsocial-react-hooks/dist/stores/communities/index.js';
import ModernFeed from '../modern-feed/modern-feed';
import FeedFooter from './feed-footer';
import ModQueue from '../../views/mod-queue/mod-queue';

// Keep the real feed status hooks and their store selectors. No live accounts or community lookups.
const options = vi.hoisted(() => {
  vi.stubGlobal('BITSOCIAL_REACT_HOOKS_ACCOUNTS_STORE_INITIALIZED_ONCE', true);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  return { communityAddresses: ['a.bso', 'b.bso'], hasMore: true, feed: [{ cid: 'foo' }], loadMore: vi.fn() };
});
vi.mock('../../hooks/use-mod-feed', () => ({ useModQueueFeed: () => options }));
vi.mock('../../hooks/use-feed-pagination', () => ({ useInfiniteFeedEnabled: () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-virtuoso', () => ({
  Virtuoso: ({ components: { Footer }, context }: { components: { Footer: ComponentType<{ context: unknown }> }; context: unknown }) => <Footer context={context} />,
}));
vi.mock('../feed-pagination', () => ({ default: () => null }));
vi.mock('../development-feed-reset-button', () => ({ default: () => null }));
vi.mock('../modern-post-card', () => ({ default: () => null }));
vi.mock('../post', () => ({ default: () => null }));
vi.mock('../reply', () => ({ default: () => null }));
vi.mock('../sidebar', () => ({ default: () => null }));

afterAll(() => vi.unstubAllGlobals());

it.each(['classic', 'modern', 'queue'])('stops listening to community updates when the %s footer finishes loading', async (layout) => {
  const accountSnapshot = accounts.getState();
  const communitySnapshot = communities.getState();
  const start = vi.fn(async () => {});
  const root = createRoot(document.createElement('div'));
  const onRender = vi.fn();
  const render = async (hasMore: boolean) => {
    options.hasMore = hasMore;
    const footer =
      layout === 'classic' ? (
        <FeedFooter requestKey='feed' feedLength={1} hasFeedLoaded hasMore={hasMore} communityAddresses={options.communityAddresses} onLoadMore={options.loadMore} />
      ) : layout === 'queue' ? (
        <ModQueue />
      ) : (
        <ModernFeed {...options} basePath='/' reset={vi.fn()} sessionKey={null} sortType='hot' timeFilterName={undefined} />
      );
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Profiler id='feed' onRender={onRender}>
            {footer}
          </Profiler>
        </MemoryRouter>,
      ),
    );
    onRender.mockClear();
  };
  const update = async (updatingState: string) => {
    await act(async () => communities.setState(({ communities }) => ({ communities: { ...communities, 'a.bso': { ...communities['a.bso'], updatingState } } })));
  };
  try {
    accounts.setState({
      activeAccountId: 'local',
      accounts: { local: { id: 'local', pkc: {}, author: { address: 'local' }, subscriptions: [] } },
      accountsComments: { local: [] },
    });
    communities.setState({
      communities: Object.fromEntries(options.communityAddresses.map((address) => [address, { address, updatedAt: 123 }])),
      startCommunityAutoUpdate: start,
      stopCommunityAutoUpdate: vi.fn(async () => {}),
      addCommunityToStore: vi.fn(async () => {}),
    });
    await render(true);
    await update('fetching-ipfs');
    expect(onRender).toHaveBeenCalled();
    await render(false);
    await update('fetching-ipns');
    expect(onRender).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(options.communityAddresses.length);
    await render(true);
    await update('fetching-ipfs');
    expect(onRender).toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    accounts.setState(accountSnapshot);
    communities.setState(communitySnapshot);
  }
});
