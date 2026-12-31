// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import usePublishPostStore from '../stores/use-publish-post-store';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import useCommentEdit from './use-comment-edit';
import useCommentModeration from './use-comment-moderation';
import useCommunitySettings, { SignInRequiredError } from './use-community-settings';
import useDeleteComment from './use-delete-comment';
import useDownvote from './use-downvote';
import useSubmitPost from './use-submit-post';
import useUpvote from './use-upvote';

// Every action that publishes asks for a signed-in account first; signed out, it opens sign-up and publishes nothing.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  signedIn: true,
  ownComment: false,
  vote: undefined as number | undefined,
  publishVote: vi.fn(),
  publishComment: vi.fn(),
  publishCommentEdit: vi.fn(),
  publishCommentModeration: vi.fn(),
  publishCommunityEdit: vi.fn(),
  createCommunity: vi.fn(),
  deleteCommunity: vi.fn(),
  pathname: '/s/music.bso/settings',
}));

// the real check reads the account; signed out, it opens sign-up and refuses
vi.mock('./use-sign-in', () => ({
  useSignIn: () => ({ available: true, signedIn: testState.signedIn }),
  useRequireSignIn: () => () => {
    if (testState.signedIn) return true;
    useSignInModalStore.getState().open('signup');
    return false;
  },
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  deleteCommunity: testState.deleteCommunity,
  useAccount: () => ({ author: { address: 'me.bso' } }),
  useAccountVote: () => ({ vote: testState.vote }),
  useIsAccountComment: (options?: { comment: Comment }) => Boolean(options?.comment && testState.ownComment),
  useComment: () => ({ cid: 'comment-cid', communityAddress: 'music.bso', content: 'old text' }),
  useCommunity: () => ({ address: 'music.bso', shortAddress: 'music.bso', createdAt: 1, roles: { 'me.bso': { role: 'owner' } } }),
  useCreateCommunity: () => ({ createCommunity: testState.createCommunity }),
  useEditedComment: () => ({ editedComment: undefined }),
  usePkcRpcSettings: () => ({ state: 'connected' }),
  usePublishComment: () => ({ publishComment: testState.publishComment, abandonPublish: vi.fn() }),
  usePublishCommentEdit: () => ({ publishCommentEdit: testState.publishCommentEdit }),
  usePublishCommentModeration: () => ({ publishCommentModeration: testState.publishCommentModeration }),
  usePublishCommunityEdit: () => ({ publishCommunityEdit: testState.publishCommunityEdit }),
  usePublishVote: ({ vote }: { vote: number }) => ({ publishVote: () => testState.publishVote(vote), abandonPublish: vi.fn() }),
  useSubscribe: () => ({ subscribe: vi.fn() }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: testState.pathname }),
  useNavigate: () => vi.fn(),
  useParams: () => ({ communityAddress: 'music.bso' }),
}));
vi.mock('../lib/analytics', () => ({ trackPostingEvent: vi.fn() }));
vi.mock('./use-resolved-community-route', () => ({ default: () => ({ communityAddress: 'music.bso' }) }));
vi.mock('./use-is-community-offline', () => ({ default: () => ({ isOffline: false, offlineTitle: '' }) }));
vi.mock('./use-forge-hosting', () => ({
  useCreatesOnDefaultHost: () => false,
  useForgeCommunity: () => ({ state: { status: 'off' } }),
  useForgeHosting: () => ({ state: { status: 'off' } }),
}));

let container: HTMLDivElement;
let root: Root;
let latest: Record<string, any>;

const renderHook = async (useHook: () => Record<string, any> | unknown[]) => {
  const Harness = () => {
    latest = useHook() as Record<string, any>;
    return null;
  };
  await act(async () => root.render(createElement(Harness)));
};

const comment = { cid: 'comment-cid', communityAddress: 'music.bso' } as Comment;

