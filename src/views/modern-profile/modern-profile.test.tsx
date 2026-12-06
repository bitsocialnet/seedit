// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModernProfile from './modern-profile';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  pathname: '/profile',
  votes: [] as { commentCid: string; vote: number }[],
  account: { blockedCids: {} as Record<string, boolean>, savedComments: [] as string[] },
  accountCommentsOptions: undefined as Record<string, unknown> | undefined,
  forgeProfile: {
    canCreate: false,
    profile: undefined as { address: string } | undefined,
    state: { status: 'idle' } as { status: string; error?: string },
    create: vi.fn(),
  },
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useAccountComments: (options: Record<string, unknown>) => {
    testState.accountCommentsOptions = options;
    return { accountComments: [] };
  },
  // Pages the matching votes the way the hooks library does.
  useAccountVotes: ({ vote, page = 0, pageSize }: { vote: number; page?: number; pageSize: number }) => {
    const votes = testState.votes.filter((accountVote) => accountVote.vote === vote);
    return { accountVotes: votes.slice(page * pageSize, page * pageSize + pageSize) };
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
}));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, ...props }: { children: React.ReactNode; to: string }) => createElement('a', { href: to, ...props }, children),
  useLocation: () => ({ pathname: testState.pathname }),
}));
vi.mock('../../hooks/use-author-profile', () => ({
  default: () => ({ address: 'me', shortAddress: 'me', postKarma: 1, commentKarma: 0, oldestCommentTimestamp: 1, moderatedCommunities: [] }),
}));
vi.mock('../../hooks/use-forge-hosting', () => ({ useForgeProfile: () => testState.forgeProfile }));
vi.mock('../../components/error-display', () => ({ default: () => null }));
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  modernStyles: {},
}));
vi.mock('../../components/modern-user-profile', () => ({
  ModernUserHeader: ({ actions }: { actions?: React.ReactNode }) => createElement('header', null, actions),
  ModernModeratorOf: () => null,
  ModernUserTabs: ({ tabs, children }: { tabs: { path: string; isActive: boolean }[]; children?: React.ReactNode }) =>
    createElement('nav', { 'data-active': tabs.find((tab) => tab.isActive)?.path }, children),
  ModernUserFeed: ({ stateKey }: { stateKey: string }) => createElement('div', { 'data-feed': stateKey }),
  ModernCidList: ({ cids, hasMore, onLoadMore }: { cids: string[]; hasMore: boolean; onLoadMore: () => void }) =>
    createElement('div', { 'data-cids': cids.join(',') }, hasMore && createElement('button', { 'data-load-more': true, onClick: onLoadMore })),
}));

let container: HTMLDivElement;
let root: Root;

const render = async (pathname: string) => {
  testState.pathname = pathname;
  await act(async () => root.render(createElement(ModernProfile, { key: pathname })));
};
const cids = () => container.querySelector('[data-cids]')?.getAttribute('data-cids')?.split(',').filter(Boolean) ?? [];
const loadMore = () => act(async () => container.querySelector<HTMLButtonElement>('[data-load-more]')!.click());

describe('ModernProfile', () => {
  beforeEach(() => {
    localStorage.clear();
    testState.votes = [];
    testState.account = { blockedCids: {}, savedComments: [] };
    testState.forgeProfile = { canCreate: false, profile: undefined, state: { status: 'idle' }, create: vi.fn() };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('picks the tab from the route and filters the account comments to posts', async () => {
    await render('/profile/submitted');
    expect(container.querySelector('nav')?.getAttribute('data-active')).toBe('/profile/submitted');
    expect(container.querySelector('[data-feed]')?.getAttribute('data-feed')).toBe('profile|submitted|new');
    const filter = testState.accountCommentsOptions?.filter as (publication: object) => boolean;
    expect(filter({ parentCid: undefined })).toBe(true);
    expect(filter({ parentCid: 'parent' })).toBe(false);

    await render('/profile/unknown');
    expect(container.querySelector('nav')?.getAttribute('data-active')).toBe('/profile');
  });

  it('pages upvoted comments ten at a time until none are left', async () => {
    testState.votes = [...Array.from({ length: 12 }, (_, index) => ({ commentCid: `up-${index}`, vote: 1 })), { commentCid: 'down-0', vote: -1 }];
    await render('/profile/upvoted');
    expect(cids()).toHaveLength(10);
    expect(cids()).not.toContain('down-0');

    await loadMore();
    expect(cids()).toHaveLength(12);
    expect(container.querySelector('[data-load-more]')).toBeNull();
  });

  it('lists hidden and saved comments without a sort', async () => {
    testState.account = { blockedCids: { hidden: true }, savedComments: ['saved'] };
    await render('/profile/hidden');
    expect(cids()).toEqual(['hidden']);
    expect(container.querySelector('select')).toBeNull();

    await render('/profile/saved');
    expect(cids()).toEqual(['saved']);
  });

  it('says the account was generated on this device until the note is closed, and keeps it closed', async () => {
    await render('/profile');
    const note = () => container.querySelector('[role="note"]');
    expect(note()?.textContent).toContain('generated_account_notice');

    await act(async () => note()!.querySelector('button')!.click());
    expect(note()).toBeNull();

    await act(async () => root.unmount());
    root = createRoot(container);
    await render('/profile');
    expect(note()).toBeNull();
  });

  it('offers to create the profile on the community host, and links to it once created', async () => {
    testState.forgeProfile.canCreate = true;
    await render('/profile');
    const createButton = () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'create_profile');
    expect(container.textContent).toContain('create_profile_notice');
    await act(async () => createButton()!.click());
    expect(testState.forgeProfile.create).toHaveBeenCalledOnce();

    testState.forgeProfile = { ...testState.forgeProfile, state: { status: 'creating' } };
    await render('/profile/');
    const pending = [...container.querySelectorAll('button')].find((button) => button.textContent === 'loading');
    expect(pending?.disabled).toBe(true);

    testState.forgeProfile = { ...testState.forgeProfile, canCreate: false, profile: { address: '12D3KooWOwner' }, state: { status: 'idle' } };
    // the mocked hook has no store subscription to re-render the memoized header, so mount again
    await act(async () => root.unmount());
    root = createRoot(container);
    await render('/profile');
    expect(container.textContent).not.toContain('create_profile_notice');
    expect(container.querySelector('a[href="/s/12D3KooWOwner"]')?.textContent).toBe('public_profile');
  });

  it('says why the profile could not be created', async () => {
    testState.forgeProfile = { ...testState.forgeProfile, canCreate: true, state: { status: 'failed', error: 'limit reached' } };
    await render('/profile');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('create_profile_failed');
  });
});
