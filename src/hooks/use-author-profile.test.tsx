// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useAuthorProfile, { getProfileStatus } from './use-author-profile';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
const signature = { type: 'ed25519', publicKey: 'K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo' };

interface CommentFixture {
  cid?: string;
  parentCid?: string;
  timestamp: number;
  crosspost?: { cid: string; comment: { signature: typeof signature } };
  removed?: boolean;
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
  signedIn: true,
  signInAvailable: true,
  resolutionError: undefined as Error | undefined,
  communityOptions: undefined as unknown,
  cached: {} as Record<string, Record<string, unknown>>,
  accountComments: [] as CommentFixture[],
  profilePosts: [] as CommentFixture[],
  origins: [] as Record<string, any>[],
  feed: [] as CommentFixture[],
  originRequests: [] as string[],
  missing: false,
  karma: { postScore: 0, replyScore: 0 },
  karmaByCommunity: undefined as Record<string, { postScore: number; replyScore: number }> | undefined,
  commentCid: undefined as string | undefined,
  authorOptions: undefined as unknown,
  roles: [] as { communityAddress: string; communityPublicKey: string; role: string }[],
}));

vi.mock('react-router-dom', () => ({
  useParams: () => ({ authorAddress: testState.authorAddress }),
  useLocation: () => ({ state: { commentCid: testState.commentCid } }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js', () => ({
  default: (select: (state: { communities: typeof testState.cached }) => unknown) => select({ communities: testState.cached }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({
    id: 'local-id',
    author: { address: testState.accountAddress, displayName: 'Alice' },
    signer: { address: testState.signerAddress },
    karma: testState.karma,
    karmaByCommunity: testState.karmaByCommunity,
    subscriptions: [],
  }),
  useAccountComments: ({ pageSize }: { pageSize?: number } = {}) => ({
    accountComments: pageSize ? testState.accountComments.slice(0, pageSize) : testState.accountComments,
  }),
  useAccountCommunities: () => ({ accountCommunities: { [testState.signerAddress ?? 'owned-board']: {}, 'other-board': {} } }),
  useAuthor: (options: unknown) => {
    testState.authorOptions = options;
    return { knownCommunityRoles: options ? testState.roles : [] };
  },
  useAuthorComments: () => ({ authorComments: [] }),
  useBlock: () => ({ blocked: false, block: () => {}, unblock: () => {} }),
  useFeed: () => ({ feed: testState.feed }),
  useComments: ({ commentCids }: { commentCids: string[] }) => {
    testState.originRequests = commentCids;
    return { comments: commentCids.map((cid) => testState.origins.find((entry) => entry.cid === cid)) };
  },
  useResolvedAuthorAddress: (options: unknown) => {
    testState.resolutionOptions = options;
    return { resolvedAddress: testState.resolvedAddress, state: testState.resolutionState, error: testState.resolutionError };
  },
  useCommunity: (options: unknown) => {
    testState.communityOptions = options;
    if (testState.missing) return { firstLoadFailed: true };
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
vi.mock('./use-sign-in', () => ({
  useSignIn: () => ({ available: testState.signInAvailable, signedIn: testState.signedIn, profileAddress: testState.ownProfileAddress }),
}));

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
    localStorage.clear();
    testState.missing = false;
    testState.cached = {};
    testState.origins = [];
    testState.feed = [];
    testState.authorAddress = PROFILE;
    testState.accountAddress = 'account-key';
    testState.signerAddress = undefined;
    testState.ownProfileAddress = PROFILE;
    testState.signedIn = true;
    testState.signInAvailable = true;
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
    testState.karmaByCommunity = undefined;
    testState.commentCid = undefined;
    testState.roles = [];
    testState.profilePosts = [
      { cid: 'from-other-device', timestamp: 300, upvoteCount: 5, downvoteCount: 1 },
      { cid: 'from-this-device', timestamp: 200, upvoteCount: 3 },
    ];
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('offers the local key reminder to local accounts only and never on another profile', async () => {
    await render();
    expect(result.localAccountId).toBeUndefined();
    testState.signedIn = false;
    await render();
    expect(result.localAccountId).toBeUndefined();
    testState.signInAvailable = false;
    await render();
    expect(result.localAccountId).toBe('local-id');
    testState.ownProfileAddress = undefined;
    await render();
    expect(result.localAccountId).toBeUndefined();
  });

  it('counts posts from other devices once without adding votes on the profile itself', async () => {
    await render();
    expect(result.isOwnProfile).toBe(true);
    expect(result.contributions).toBe(3);
    expect(result.postKarma).toBe(0);
    expect(result.commentKarma).toBe(0);
  });

  it('uses verified cached roles for a named author and forgets revoked roles even while the route stays open', async () => {
    testState.authorAddress = 'author.bso';
    testState.ownProfileAddress = undefined;
    testState.resolutionState = 'succeeded';
    testState.resolvedAddress = PROFILE;
    testState.commentCid = 'known-comment';
    testState.roles = [
      { communityAddress: 'unsubscribed.bso', communityPublicKey: 'key', role: 'moderator' },
      { communityAddress: 'profile-alias.bso', communityPublicKey: PROFILE, role: 'owner' },
    ];
    await render();
    expect(testState.authorOptions).toEqual({ authorAddress: 'author.bso', commentCid: 'known-comment' });
    expect(result.moderatedCommunities).toEqual(['unsubscribed.bso']);
    testState.roles = [];
    await render();
    expect(result.moderatedCommunities).toEqual([]);
    testState.commentCid = undefined;
    await render();
    expect(testState.authorOptions).toBeUndefined();
  });

  it('shows cached roles when a bookmark has no comment and removes stale aliases on revocation', async () => {
    testState.ownProfileAddress = undefined;
    testState.commentCid = undefined;
    const board = { publicKey: 'board-key', name: 'board.bso', nameResolved: true, roles: { [PROFILE]: { role: 'moderator' } }, updatedAt: 1 };
    testState.cached = { board, self: { ...board, publicKey: PROFILE, name: 'profile.bso' } };
    await render();
    expect(testState.authorOptions).toBeUndefined();
    expect(result.moderatedCommunities).toEqual(['board.bso']);
    testState.cached = { ...testState.cached, newer: { ...board, roles: {}, updatedAt: 2 } };
    await render();
    expect(result.moderatedCommunities).toEqual([]);
  });

  it('never claims a named role from a bookmark before resolution or over an empty verified result', async () => {
    testState.authorAddress = 'author.bso';
    testState.ownProfileAddress = undefined;
    testState.commentCid = undefined;
    testState.cached = { board: { publicKey: 'board-key', name: 'stale.bso', nameResolved: false, roles: { 'author.bso': { role: 'admin' } } } };
    await render();
    expect(result.moderatedCommunities).toEqual([]);
    testState.resolutionState = 'succeeded';
    testState.resolvedAddress = PROFILE;
    await render();
    expect(result.moderatedCommunities).toEqual(['board-key']);
    testState.commentCid = 'known-comment';
    testState.roles = [];
    await render();
    expect(result.moderatedCommunities).toEqual([]);
  });

  it('shows local community scores only on the active account without changing the profile totals', async () => {
    testState.karmaByCommunity = { 'one.bso': { postScore: -2, replyScore: 4 } };
    await render();
    expect(result.karmaByCommunity).toEqual(testState.karmaByCommunity);
    expect(result.postKarma).toBe(0);
    expect(result.commentKarma).toBe(0);
    expect(result.moderatedCommunities).toEqual(['owned-board', 'other-board']);
    testState.ownProfileAddress = 'second-key';
    testState.karmaByCommunity = { 'two.bso': { postScore: 1, replyScore: 0 } };
    await render();
    expect(result.karmaByCommunity).toBeUndefined();
    testState.authorAddress = 'second-key';
    await render();
    expect(result.karmaByCommunity).toEqual({ 'two.bso': { postScore: 1, replyScore: 0 } });
  });

  it("counts only this device's history while the profile has no posts from elsewhere", async () => {
    testState.profilePosts = [{ cid: 'from-this-device', timestamp: 200, upvoteCount: 3 }];
    await render();
    expect(result.contributions).toBe(2);
    expect(result.postKarma).toBe(0);
  });

  it("counts another author's known posts, not this account's history", async () => {
    testState.authorAddress = '12D3KooWSomeoneElse';
    await render();
    expect(result.isOwnProfile).toBe(false);
    expect(result.contributions).toBe(2);
    expect(result.postKarma).toBe(0);
  });
  it('counts only self-signed live origins, never unknown, removed, deleted, duplicate or third-party copies', async () => {
    testState.ownProfileAddress = undefined;
    testState.profilePosts = ['live', 'removed', 'deleted', 'unknown', 'live', 'other', 'hidden'].map((cid, i) => ({
      cid: 'copy-' + i,
      timestamp: i,
      upvoteCount: 100,
      removed: cid === 'hidden',
      crosspost: { cid, comment: { signature: cid === 'other' ? { ...signature, publicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' } : signature } },
    }));
    testState.origins = ['live', 'removed', 'deleted', 'unknown', 'other', 'hidden'].map((cid) => ({
      cid,
      upvoteCount: 99,
      downvoteCount: 2,
      raw: cid === 'unknown' ? {} : { commentUpdate: { cid, upvoteCount: 9, downvoteCount: 2, removed: cid === 'removed', edit: { deleted: cid === 'deleted' } } },
    }));
    await render();
    expect(testState.originRequests).toEqual(['live', 'removed', 'deleted', 'unknown']);
    expect(result.postKarma).toBe(7);
    testState.feed = [{ cid: 'loaded-later', timestamp: 11, crosspost: { cid: 'another-origin', comment: { signature } } }];
    testState.origins.push({ cid: 'another-origin', raw: { commentUpdate: { cid: 'another-origin', upvoteCount: 4, downvoteCount: 2 } } });
    await render();
    expect(result.postKarma).toBe(9);
    expect(result.commentKarma).toBe(0);
  });

  it('retries a failed first load on the next visit', async () => {
    testState.ownProfileAddress = undefined;
    testState.missing = true;
    await render();
    expect(result.profileStatus).toBe('unavailable');
    testState.authorAddress = 'other';
    await render();
    testState.authorAddress = PROFILE;
    testState.missing = false;
    await render();
    expect(testState.communityOptions).toEqual({ community: { publicKey: PROFILE } });
    expect(result.profileStatus).toBe('found');
  });

  it('avoids re-probing a confirmed non-profile key for a day without blocking a newly cached profile', async () => {
    testState.ownProfileAddress = undefined;
    const published = testState.published;
    testState.published = { updatedAt: 1, suggested: { uiType: 'community' } };
    await render();
    expect(testState.communityOptions).toEqual({ community: { publicKey: PROFILE } });
    testState.authorAddress = 'other';
    await render();
    testState.authorAddress = PROFILE;
    await render();
    expect(testState.communityOptions).toEqual({ community: { publicKey: PROFILE }, onlyIfCached: true });
    expect(result.profileStatus).toBe('missing');
    testState.published = published;
    await render();
    expect(result.profileStatus).toBe('found');
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 86_400_001);
    testState.authorAddress = 'other';
    await render();
    expect(testState.communityOptions).toEqual({ community: { publicKey: 'other' } });
    clock.mockRestore();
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