describe('publishing needs a signed-in account', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.signedIn = true;
    testState.ownComment = false;
    testState.vote = undefined;
    testState.pathname = '/s/music.bso/settings';
    useSignInModalStore.getState().close();
    usePublishPostStore.getState().resetPublishPostStore();
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('scrollTo', vi.fn());
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  const signOut = () => {
    testState.signedIn = false;
  };
  const expectSignUpOpen = () => expect(useSignInModalStore.getState().mode).toBe('signup');

  it.each([
    [undefined, true, -1],
    [0, true, -1],
    [-1, false, 0],
    [1, true, 0],
  ] as const)('shows the implicit vote on my reply without publishing anything until I click (stored vote %s)', async (vote, selected, sent) => {
    testState.ownComment = true;
    testState.vote = vote;
    await renderHook(() => useUpvote({ ...comment, parentCid: 'parent' }));
    expect(testState.publishVote).not.toHaveBeenCalled();
    expect(latest[0]).toBe(selected);
    latest[1]();
    expect(testState.publishVote).toHaveBeenCalledExactlyOnceWith(sent);
  });

  it('keeps ordinary votes on posts and another account’s replies', async () => {
    testState.ownComment = true;
    await renderHook(() => useUpvote(comment));
    expect(latest[0]).toBe(false);
    latest[1]();
    expect(testState.publishVote).toHaveBeenLastCalledWith(1);

    testState.ownComment = false;
    await renderHook(() => useUpvote({ ...comment, parentCid: 'parent' }));
    expect(latest[0]).toBe(false);
    latest[1]();
    expect(testState.publishVote).toHaveBeenLastCalledWith(1);
  });

  it('votes when signed in, and opens sign-up instead of voting when signed out', async () => {
    await renderHook(() => [...useUpvote(comment), ...useDownvote(comment)]);
    const [, upvote, , downvote] = latest as unknown as [boolean, () => void, boolean, () => void];

    upvote();
    downvote();
    expect(testState.publishVote).toHaveBeenCalledTimes(2);

    signOut();
    await renderHook(() => [...useUpvote(comment), ...useDownvote(comment)]);
    const [, signedOutUpvote, , signedOutDownvote] = latest as unknown as [boolean, () => void, boolean, () => void];
    signedOutUpvote();
    signedOutDownvote();
    expect(testState.publishVote).toHaveBeenCalledTimes(2);
    expectSignUpOpen();
  });

  it('submits a post only when signed in, keeping the draft for after sign-up', async () => {
    signOut();
    await renderHook(() => useSubmitPost());
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'hello', communityAddress: 'music.bso' } as Comment));

    latest.submitPost();
    expect(testState.publishComment).not.toHaveBeenCalled();
    expectSignUpOpen();
    expect(usePublishPostStore.getState().title).toBe('hello');

    testState.signedIn = true;
    await renderHook(() => useSubmitPost());
    await act(async () => latest.submitPost());
    expect(testState.publishComment).toHaveBeenCalledOnce();
  });

  it('keeps an edit as a draft but publishes it only when signed in', async () => {
    signOut();
    await renderHook(() => useCommentEdit('comment-cid'));
    await act(async () => latest.update({ content: 'new text' }));

    await act(async () => latest.save());
    expect(testState.publishCommentEdit).not.toHaveBeenCalled();
    expectSignUpOpen();

    testState.signedIn = true;
    await renderHook(() => useCommentEdit('comment-cid'));
    await act(async () => latest.save());
    expect(testState.publishCommentEdit).toHaveBeenCalledOnce();
  });

  it('deletes a comment only when signed in', async () => {
    signOut();
    await renderHook(() => useDeleteComment('comment-cid'));
    latest.toggleDeleted();
    expect(testState.publishCommentEdit).not.toHaveBeenCalled();
    expectSignUpOpen();

    testState.signedIn = true;
    await renderHook(() => useDeleteComment('comment-cid'));
    latest.toggleDeleted();
    expect(testState.publishCommentEdit).toHaveBeenCalledOnce();
  });

  it('moderates only when signed in, leaving the form open otherwise', async () => {
    signOut();
    await renderHook(() => useCommentModeration('comment-cid', 1));
    let saved: boolean | undefined;
    await act(async () => {
      saved = await latest.save();
    });
    expect(saved).toBe(false);
    expect(testState.publishCommentModeration).not.toHaveBeenCalled();
    expectSignUpOpen();

    testState.signedIn = true;
    await renderHook(() => useCommentModeration('comment-cid', 1));
    await act(async () => {
      saved = await latest.save();
    });
    expect(saved).toBe(true);
    expect(testState.publishCommentModeration).toHaveBeenCalledOnce();
  });

  it('saves, creates and deletes communities only when signed in, telling the page that nothing was published', async () => {
    signOut();
    await renderHook(() => useCommunitySettings());
    let result: unknown;
    await act(async () => {
      result = await latest.save();
    });
    expect(result).toBeInstanceOf(SignInRequiredError);
    await act(async () => {
      result = await latest.remove();
    });
    expect(result).toEqual({ deleted: false });
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    expect(testState.deleteCommunity).not.toHaveBeenCalled();
    expectSignUpOpen();
    // a refused save is not a failure to show
    expect(latest.error).toBeUndefined();

    testState.pathname = '/communities/create';
    await renderHook(() => useCommunitySettings());
    await act(async () => {
      result = await latest.create();
    });
    expect(result).toBeInstanceOf(SignInRequiredError);
    expect(testState.createCommunity).not.toHaveBeenCalled();

    testState.signedIn = true;
    testState.pathname = '/s/music.bso/settings';
    await renderHook(() => useCommunitySettings());
    await act(async () => {
      result = await latest.save();
    });
    expect(result).toBeUndefined();
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
  });
});
