// @vitest-environment jsdom

import { act } from 'react';
import type * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Profile from './profile';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ownProfile = () => ({
  address: 'alice.bso',
  shortAddress: 'alice.bso',
  displayName: 'Alice' as string | undefined,
  profileStatus: 'found' as 'loading' | 'found' | 'missing',
  profileResolution: { address: 'alice.bso', state: 'succeeded', error: undefined },
  isOwnProfile: true,
  isOtherAuthor: false,
  canCreateProfile: false,
  ownProfileAddress: 'alice.bso' as string | undefined,
});

const otherProfile = () => ({ ...ownProfile(), address: 'bob.bso', shortAddress: 'bob.bso', isOwnProfile: false, isOtherAuthor: true, ownProfileAddress: undefined });

const testState = vi.hoisted(() => ({
  account: {} as object | undefined,
  profile: undefined as unknown as Record<string, unknown>,
  commentCids: [] as string[],
  authorFeedArgs: undefined as unknown[] | undefined,
  authorFeed: { source: 'none', comments: [] as unknown[], hasMore: false, loadMore: () => {}, error: undefined, shouldShowError: false, isMissingProfile: false },
  forgeProfile: {
    canCreate: false,
    state: { status: 'idle' } as { status: string; error?: string },
    create: vi.fn(),
  },
}));

vi.mock('react-i18next', () => ({ Trans: () => null, useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useAccountComments: () => ({ accountComments: [] }),
  useFeed: () => ({ feed: [], hasMore: false, loadMore: () => {} }),
  useAccountVotes: () => ({ accountVotes: [] }),
  useComment: ({ commentCid }: { commentCid: string }) => {
    testState.commentCids.push(commentCid);
    return undefined;
  },
}));
vi.mock('../../hooks/use-sign-in', () => ({ useSignIn: () => ({ available: false, signedIn: false }), useRequireSignIn: () => () => true }));
vi.mock('../../hooks/use-author-profile', () => ({ default: () => testState.profile }));
vi.mock('../../hooks/use-author-feed', () => ({
  default: (...args: unknown[]) => {
    testState.authorFeedArgs = args;
    return testState.authorFeed;
  },
}));
vi.mock('../../hooks/use-forge-hosting', () => ({ useForgeProfile: () => testState.forgeProfile }));
vi.mock('../../hooks/use-window-width', () => ({ default: () => 1024 }));
vi.mock('../../components/author-sidebar', () => ({ default: ({ links }: { links?: React.ReactNode }) => <aside>{links}</aside> }));
vi.mock('../../components/post', () => ({ default: () => null }));
vi.mock('../../components/reply', () => ({ default: () => null }));

const LocationProbe = () => {
  const location = useLocation();
  return <output data-pathname={location.pathname} data-state={JSON.stringify(location.state)} />;
};

