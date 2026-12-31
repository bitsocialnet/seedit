// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModernProfile from './modern-profile';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const OWN_ADDRESS = 'alice.bso';
const OTHER_ADDRESS = 'bob.bso';

const ownProfile = () => ({
  address: OWN_ADDRESS,
  shortAddress: 'Owner',
  displayName: 'Alice' as string | undefined,
  profileStatus: 'found' as 'loading' | 'found' | 'missing',
  profileResolution: { address: OWN_ADDRESS, state: 'succeeded', error: undefined },
  isOwnProfile: true,
  isOtherAuthor: false,
  canCreateProfile: false,
  ownProfileAddress: OWN_ADDRESS as string | undefined,
  postKarma: 2,
  commentKarma: 3,
  contributions: 4,
  oldestCommentTimestamp: 1 as number | undefined,
  moderatedCommunities: [] as string[],
  blocked: false,
  block: vi.fn(),
  unblock: vi.fn(),
});

const otherProfile = () => ({ ...ownProfile(), address: OTHER_ADDRESS, shortAddress: 'Other', isOwnProfile: false, isOtherAuthor: true, ownProfileAddress: undefined });

const testState = vi.hoisted(() => ({
  pathname: '/u/alice.bso',
  locationState: undefined as unknown,
  votes: [] as { commentCid: string; vote: number }[],
  account: { blockedCids: {}, savedComments: [] } as { blockedCids: Record<string, boolean>; savedComments: string[] } | undefined,
  accountCommentsOptions: undefined as Record<string, unknown> | undefined,
  feedOptions: undefined as Record<string, unknown> | undefined,
  profile: undefined as unknown as Record<string, unknown>,
  authorFeedArgs: undefined as unknown[] | undefined,
  authorFeed: { source: 'profile', comments: [] as unknown[], hasMore: false, loadMore: () => {}, error: undefined, shouldShowError: false, isMissingProfile: false },
  forgeProfile: {
    canCreate: false,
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
  useFeed: (options: Record<string, unknown>) => {
    testState.feedOptions = options;
    return { feed: [], hasMore: false, loadMore: () => {} };
  },
  // Pages the matching votes the way the hooks library does.
  useAccountVotes: ({ vote, page = 0, pageSize }: { vote: number; page?: number; pageSize: number }) => {
    const votes = testState.votes.filter((accountVote) => accountVote.vote === vote);
    return { accountVotes: votes.slice(page * pageSize, page * pageSize + pageSize) };
  },
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, state, ...props }: { children: React.ReactNode; to: string; state?: unknown }) =>
    createElement('a', { href: to, 'data-state': state === undefined ? undefined : JSON.stringify(state), ...props }, children),
  Navigate: ({ to, state }: { to: string; state?: unknown }) => createElement('div', { 'data-navigate': to, 'data-state': JSON.stringify(state) }),
  useLocation: () => ({ pathname: testState.pathname, state: testState.locationState }),
}));
vi.mock('../../hooks/use-author-profile', () => ({ default: () => testState.profile }));
vi.mock('../../hooks/use-author-feed', () => ({
  default: (...args: unknown[]) => {
    testState.authorFeedArgs = args;
    return testState.authorFeed;
  },
}));
vi.mock('../../hooks/use-forge-hosting', () => ({ useForgeProfile: () => testState.forgeProfile }));
vi.mock('../../components/error-display', () => ({ default: () => null }));
vi.mock('../../components/modern-icons', () => ({ InfoIcon: () => null, PlusIcon: () => null }));
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children, rail }: { children: React.ReactNode; rail?: React.ReactNode }) =>
    createElement('div', null, createElement('main', null, children), createElement('aside', null, rail)),
  modernStyles: {},
}));
vi.mock('../../components/modern-user-profile', () => ({
  ModernUserHeader: ({ displayName, children }: { displayName?: string; children?: React.ReactNode }) =>
    createElement('header', null, createElement('h1', null, displayName), children),
  ModernProfileStats: () => null,
  ModernProfileShareButton: () => null,
  ModernProfileCard: ({ displayName, actions }: { displayName?: string; actions?: React.ReactNode }) => createElement('section', { 'data-card': displayName }, actions),
  ModernProfileSettings: ({ profileAddress }: { profileAddress: string }) => createElement('div', { 'data-settings': profileAddress }),
  ModernBlockButton: () => createElement('button', { 'data-block': true }),
  ModernModeratorOf: () => null,
  ModernUserTabs: ({ tabs, linkState }: { tabs: { path: string; isActive: boolean }[]; linkState?: unknown }) =>
    createElement('nav', {
      'data-active': tabs.find((tab) => tab.isActive)?.path,
      'data-tabs': tabs.map((tab) => tab.path).join(','),
      'data-state': JSON.stringify(linkState),
    }),
  ModernUserFeed: ({ stateKey }: { stateKey: string }) => createElement('div', { 'data-feed': stateKey }),
  ModernUserFeedStatus: ({ text }: { text: string }) => createElement('div', { 'data-feed-status': text }),
  ModernCidList: ({ cids, hasMore, onLoadMore }: { cids: string[]; hasMore: boolean; onLoadMore: () => void }) =>
    createElement('div', { 'data-cids': cids.join(',') }, hasMore && createElement('button', { 'data-load-more': true, onClick: onLoadMore })),
}));

