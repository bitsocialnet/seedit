// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostPage from './post';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import useChallengesStore from '../../stores/use-challenges-store';
import useContentOptionsStore from '../../stores/use-content-options-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  post: { cid: 'post-cid', communityAddress: 'example.bso', timestamp: 1, title: 'Test post', replyCount: 2 } as Record<string, any>,
  otherComments: {} as Record<string, Record<string, any>>,
  search: '',
  routeCid: 'post-cid',
  abandonVote: vi.fn(),
  account: { id: 'alice', author: { address: 'reader.bso' } },
  ownCids: new Set<string>(),
  replies: [] as Record<string, any>[],
  isNsfwCommunity: false,
  mount: vi.fn(),
  unmount: vi.fn(),
  navigate: vi.fn(),
}));
const loadedPost = testState.post;

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useAccountVote: () => ({}),
  usePublishVote: ({ commentCid, onChallenge }: { commentCid: string; onChallenge: (request: object, publication: object) => Promise<void> }) => {
    // Each hook abandons its most recent vote.
    const latest = React.useRef<{ accountId: string; commentCid: string } | undefined>(undefined);
    return {
      publishVote: () => {
        latest.current = { accountId: testState.account.id, commentCid };
        return onChallenge({ challenges: [] }, { vote: 1, commentCid });
      },
      abandonPublish: async () => testState.abandonVote(latest.current),
    };
  },
  useAccountComments: () => ({ accountComments: [] }),
  useIsAccountComment: ({ comment }: { comment?: Record<string, any> }) => Boolean(comment?.cid && testState.ownCids.has(comment.cid)),
  useComment: ({ commentCid }: { commentCid?: string }) => (commentCid === 'post-cid' ? testState.post : (testState.otherComments[commentCid ?? ''] ?? {})),
  useCommunity: () => ({ title: 'Example' }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children }: { children: React.ReactNode }) => createElement('a', null, children),
  useLocation: () => ({ pathname: `/s/example.bso/comments/${testState.routeCid}`, search: testState.search }),
  useParams: () => ({ communityAddress: 'example.bso', commentCid: testState.routeCid }),
  useNavigate: () => testState.navigate,
}));
vi.mock('../../hooks/use-account-comment', () => ({ default: () => undefined }));
vi.mock('../../hooks/use-replies', () => ({ default: () => testState.replies }));
vi.mock('../../hooks/use-resolved-community-route', () => ({ default: () => ({ communityAddress: 'example.bso' }) }));
vi.mock('../../hooks/use-is-nsfw-community', () => ({ useIsNsfwCommunity: () => testState.isNsfwCommunity }));
vi.mock('../../hooks/use-state-string', () => ({ default: () => '' }));
vi.mock('../../components/error-display', () => ({ default: ({ error }: { error?: Error }) => (error ? createElement('span', null, `error: ${error.message}`) : null) }));
vi.mock('../../components/loading-ellipsis', () => ({ default: () => null }));
vi.mock('../../components/over-18-warning', () => ({ default: () => createElement('div', { 'data-over-18-warning': true }) }));
vi.mock('../../hooks/use-sign-in', () => ({ useRequireSignIn: () => () => true }));
vi.mock('../../components/post', async () => {
  const { default: useUpvote } = await import('../../hooks/use-upvote');
  return {
    default: function PostProbe({ post }: { post: Comment }) {
      const [, upvote] = useUpvote(post);
      return createElement('button', { 'data-upvote': post.cid, onClick: upvote });
    },
  };
});
vi.mock('../../components/reply-form', () => ({ default: () => null }));
vi.mock('../../components/sidebar', () => ({ default: () => null }));
vi.mock('../../components/reply', async () => {
  const { createElement, useEffect, useState } = await import('react');
  return {
    default: function ReplyProbe({ reply }: { reply: Record<string, any> }) {
      const [draft, setDraft] = useState('');
      const id = reply.cid ?? reply.content;
      useEffect(() => {
        testState.mount(id);
        return () => testState.unmount(id);
      }, [id]);
      return createElement('input', {
        'data-reply-id': id,
        value: draft,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDraft(event.target.value),
      });
    },
  };
});

let container: HTMLDivElement;
let root: Root;

const render = async () => {
  await act(async () => root.render(createElement(PostPage)));
};
const getReplyInput = (cid: string) => container.querySelector(`[data-reply-id="${cid}"]`) as HTMLInputElement;
const replyOrder = () => Array.from(container.querySelectorAll('[data-reply-id]')).map((element) => element.getAttribute('data-reply-id'));