describe('Profile', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (path: string, state?: unknown) => {
    await act(async () =>
      root.render(
        <MemoryRouter key={path} initialEntries={[{ pathname: path, state }]}>
          <Routes>
            <Route path='/u/:authorAddress' element={<Profile />}>
              <Route index element={<Profile.Overview />} />
              <Route path='comments' element={<Profile.Comments />} />
              <Route path='saved' element={<Profile.SavedComments />} />
            </Route>
          </Routes>
          <LocationProbe />
        </MemoryRouter>,
      ),
    );
  };
  const location = () => container.querySelector('output');

  beforeEach(() => {
    testState.account = {};
    testState.commentCids = [];
    testState.profile = ownProfile();
    testState.authorFeedArgs = undefined;
    testState.authorFeed = { source: 'none', comments: [], hasMore: false, loadMore: () => {}, error: undefined, shouldShowError: false, isMissingProfile: false };
    testState.forgeProfile = { canCreate: false, state: { status: 'idle' }, create: vi.fn() };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('identifies the active profile tab and preserves the displayed author identity', async () => {
    await render('/u/alice.bso');
    expect(document.title).toBe('overview : Alice (u/alice.bso)');
    await render('/u/alice.bso/comments');
    expect(document.title).toBe('comments : Alice (u/alice.bso)');
    testState.profile = { ...ownProfile(), displayName: undefined };
    await render('/u/alice.bso/saved');
    expect(document.title).toBe('saved : u/alice.bso');
  });

  it('offers backup settings only on the local account profile', async () => {
    testState.profile.localAccountId = 'local-account';
    await render('/u/alice.bso');
    expect(container.textContent).toContain('local_account_backup_notice');
    expect(container.querySelector('a[href="/settings#exportAccount"]')).toBeTruthy();
    testState.profile = otherProfile();
    await render('/u/bob.bso');
    expect(container.textContent).not.toContain('local_account_backup_notice');
  });

  it("links the account's own profile to posting to it and customizing it", async () => {
    await render('/u/alice.bso');
    expect(container.querySelector('a[href="/s/alice.bso/submit"]')?.textContent).toBe('submit_post');
    expect(container.querySelector('a[href="/s/alice.bso/settings"]')?.textContent).toBe('customize_your_profile');
    expect(testState.authorFeedArgs).toBeUndefined();
    expect(container.textContent).toContain('nothing_found');
  });

  it('shows local hosting only when available and shows the state of the seeded profile', async () => {
    testState.profile = { ...ownProfile(), ownProfileAddress: undefined, canCreateLocalProfile: true };
    await render('/u/alice.bso');
    expect(container.querySelector('button')?.textContent).toBe('profile_local');
    testState.profile = { ...ownProfile(), localProfileStarted: true };
    await render('/u/alice.bso/');
    expect(container.textContent).toContain('online');
    expect(container.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true);
  });

  it('offers to create the profile on the community host again, and says why it failed', async () => {
    testState.profile = { ...ownProfile(), ownProfileAddress: undefined, canCreateProfile: true };
    testState.forgeProfile.canCreate = true;
    await render('/u/alice.bso');
    expect(container.querySelector('a[href="/s/alice.bso/submit"]')).toBeNull();
    expect(container.textContent).toContain('create_profile_notice');
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'create_profile')!.click());
    expect(testState.forgeProfile.create).toHaveBeenCalledOnce();

    testState.forgeProfile = { ...testState.forgeProfile, canCreate: false, state: { status: 'failed', error: 'limit reached' } };
    await render('/u/alice.bso/');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('create_profile_failed');
  });

  it("lists another author's feed for the tab, without the own profile links", async () => {
    testState.profile = otherProfile();
    await render('/u/bob.bso/comments');
    expect(testState.authorFeedArgs).toEqual(['comments', 'found', testState.profile.profileResolution]);
    expect(container.querySelector('a[href="/s/bob.bso/submit"]')).toBeNull();
  });

  it('says the address has no profile yet when there is nothing to show', async () => {
    testState.profile = { ...otherProfile(), profileStatus: 'missing' };
    testState.authorFeed = { ...testState.authorFeed, isMissingProfile: true };
    await render('/u/bob.bso');
    expect(container.textContent).toContain('no_profile_yet');
    expect(container.textContent).toContain('bob.bso');
  });

  it('holds a private named route until ownership is known, without reading saved data', async () => {
    testState.account = { savedComments: ['secret'] };
    testState.profile = { ...otherProfile(), address: 'alice.bso', profileResolution: { address: undefined, state: 'initializing', error: undefined } };
    await render('/u/alice.bso/saved');
    expect(location()?.getAttribute('data-pathname')).toBe('/u/alice.bso/saved');
    expect(testState.commentCids).toEqual([]);
    expect(container.textContent).toContain('loading');
    testState.profile = ownProfile();
    await render('/u/alice.bso/saved');
    expect(location()?.getAttribute('data-pathname')).toBe('/u/alice.bso/saved');
    expect(testState.commentCids).toContain('secret');
  });

  it('redirects a terminal missing name from a private tab to the public missing profile', async () => {
    testState.account = { savedComments: ['secret'] };
    testState.profile = {
      ...otherProfile(),
      address: 'missing.bso',
      profileStatus: 'missing',
      profileResolution: { address: undefined, state: 'succeeded', error: undefined },
    };
    testState.authorFeed.isMissingProfile = true;
    await render('/u/missing.bso/saved');
    expect(location()?.getAttribute('data-pathname')).toBe('/u/missing.bso');
    expect(container.textContent).toContain('no_profile_yet');
    expect(testState.commentCids).toEqual([]);
  });

  it('shows a failed name lookup on a private tab without reading saved data', async () => {
    testState.account = { savedComments: ['secret'] };
    testState.profile = { ...otherProfile(), address: 'offline.bso', profileResolution: { address: undefined, state: 'failed', error: new Error('resolver offline') } };
    await render('/u/offline.bso/saved');
    expect(location()?.getAttribute('data-pathname')).toBe('/u/offline.bso/saved');
    expect(container.textContent).toContain('resolver offline');
    expect(testState.commentCids).toEqual([]);
  });

  it("sends another author's private tab to their profile, with the link state", async () => {
    testState.profile = otherProfile();
    await render('/u/bob.bso/saved', { commentCid: 'cid' });
    expect(location()?.getAttribute('data-pathname')).toBe('/u/bob.bso');
    expect(JSON.parse(location()!.getAttribute('data-state')!)).toEqual({ commentCid: 'cid' });
  });

  it('waits for the account before showing a tab', async () => {
    testState.account = undefined;
    testState.profile = otherProfile();
    await render('/u/bob.bso/saved');
    expect(location()?.getAttribute('data-pathname')).toBe('/u/bob.bso/saved');
    expect(container.textContent).toContain('loading');
  });
});
