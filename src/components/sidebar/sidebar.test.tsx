// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import type { Community } from '@bitsocial/bitsocial-react-hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Sidebar from './sidebar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testState = vi.hoisted(() => ({
  blocked: false,
  accountReady: true,
  activeId: 'alice',
  loading: false,
  community: {} as Partial<Community>,
  saveAccount: vi.fn(),
  block: vi.fn(),
  unblock: vi.fn(),
  reset: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => (testState.accountReady ? { id: 'alice', author: { address: 'author.bso' } } : undefined),
  setAccount: testState.saveAccount,
  useBlock: ({ address }: { address?: string }) => ({
    blocked: testState.blocked,
    block: () => testState.block(address),
    unblock: () => testState.unblock(address),
  }),
  useCommunityStats: () => ({}),
  usePkcRpcSettings: () => undefined,
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('../../hooks/use-community-subtitles', () => ({ default: () => [] }));
vi.mock('../../hooks/use-is-mobile', () => ({ default: () => false }));
vi.mock('../../hooks/use-is-community-offline', () => ({ default: () => ({ isOffline: false, isOnlineStatusLoading: testState.loading }) }));
vi.mock('../../hooks/use-account-comment', () => ({ default: () => undefined }));
vi.mock('../../hooks/use-directory-registry', () => ({ useDirectoryRegistry: () => ({ codes: [] }) }));
vi.mock('../../hooks/use-sign-in', () => ({
  getActiveAccount: () => ({ id: testState.activeId, subscriptions: ['recent.bso'], author: { address: 'author.bso' } }),
  useRequireSignIn: () => () => true,
  useSignIn: () => ({ available: true }),
}));
vi.mock('../community-reachability-alert', () => ({ default: () => null }));
vi.mock('../faq', () => ({ default: () => null }));
vi.mock('../loading-ellipsis', () => ({ default: ({ string }: { string: string }) => <span>{string}</span> }));
vi.mock('../markdown', () => ({ default: () => null }));
vi.mock('../search-bar', () => ({ default: () => null }));
vi.mock('../subscribe-button', () => ({ default: () => null }));
vi.mock('../directory-auto-switch-control', () => ({ default: () => null }));
vi.mock('../version', () => ({ Version: () => null }));

// mirrors the community view, which keeps one sidebar mounted while its route switches communities
const CommunityRouteSidebar = () => {
  const { communityAddress } = useParams();
  return <Sidebar community={{ address: communityAddress, ...testState.community } as Community} communityAddress={communityAddress} reset={testState.reset} />;
};