describe('Post and reply identity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.post = loadedPost;
    testState.replies = [
      { cid: 'first', timestamp: 1, author: { address: 'writer.bso' } },
      { cid: 'second', timestamp: 2, author: { address: 'writer.bso' } },
    ];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    testState.account.id = 'alice';
    testState.routeCid = 'post-cid';
    testState.otherComments = {};
    testState.search = '';
    useChallengesStore.setState({ challenges: [] });
    vi.restoreAllMocks();
  });

  it.each(['post', 'single comment', 'context'])('keeps cancellation with the original post after navigating between %s pages', async (view) => {
    const vote = async (cid: string) => {
      const routeCid = view === 'post' ? cid : `reply-${cid}`;
      testState.routeCid = routeCid;
      testState.search = view === 'context' ? '?context=1' : '';
      testState.otherComments[cid] = { ...loadedPost, cid };
      if (view !== 'post') testState.otherComments[routeCid] = { ...loadedPost, cid: routeCid, postCid: cid, parentCid: cid };
      await render();
      await act(() => container.querySelector<HTMLButtonElement>(`[data-upvote="${cid}"]`)!.click());
    };

    await vote('first-post');
    await vote('second-post');
    await useChallengesStore.getState().abandonCurrentChallenge();
    expect(testState.abandonVote).toHaveBeenCalledExactlyOnceWith({ accountId: 'alice', commentCid: 'first-post' });
    await useChallengesStore.getState().abandonCurrentChallenge();
    expect(testState.abandonVote).toHaveBeenLastCalledWith({ accountId: 'alice', commentCid: 'second-post' });
  });

  it('keeps a pending vote through post updates and isolates the next account’s vote on the same post', async () => {
    const upvote = () => container.querySelector<HTMLButtonElement>('[data-upvote="post-cid"]')!;
    await render();
    const firstControl = upvote();
    await act(() => firstControl.click());
    testState.post = { ...loadedPost, replyCount: 3 };
    await render();
    expect(upvote()).toBe(firstControl);

    testState.account.id = 'bob';
    await render();
    await act(() => upvote().click());
    await useChallengesStore.getState().abandonCurrentChallenge();
    expect(testState.abandonVote).toHaveBeenCalledExactlyOnceWith({ accountId: 'alice', commentCid: 'post-cid' });
    await useChallengesStore.getState().abandonCurrentChallenge();
    expect(testState.abandonVote).toHaveBeenLastCalledWith({ accountId: 'bob', commentCid: 'post-cid' });
  });

  it('preserves reply drafts and mounted rows when sorting and prepending a published reply', async () => {
    await render();
    expect(replyOrder()).toEqual(['first', 'second']);
    const firstInput = getReplyInput('first');
    const secondInput = getReplyInput('second');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(firstInput, 'Unsent reply');
      firstInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    testState.mount.mockClear();
    testState.unmount.mockClear();

    await act(async () => {
      Array.from(container.querySelectorAll('span'))
        .find((span) => span.textContent === 'best')
        ?.click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll('div'))
        .find((div) => div.textContent === 'new')
        ?.click();
    });
    expect(replyOrder()).toEqual(['second', 'first']);
    expect(getReplyInput('first')).toBe(firstInput);
    expect(getReplyInput('second')).toBe(secondInput);
    expect(firstInput.value).toBe('Unsent reply');
    expect(testState.mount).not.toHaveBeenCalled();
    expect(testState.unmount).not.toHaveBeenCalled();

    testState.replies = [{ cid: 'newest', timestamp: 3, author: { address: 'writer.bso' } }, ...testState.replies];
    await render();

    expect(replyOrder()).toEqual(['newest', 'second', 'first']);
    expect(getReplyInput('first')).toBe(firstInput);
    expect(getReplyInput('second')).toBe(secondInput);
    expect(firstInput.value).toBe('Unsent reply');
    expect(testState.mount).toHaveBeenCalledExactlyOnceWith('newest');
    expect(testState.unmount).not.toHaveBeenCalled();
  });

  it('renders distinct pending replies that share a timestamp before a CID is assigned', async () => {
    testState.replies = [
      { content: 'pending-one', timestamp: 3, state: 'pending', author: { address: 'reader.bso' } },
      { content: 'pending-two', timestamp: 3, state: 'pending', author: { address: 'reader.bso' } },
    ];
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await render();

    expect(replyOrder()).toEqual(['pending-one', 'pending-two']);
    expect(testState.mount).toHaveBeenCalledTimes(2);
    expect(consoleError.mock.calls.flat().join(' ')).not.toMatch(/same key/);

    testState.replies = [{ ...testState.replies[0], cid: 'published-one', state: 'succeeded' }, testState.replies[1]];
    await render();
    expect(replyOrder()).toEqual(['published-one', 'pending-two']);
  });
});

