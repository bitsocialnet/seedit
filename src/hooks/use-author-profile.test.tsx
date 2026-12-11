// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useAuthorProfile from './use-author-profile';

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
  useAccount: () => ({ author: { address: 'account-key', displayName: 'Alice' }, karma: testState.karma, subscriptions: [] }),
  useAccountComments: ({ pageSize }: { pageSize?: number } = {}) => ({
    accountComments: pageSize ? testState.accountComments.slice(0, pageSize) : testState.accountComments,
  }),
  useAccountCommunities: () => ({ accountCommunities: {} }),
  useAuthor: () => undefined,
  useAuthorComments: () => ({ authorComments: [] }),
  useBlock: () => ({ blocked: false, block: () => {}, unblock: () => {} }),
  useCommunities: () => ({ communities: [] }),
  useResolvedAuthorAddress: () => ({ resolvedAddress: testState.resolvedAddress, state: testState.resolutionState, error: testState.resolutionError }),
  useCommunity: (options: unknown) => {
    testState.communityOptions = options;
    return options
      ? {
          updatedAt: 1,
          createdAt: 50,
          suggested: { uiType: 'author', avatarUrl: 'https://example.com/profile.png' },
          posts: { pages: { new: { comments: testState.profilePosts } } },
        }
      : {};
  },
}));
vi.mock('./use-sign-in', () => ({ useSignIn: () => ({ available: true, signedIn: true, profileAddress: PROFILE }) }));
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
});
