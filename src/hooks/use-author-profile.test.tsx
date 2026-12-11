// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useAuthorProfile, { getProfileStatus } from './use-author-profile';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE = '12D3KooWProfile';

interface CommentFixture {
  cid?: string;
  parentCid?: string;
  timestamp: number;
  upvoteCount?: number;
  downvoteCount?: number;
}

const testState = vi.hoisted(() => ({
  authorAddress: '',
  accountAddress: 'account-key',
  signerAddress: undefined as string | undefined,
  ownProfileAddress: undefined as string | undefined,
  resolutionOptions: undefined as unknown,
  published: {} as Record<string, any>,
  optimisticSuggested: undefined as Record<string, any> | undefined,
  resolvedAddress: undefined as string | undefined,
  resolutionState: 'initializing',
  resolutionError: undefined as Error | undefined,
  communityOptions: undefined as unknown,
  accountComments: [] as CommentFixture[],
  profilePosts: [] as CommentFixture[],
  karma: { postScore: 0, replyScore: 0 },
}));

vi.mock('react-router-dom', () => ({
  useParams: () => ({ authorAddress: testState.authorAddress }),
  useLocation: () => ({ state: null }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({
    author: { address: testState.accountAddress, displayName: 'Alice' },
    signer: { address: testState.signerAddress },
    karma: testState.karma,
    subscriptions: [],
  }),
  useAccountComments: ({ pageSize }: { pageSize?: number } = {}) => ({
    accountComments: pageSize ? testState.accountComments.slice(0, pageSize) : testState.accountComments,
  }),
  useAccountCommunities: () => ({ accountCommunities: { [testState.signerAddress ?? 'owned-board']: {}, 'other-board': {} } }),
  useAuthor: () => undefined,
  useAuthorComments: () => ({ authorComments: [] }),
  useBlock: () => ({ blocked: false, block: () => {}, unblock: () => {} }),
  useCommunities: () => ({ communities: [] }),
  useResolvedAuthorAddress: (options: unknown) => {
    testState.resolutionOptions = options;
    return { resolvedAddress: testState.resolvedAddress, state: testState.resolutionState, error: testState.resolutionError };
  },
  useCommunity: (options: unknown) => {
    testState.communityOptions = options;
    return options
      ? {
          updatedAt: 1,
          createdAt: 50,
          suggested: testState.optimisticSuggested ?? testState.published.suggested,
          title: 'Optimistic title',
          description: 'Optimistic description',
          raw: { communityIpfs: testState.published },
          posts: { pages: { new: { comments: testState.profilePosts } } },
        }
      : {};
  },
}));
vi.mock('./use-sign-in', () => ({ useSignIn: () => ({ available: true, signedIn: true, profileAddress: testState.ownProfileAddress }) }));
vi.mock('./use-default-subscriptions', () => ({ useDefaultSubscriptionAddresses: () => [] }));

let result: ReturnType<typeof useAuthorProfile>;
const ProfileProbe = () => {
  result = useAuthorProfile();
  return null;
};

describe('useAuthorProfile', () => {
  let container: HTMLDivElement;
  let root: Root;
  const render = () => act(async () => root.render(<ProfileProbe />));

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    testState.authorAddress = PROFILE;
    testState.accountAddress = 'account-key';
    testState.signerAddress = undefined;
    testState.ownProfileAddress = PROFILE;
    testState.published = {
      updatedAt: 1,
      createdAt: 50,
      title: 'Published title',
      description: 'Published description',
      suggested: { uiType: 'author', avatarUrl: 'https://example.com/profile.png', bannerUrl: 'https://example.com/banner.png' },
    };
    testState.optimisticSuggested = undefined;
    testState.resolvedAddress = undefined;
    testState.resolutionState = 'initializing';
    testState.resolutionError = undefined;
    // This device posted one of the profile's posts and replied elsewhere; the other profile post came from another device.
    testState.accountComments = [
      { cid: 'from-this-device', timestamp: 200, upvoteCount: 3 },
      { cid: 'reply-elsewhere', parentCid: 'someone', timestamp: 250, upvoteCount: 1 },
    ];
    testState.karma = { postScore: 3, replyScore: 1 };
    testState.profilePosts = [
      { cid: 'from-other-device', timestamp: 300, upvoteCount: 5, downvoteCount: 1 },
      { cid: 'from-this-device', timestamp: 200, upvoteCount: 3 },
    ];
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("counts the own profile's posts from other devices in its karma and contributions, once each", async () => {
    await render();
    expect(result.isOwnProfile).toBe(true);
    expect(result.contributions).toBe(3);
    // Post karma counts from 1: this device's 3 and the other device's post's 4.
    expect(result.postKarma).toBe(8);
    expect(result.commentKarma).toBe(1);
  });

  it("counts only this device's history while the profile has no posts from elsewhere", async () => {
    testState.profilePosts = [{ cid: 'from-this-device', timestamp: 200, upvoteCount: 3 }];
    await render();
    expect(result.contributions).toBe(2);
    expect(result.postKarma).toBe(4);
  });

  it("counts another author's known posts, not this account's history", async () => {
    testState.authorAddress = '12D3KooWSomeoneElse';
    await render();
    expect(result.isOwnProfile).toBe(false);
    expect(result.contributions).toBe(2);
    expect(result.postKarma).toBe(1 + 4 + 3);
  });
  it('resolves an author name to its key before loading its avatar and profile', async () => {
    testState.authorAddress = 'askwise.bso';
    testState.resolvedAddress = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
    testState.resolutionState = 'succeeded';
    await render();
    expect(testState.communityOptions).toEqual({ community: { publicKey: testState.resolvedAddress } });
    expect(result.avatarUrl).toBe('https://example.com/profile.png');
  });

  it('does not load a name as a community while unresolved, absent, invalid, or unsupported', async () => {
    testState.authorAddress = 'askwise.bso';
    await render();
    expect(testState.communityOptions).toBeUndefined();
    expect(result.profileStatus).toBe('loading');
    testState.resolutionState = 'succeeded';
    await render();
    expect(result.profileStatus).toBe('missing');
    testState.resolvedAddress = 'invalid-key';
    await render();
    expect(result.profileStatus).toBe('unavailable');
    expect(testState.communityOptions).toBeUndefined();
    testState.resolvedAddress = undefined;
    testState.resolutionState = 'failed';
    testState.resolutionError = new Error('crypto domain type unsupported');
    await render();
    expect(result.profileStatus).toBe('unavailable');
    expect(result.avatarUrl).toBeUndefined();
  });
  it('uses the published profile metadata instead of optimistic account edits', async () => {
    testState.authorAddress = 'other-key';
    testState.optimisticSuggested = { uiType: 'author', avatarUrl: 'https://example.com/optimistic.png', bannerUrl: 'https://example.com/optimistic-banner.png' };
    await render();
    expect(result).toMatchObject({
      displayName: 'Published title',
      description: 'Published description',
      avatarUrl: 'https://example.com/profile.png',
      bannerUrl: 'https://example.com/banner.png',
    });
    testState.published = { ...testState.published, suggested: { uiType: 'community' } };
    await render();
    expect(result.profileStatus).toBe('missing');
    expect(result.avatarUrl).toBeUndefined();
    expect(getProfileStatus({ updatedAt: 1, suggested: { uiType: 'author' } } as never)).toBe('loading');
  });

  it('recovers a failed named profile on the same mount and requests the supported live resolver mode', async () => {
    testState.authorAddress = 'alice.bso';
    testState.resolutionState = 'failed';
    testState.resolutionError = new Error('temporarily offline');
    await render();
    expect(result.profileStatus).toBe('unavailable');
    expect(testState.resolutionOptions).toEqual({ author: { address: 'alice.bso' }, cache: false });
    testState.resolutionError = undefined;
    testState.resolutionState = 'succeeded';
    testState.resolvedAddress = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
    await render();
    expect(result.profileStatus).toBe('found');
    expect(result.profileResolution.address).toBe(testState.resolvedAddress);
  });

  it('uses the verified owner key for own-profile actions and excludes it from moderated communities', async () => {
    testState.authorAddress = 'alice.bso';
    testState.accountAddress = 'alice.bso';
    testState.ownProfileAddress = undefined;
    testState.signerAddress = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
    testState.resolvedAddress = testState.signerAddress;
    testState.resolutionState = 'succeeded';
    await render();
    expect(result.isOwnProfile).toBe(true);
    expect(result.ownProfileAddress).toBe(testState.signerAddress);
    expect(result.moderatedCommunities).not.toContain(testState.signerAddress);
    testState.resolvedAddress = '12D3KooWQdQ6TkVA1Xe9zzaFP6vXBgsLeMAewpLpLwbsAYKivnQy';
    await render();
    expect(result.isOwnProfile).toBe(false);
    expect(result.ownProfileAddress).toBeUndefined();
  });
});