describe('Post failed states', () => {
  const repliesTitle = () => container.querySelector('span')?.textContent;

  beforeEach(() => {
    testState.replies = [];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    testState.post = loadedPost;
    testState.otherComments = {};
    testState.search = '';
    vi.restoreAllMocks();
  });

  it('does not call a post whose update failed to load a failed post', async () => {
    testState.post = { cid: 'post-cid', communityAddress: 'example.bso', timestamp: 1, title: 'Test post', state: 'failed' };
    await render();
    expect(repliesTitle()).toBe('failed');
    expect(container.textContent).not.toContain('post_has_failed');
    expect(container.textContent).not.toContain('downloading_comments');
  });

  it('leaves the line under a failed post to its error, and says failed only without one', async () => {
    const statusLine = () => container.querySelector('[class*="loadingString"]')?.textContent;
    testState.post = {
      cid: 'post-cid',
      communityAddress: 'example.bso',
      timestamp: 1,
      title: 'Test post',
      replyCount: 0,
      state: 'failed',
      error: new Error('Invalid cid'),
    };
    await render();
    expect(statusLine()).toBe('');

    testState.post = { cid: 'post-cid', communityAddress: 'example.bso', timestamp: 1, title: 'Test post', replyCount: 0, state: 'failed' };
    await render();
    expect(statusLine()).toBe('failed');
  });

  it('shows why the post above a single comment or its context failed to load', async () => {
    const reply = { cid: 'post-cid', parentCid: 'parent-cid', postCid: 'op-cid', communityAddress: 'example.bso', timestamp: 1, content: 'A reply' };
    testState.post = reply;
    testState.otherComments = { 'op-cid': { state: 'failed', error: new Error('Invalid signature') } };
    await render();
    expect(container.textContent).toContain('error: Invalid signature');

    testState.search = '?context=1';
    testState.otherComments = { 'op-cid': { state: 'failed' } };
    await render();
    expect(container.textContent).toContain('failed');

    testState.otherComments = { 'op-cid': { cid: 'op-cid', state: 'succeeded', title: 'Loaded post' } };
    await render();
    expect(container.textContent).not.toContain('failed');
  });

  it('says failed when a load error has no message to show', async () => {
    const statusLine = () => container.querySelector('[class*="loadingString"]')?.textContent;
    testState.post = { cid: 'post-cid', communityAddress: 'example.bso', timestamp: 1, title: 'Test post', replyCount: 0, state: 'failed', error: new Error('') };
    await render();
    expect(statusLine()).toBe('failed');

    testState.post = { cid: 'post-cid', parentCid: 'parent-cid', postCid: 'op-cid', communityAddress: 'example.bso', timestamp: 1, content: 'A reply' };
    testState.otherComments = { 'op-cid': { state: 'failed', error: new Error('') } };
    await render();
    expect(container.querySelector('[class*="postLoadFailure"]')?.textContent).toBe('failed');
  });

  it('calls the account post whose publication failed a failed post', async () => {
    testState.post = { cid: undefined, communityAddress: 'example.bso', timestamp: 1, title: 'Test post', state: 'failed', index: 0 };
    await render();
    expect(repliesTitle()).toBe('post_has_failed');
  });
});

describe('Post NSFW gate', () => {
  const hasOver18Warning = () => container.querySelector('[data-over-18-warning]') !== null;
  const setContentOptions = (state: Record<string, boolean>) =>
    act(() => useContentOptionsStore.setState(state as Parameters<typeof useContentOptionsStore.setState>[0]));

  beforeEach(() => {
    testState.isNsfwCommunity = true;
    testState.replies = [];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    testState.isNsfwCommunity = false;
    useContentOptionsStore.setState({ hideNsfwCommunities: true });
    vi.restoreAllMocks();
  });

  it('gates NSFW posts on the hide NSFW communities setting, like the community page', async () => {
    // The warning was accepted once (an older build persisted that), then the setting was turned back on.
    await setContentOptions({ hideNsfwCommunities: true, hasAcceptedWarning: true });
    await render();
    expect(hasOver18Warning()).toBe(true);

    // NSFW communities shown from the settings page without ever pressing continue on a warning.
    await setContentOptions({ hideNsfwCommunities: false, hasAcceptedWarning: false });
    await render();
    expect(hasOver18Warning()).toBe(false);
  });
});

describe('Post pending approval', () => {
  beforeEach(() => {
    testState.replies = [];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    testState.post = loadedPost;
    testState.ownCids = new Set();
    vi.restoreAllMocks();
  });

  it('tells the author that their post waits in the moderation queue', async () => {
    testState.post = { ...loadedPost, pendingApproval: true };
    testState.ownCids = new Set(['post-cid']);
    await render();
    expect(container.textContent).toContain('post_pending_approval_info');
  });

  it('does not call a pending post a moderator opens theirs', async () => {
    testState.post = { ...loadedPost, pendingApproval: true };
    await render();
    expect(container.textContent).not.toContain('post_pending_approval_info');
  });
});
