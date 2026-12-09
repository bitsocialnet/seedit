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
  useCommunity: () => ({
    updatedAt: 1,
    createdAt: 50,
    suggested: { uiType: 'author' },
    posts: { pages: { new: { comments: testState.profilePosts } } },
  }),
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
});