describe('Sidebar block confirmation', () => {
  let container: HTMLDivElement;
  let root: Root;

  const clickText = async (text: string) => {
    const element = [...container.querySelectorAll('span, a')].find((candidate) => candidate.textContent === text) as HTMLElement | undefined;
    expect(element, `element with text ${text}`).toBeDefined();
    await act(async () => element?.click());
  };

  beforeEach(async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/s/first.bso']}>
          <Link to='/s/second.bso'>go to second</Link>
          <Routes>
            <Route path='/s/:communityAddress' element={<CommunityRouteSidebar />} />
            <Route path='/communities/create' element={<div>community creation</div>} />
          </Routes>
        </MemoryRouter>,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    testState.blocked = false;
    testState.accountReady = true;
    testState.activeId = 'alice';
    testState.loading = false;
    testState.community = {};
    testState.block.mockReset();
    testState.unblock.mockReset();
    testState.reset.mockReset();
    testState.saveAccount.mockReset();
  });

  it.each([
    [3, 'about_moderation_team'],
    [10, 'about_moderation_team'],
    [13, 'more_moderators'],
  ] as const)('shows a fixed preview and a link for a team of %i', async (size, label) => {
    const roles = Object.fromEntries(Array.from({ length: size }, (_, index) => ['mod-' + index + '.bso', { role: 'moderator' }]));
    testState.community = { roles };
    await clickText('go to second');
    expect(container.querySelectorAll('a[href^="/u/mod-"]')).toHaveLength(Math.min(size, 10));
    const link = container.querySelector('a[href$="/about/moderators"]');
    expect(link?.getAttribute('href')).toBe('/s/second.bso/about/moderators');
    expect(link?.textContent).toBe(label);
  });

  it('offers active community flairs only after opt-in and saves a single choice outside the global author', async () => {
    expect(container.querySelector('input[type=radio]')).toBeNull();
    testState.community = {
      publicKey: 'community-key',
      features: { authorFlairs: true },
      flairs: { author: [{ text: 'expired', expiresAt: 1 }, { text: 'helper' }, { text: 'helper' }, null] },
    };
    await clickText('go to second');
    const choices = container.querySelectorAll<HTMLInputElement>('input[type=radio]');
    expect(choices).toHaveLength(2);
    expect(choices[0].checked).toBe(true);
    expect(container.textContent).toContain('helper');
    expect(container.textContent).not.toContain('expired');
    await act(async () => choices[1].click());
    expect(testState.saveAccount).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLButtonElement>('details button')?.click());
    expect(testState.saveAccount).toHaveBeenCalledWith({
      id: 'alice',
      subscriptions: ['recent.bso'],
      author: { address: 'author.bso' },
      'seeditAuthorFlair:community-key': { text: 'helper' },
    });
  });

  it('does not apply the open picker to an account that has since signed in', async () => {
    testState.community = { publicKey: 'key', features: { authorFlairs: true }, flairs: { author: [{ text: 'helper' }] } };
    await clickText('go to second');
    await act(async () => container.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click());
    testState.activeId = 'bob';
    await act(async () => container.querySelector<HTMLButtonElement>('details button')?.click());
    expect(testState.saveAccount).not.toHaveBeenCalled();
    expect(container.querySelector('details [role=alert]')?.textContent).toBe('author_flair_failed');
  });

  it('can show a cached moderation team while the active account is loading', async () => {
    testState.accountReady = false;
    testState.community = { roles: { 'mod.bso': { role: 'moderator' } } };
    await clickText('go to second');
    expect(container.querySelector('a[href="/u/mod.bso"]')).not.toBeNull();
    expect(container.textContent).not.toContain('you_are_moderator');
  });

  it('withholds the green online indicator and counts while an old community is refreshing', async () => {
    testState.community = { updatedAt: 1 };
    testState.loading = true;
    await clickText('go to second');
    expect(container.textContent).toContain('loading');
    expect(container.querySelector('[title="online"]')).toBeNull();
    expect(container.textContent).not.toContain('users_online');
  });

  it('shows publication progress instead of member counts for a new community', async () => {
    testState.community = { createdAt: 1 };
    await clickText('go to second');
    expect(container.textContent).toContain('publishing_community');
    expect(container.textContent).not.toContain('members_count');
    expect(container.querySelector('[title="online"]')).toBeNull();
  });

  it('opens creation in a browser with default hosting and no full node', async () => {
    const create = [...container.querySelectorAll('div')].find((element) => element.textContent === 'create_your_community');
    expect(create).toBeDefined();
    await act(async () => create?.click());
    expect(container.textContent).toContain('community creation');
  });

  it('blocks the community the confirmation was opened for', async () => {
    await clickText('block_community');
    expect(container.textContent).toContain('are_you_sure');
    await clickText('yes');
    expect(testState.block).toHaveBeenCalledExactlyOnceWith('first.bso');
    expect(testState.reset).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain('are_you_sure');
  });

  it('does not carry an open confirmation over to the next community', async () => {
    await clickText('block_community');
    expect(container.textContent).toContain('are_you_sure');

    await clickText('go to second');
    expect(container.textContent).not.toContain('are_you_sure');
    expect(container.textContent).toContain('block_community');

    await clickText('block_community');
    await clickText('yes');
    expect(testState.block).toHaveBeenCalledExactlyOnceWith('second.bso');
  });
});