let container: HTMLDivElement;
let root: Root;

const render = async (pathname: string) => {
  testState.pathname = pathname;
  await act(async () => root.render(createElement(ModernProfile, { key: pathname })));
};
const nav = () => container.querySelector('nav');
const cids = () => container.querySelector('[data-cids]')?.getAttribute('data-cids')?.split(',').filter(Boolean) ?? [];
const loadMore = () => act(async () => container.querySelector<HTMLButtonElement>('[data-load-more]')!.click());
const createPostLink = () => container.querySelector(`a[href="/s/${OWN_ADDRESS}/submit"]`);

describe('ModernProfile', () => {
  beforeEach(() => {
    testState.locationState = undefined;
    testState.votes = [];
    testState.account = { blockedCids: {}, savedComments: [] };
    testState.profile = ownProfile();
    testState.authorFeedArgs = undefined;
    testState.authorFeed = { source: 'profile', comments: [], hasMore: false, loadMore: () => {}, error: undefined, shouldShowError: false, isMissingProfile: false };
    testState.forgeProfile = { canCreate: false, state: { status: 'idle' }, create: vi.fn() };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  describe('own profile', () => {
    it('can dismiss the backup notice on the local profile', async () => {
      Object.assign(testState.profile, { localAccountId: 'local-account' });
      await render('/u/alice.bso');
      expect(container.textContent).toContain('local_account_backup_notice');
      await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label=close]')!.click());
      expect(container.textContent).not.toContain('local_account_backup_notice');
    });
    it('shows every tab, picks one from the route, and filters the account comments to posts', async () => {
      await render(`/u/${OWN_ADDRESS}/submitted`);
      expect(nav()?.getAttribute('data-tabs')?.split(',')).toEqual(
        ['', '/submitted', '/comments', '/saved', '/hidden', '/upvoted', '/downvoted'].map((tab) => `/u/${OWN_ADDRESS}${tab}`),
      );
      expect(nav()?.getAttribute('data-active')).toBe(`/u/${OWN_ADDRESS}/submitted`);
      expect(container.querySelector('[data-feed]')?.getAttribute('data-feed')).toBe('profile|submitted|new');
      const filter = testState.accountCommentsOptions?.filter as (publication: object) => boolean;
      expect(filter({ parentCid: undefined })).toBe(true);
      expect(filter({ parentCid: 'parent' })).toBe(false);

      await render(`/u/${OWN_ADDRESS}/unknown`);
      expect(nav()?.getAttribute('data-active')).toBe(`/u/${OWN_ADDRESS}`);
    });

    it('posts to the profile community and links to its settings', async () => {
      await render(`/u/${OWN_ADDRESS}`);
      expect(container.querySelector('h1')?.textContent).toBe('Alice');
      expect(createPostLink()?.textContent).toBe('create_post');
      expect(container.querySelector(`a[href="/s/${OWN_ADDRESS}/settings"]`)?.textContent).toBe('customize_your_profile');
      expect(container.querySelector('[data-settings]')?.getAttribute('data-settings')).toBe(OWN_ADDRESS);
      expect(container.querySelector('[data-block]')).toBeNull();
      expect(testState.authorFeedArgs).toBeUndefined();
    });

    it('keeps the backup opt-out for the account across tabs without showing it on other profiles', async () => {
      await render('/u/alice.bso');
      const checkbox = () => container.querySelector<HTMLInputElement>('input[type=checkbox]');
      expect(checkbox()?.checked).toBe(true);
      await act(async () => checkbox()!.click());
      await render('/u/alice.bso/submitted');
      expect(checkbox()?.checked).toBe(false);
      testState.profile = otherProfile();
      await render('/u/bob.bso');
      expect(checkbox()).toBeNull();
    });

    it('has no create post or settings links before the profile exists', async () => {
      testState.profile = { ...ownProfile(), ownProfileAddress: undefined };
      await render(`/u/${OWN_ADDRESS}`);
      expect(createPostLink()).toBeNull();
      expect(container.querySelector('[data-settings]')).toBeNull();
      // the sort still shows for the account's own posts
      expect(container.querySelector('select')).not.toBeNull();
    });

    it('pages upvoted comments ten at a time until none are left', async () => {
      testState.votes = [...Array.from({ length: 12 }, (_, index) => ({ commentCid: `up-${index}`, vote: 1 })), { commentCid: 'down-0', vote: -1 }];
      await render(`/u/${OWN_ADDRESS}/upvoted`);
      expect(cids()).toHaveLength(10);
      expect(cids()).not.toContain('down-0');

      await loadMore();
      expect(cids()).toHaveLength(12);
      expect(container.querySelector('[data-load-more]')).toBeNull();
    });

    it('lists hidden and saved comments without a sort', async () => {
      testState.account = { blockedCids: { hidden: true }, savedComments: ['saved'] };
      await render(`/u/${OWN_ADDRESS}/hidden`);
      expect(cids()).toEqual(['hidden']);
      expect(container.querySelector('select')).toBeNull();

      await render(`/u/${OWN_ADDRESS}/saved`);
      expect(cids()).toEqual(['saved']);
    });

    it('offers to create the profile on the community host again, and says why it failed', async () => {
      testState.profile = { ...ownProfile(), ownProfileAddress: undefined, canCreateProfile: true };
      testState.forgeProfile.canCreate = true;
      await render(`/u/${OWN_ADDRESS}`);
      expect(container.textContent).toContain('create_profile_notice');
      const createButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'create_profile');
      await act(async () => createButton!.click());
      expect(testState.forgeProfile.create).toHaveBeenCalledOnce();

      testState.forgeProfile = { ...testState.forgeProfile, state: { status: 'creating' } };
      await render(`/u/${OWN_ADDRESS}/`);
      expect([...container.querySelectorAll('button')].find((button) => button.textContent === 'loading')?.disabled).toBe(true);

      testState.forgeProfile = { ...testState.forgeProfile, state: { status: 'failed', error: 'limit reached' } };
      await render(`/u/${OWN_ADDRESS}`);
      expect(container.querySelector('[role="alert"]')?.textContent).toBe('create_profile_failed');
    });

    it('does not offer to create a profile the account already has', async () => {
      testState.forgeProfile.canCreate = true;
      await render(`/u/${OWN_ADDRESS}`);
      expect(container.textContent).not.toContain('create_profile_notice');
    });
  });

  describe("another author's profile", () => {
    beforeEach(() => {
      testState.profile = otherProfile();
    });

    it('shows only the public tabs, keeps the comment the link came from, and lists the author feed', async () => {
      testState.locationState = { commentCid: 'cid' };
      await render(`/u/${OTHER_ADDRESS}/comments`);
      expect(nav()?.getAttribute('data-tabs')?.split(',')).toEqual(['', '/submitted', '/comments'].map((tab) => `/u/${OTHER_ADDRESS}${tab}`));
      expect(JSON.parse(nav()!.getAttribute('data-state')!)).toEqual({ commentCid: 'cid' });
      expect(testState.authorFeedArgs).toEqual(['comments', 'found', testState.profile.profileResolution]);
      expect(container.querySelector('[data-feed]')?.getAttribute('data-feed')).toBe(`${OTHER_ADDRESS}|profile|comments`);
      expect(container.querySelector('[data-block]')).not.toBeNull();
      expect(createPostLink()).toBeNull();
      expect(container.querySelector('[data-settings]')).toBeNull();
      expect(container.querySelector('select')).toBeNull();
    });

    it('keeps a private named route pending without exposing saved data or redirecting its owner', async () => {
      testState.account!.savedComments = ['secret'];
      testState.profile = { ...otherProfile(), address: 'alice.bso', profileResolution: { address: undefined, state: 'initializing', error: undefined } };
      await render('/u/alice.bso/saved');
      expect(container.querySelector('[data-navigate]')).toBeNull();
      expect(cids()).toEqual([]);
      expect(container.querySelector('[data-feed-status]')?.getAttribute('data-feed-status')).toBe('loading');
      testState.profile = { ...ownProfile(), address: 'alice.bso' };
      await render('/u/alice.bso/saved');
      expect(container.querySelector('[data-navigate]')).toBeNull();
      expect(cids()).toEqual(['secret']);
    });

    it('redirects a terminal missing name to its public profile instead of waiting forever', async () => {
      testState.account!.savedComments = ['secret'];
      testState.profile = {
        ...otherProfile(),
        address: 'missing.bso',
        profileStatus: 'missing',
        profileResolution: { address: undefined, state: 'succeeded', error: undefined },
      };
      await render('/u/missing.bso/saved');
      expect(container.querySelector('[data-navigate]')?.getAttribute('data-navigate')).toBe('/u/missing.bso');
      expect(cids()).toEqual([]);
    });

    it('shows a failed named lookup on a private route without exposing private data', async () => {
      testState.account!.savedComments = ['secret'];
      testState.profile = { ...otherProfile(), address: 'offline.bso', profileResolution: { address: undefined, state: 'failed', error: new Error('resolver offline') } };
      await render('/u/offline.bso/saved');
      expect(container.querySelector('[data-navigate]')).toBeNull();
      expect(container.querySelector('[data-feed-status]')?.getAttribute('data-feed-status')).toBe('resolver offline');
      expect(cids()).toEqual([]);
    });

    it('sends a private tab to the profile, with the link state', async () => {
      testState.locationState = { commentCid: 'cid' };
      await render(`/u/${OTHER_ADDRESS}/saved`);
      const redirect = container.querySelector('[data-navigate]');
      expect(redirect?.getAttribute('data-navigate')).toBe(`/u/${OTHER_ADDRESS}`);
      expect(JSON.parse(redirect!.getAttribute('data-state')!)).toEqual({ commentCid: 'cid' });
    });

    it('waits for the account before deciding whose private tab it is', async () => {
      testState.account = undefined;
      await render(`/u/${OTHER_ADDRESS}/saved`);
      expect(container.querySelector('[data-navigate]')).toBeNull();
      expect(container.querySelector('[data-feed-status]')?.getAttribute('data-feed-status')).toBe('loading');
    });

    it('says the address has no profile yet when there is nothing to show', async () => {
      testState.profile = { ...otherProfile(), displayName: undefined, profileStatus: 'missing' };
      testState.authorFeed = { ...testState.authorFeed, source: 'none', isMissingProfile: true };
      await render(`/u/${OTHER_ADDRESS}`);
      const status = container.querySelector('[role="status"]');
      expect(status?.textContent).toContain('no_profile_yet');
      expect(status?.textContent).toContain(OTHER_ADDRESS);
      expect(container.querySelector('[data-feed]')).toBeNull();
      expect(container.querySelector('[data-card]')?.getAttribute('data-card')).toBe('u/Other');
    });
  });
});
