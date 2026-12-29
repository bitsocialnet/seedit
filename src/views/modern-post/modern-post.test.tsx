// @vitest-environment jsdom

import '../../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModernPost from './modern-post';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

type TestComment = Record<string, any>;

const testState = vi.hoisted(() => ({
  page: {} as Record<string, any>,
  comments: {} as Record<string, Record<string, any>>,
  replies: [] as Record<string, any>[],
  loadMore: undefined as (() => Promise<void>) | undefined,
  account: { id: 'alice', author: { address: 'reader.bso' } },
  ownCids: new Set<string>(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useValidateComment: ({ comment }: { comment?: TestComment }) => ({ state: comment?.validation ?? 'succeeded' }),
  useIsAccountComment: ({ comment }: { comment?: TestComment }) => Boolean(comment?.cid && testState.ownCids.has(comment.cid)),
  useComment: ({ commentCid }: { commentCid?: string }) => (commentCid && testState.comments[commentCid]) || {},
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => createElement('a', { href: to }, children),
}));
vi.mock('../../hooks/use-post-page', () => ({ default: () => testState.page }));
vi.mock('../../hooks/use-sorted-replies', () => ({ default: () => ({ replies: testState.replies, loadMore: testState.loadMore }) }));
vi.mock('../../hooks/use-state-string', () => ({ default: () => '' }));
vi.mock('../../components/error-display', () => ({ default: () => null }));
vi.mock('../../components/over-18-warning', () => ({ default: () => createElement('div', { 'data-over-18': true }) }));
vi.mock('../../components/modern-community-about', () => ({ default: () => null }));
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  modernStyles: {},
}));
vi.mock('../../components/modern-reply-form', () => ({
  default: ({ cid }: { cid: string }) => createElement('form', { 'data-reply-form': cid }),
}));
vi.mock('../../components/modern-comment', () => ({
  default: ({ reply, highlightCid, canReply, canVote }: { reply: TestComment; highlightCid?: string; canReply: boolean; canVote: boolean }) =>
    createElement('div', { 'data-comment': reply.cid, 'data-highlight': highlightCid ?? '', 'data-can-reply': String(canReply), 'data-can-vote': String(canVote) }),
}));
vi.mock('./modern-post-detail', () => ({
  default: ({ post }: { post: TestComment }) => createElement('article', { 'data-post': post.cid }),
}));

const post = (fields: TestComment = {}): TestComment => ({ cid: 'post-cid', communityAddress: 'example.bso', timestamp: 1, title: 'A post', replyCount: 2, ...fields });

let container: HTMLDivElement;
let root: Root;

const render = async () => {
  await act(async () => root.render(createElement(ModernPost)));
};
const comments = () =>
  Array.from(container.querySelectorAll('[data-comment]')).map((element) => ({
    cid: element.getAttribute('data-comment'),
    highlight: element.getAttribute('data-highlight'),
    canReply: element.getAttribute('data-can-reply'),
    canVote: element.getAttribute('data-can-vote'),
  }));

describe('ModernPost', () => {
  beforeEach(() => {
    testState.page = { post: post(), community: { roles: {} }, communityAddress: 'example.bso', replyContextDepth: 0, isNsfwGated: false, shouldShowError: false };
    testState.comments = {};
    testState.loadMore = undefined;
    testState.ownCids = new Set();
    testState.replies = [
      { cid: 'first', postCid: 'post-cid', parentCid: 'post-cid' },
      { cid: 'second', postCid: 'post-cid', parentCid: 'post-cid' },
    ];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  it('renders only the first window of a large thread and leaves buffered replies behind Load more', async () => {
    testState.replies = Array.from({ length: 240 }, (_, index) => ({ cid: 'reply-' + index, timestamp: 1000 + index, parentCid: 'post-cid', postCid: 'post-cid' }));
    const loadMore = vi.fn(async () => {});
    testState.loadMore = loadMore;

    await render();

    const visible = comments().map(({ cid }) => cid);
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(240);
    expect(visible).toEqual(testState.replies.slice(0, visible.length).map((reply) => reply.cid));
    expect(loadMore).not.toHaveBeenCalled();
    const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent === 'load_more');
    await act(async () => button!.click());
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it('lets an opted-in reader compare a full thread with earlier visits without recording rerenders', async () => {
    localStorage.setItem('seedit:highlight-comments:alice', '["enabled"]');
    localStorage.setItem('seedit:comment-visits:alice', '[["post-cid",123,100]]');
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    try {
      await render();
      const picker = container.querySelector<HTMLSelectElement>('[aria-label="highlight_comments_since"]');
      expect(picker?.value).toBe('123');
      expect(Array.from(picker!.options, (item) => item.value)).toEqual(['123', '100', '']);
      await act(async () => {
        picker!.value = '100';
        picker!.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await render();
      expect(picker?.value).toBe('100');
      expect(JSON.parse(localStorage.getItem('seedit:comment-visits:alice')!)).toEqual([['post-cid', expect.any(Number), 123, 100]]);
    } finally {
      visible.mockRestore();
      localStorage.clear();
    }
  });

  it('does not record a partial thread or any visits while the setting is off', async () => {
    await render();
    expect(localStorage.getItem('seedit:comment-visits:alice')).toBeNull();
    localStorage.setItem('seedit:highlight-comments:alice', '["enabled"]');
    try {
      testState.page.post = post({ parentCid: 'parent', postCid: 'thread' });
      await render();
      expect(localStorage.getItem('seedit:comment-visits:alice')).toBeNull();
    } finally {
      localStorage.clear();
    }
  });

  it('keeps a failed reply available for retry without counting it as a comment', async () => {
    testState.page.post = post({ replyCount: 0 });
    testState.replies = [{ content: 'unsent', timestamp: 3, index: 0, state: 'failed', publishingState: 'failed' }];
    await render();
    expect(container.textContent).toContain('no_comments');
    expect(container.querySelectorAll('[data-can-reply]')).toHaveLength(1);
  });

  it('lets the reader load buffered replies without showing a stale empty count', async () => {
    testState.page.post = post({ replyCount: 0 });
    const loadMore = vi.fn(async () => {});
    testState.loadMore = loadMore;
    await render();
    expect(container.textContent).not.toContain('no_comments');
    const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent === 'load_more');
    expect(loadMore).not.toHaveBeenCalled();
    await act(async () => button!.click());
    expect(loadMore).toHaveBeenCalledOnce();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('shows progress for sending or fetching replies, not for saving a cancellation', async () => {
    testState.replies = [];
    const draft = { cid: undefined, replyCount: undefined, index: 0, state: 'pending' };
    const status = () => container.querySelector('[role="status"]');
    testState.page.post = post(draft);
    await render();
    expect(status()?.textContent).toContain('post_is_pending');
    testState.page.post = post({ ...draft, publishingState: 'cancellation-pending' });
    await render();
    expect(status()).toBeNull();
    testState.page.post = post({ ...draft, state: 'unconfirmed' });
    await render();
    expect(status()).toBeNull();
    expect(container.textContent).not.toContain('post_has_failed');
    testState.page.post = post({ state: 'succeeded', replyCount: undefined });
    await render();
    expect(status()?.textContent).toContain('downloading_comments');
  });

  it('shows an open post with a comment form and replyable comments', async () => {
    await render();

    expect(container.querySelector('[data-post]')?.getAttribute('data-post')).toBe('post-cid');
    expect(container.querySelector('[data-reply-form]')?.getAttribute('data-reply-form')).toBe('post-cid');
    expect(container.textContent).toContain('all_comments');
    expect(comments()).toEqual([
      { cid: 'first', highlight: '', canReply: 'true', canVote: 'true' },
      { cid: 'second', highlight: '', canReply: 'true', canVote: 'true' },
    ]);
  });

  it('closes a locked post to new comments and votes and says so', async () => {
    testState.page.post = post({ locked: true });
    await render();

    expect(container.querySelector('[data-reply-form]')).toBeNull();
    expect(container.textContent).toContain('post_locked_info');
    expect(comments().every((comment) => comment.canReply === 'false' && comment.canVote === 'false')).toBe(true);
  });

  it('lets a moderator reply on a locked post, without votes', async () => {
    testState.page.post = post({ locked: true });
    testState.page.community = { roles: { 'reader.bso': { role: 'moderator' } } };
    await render();

    expect(container.querySelector('[data-reply-form]')).not.toBeNull();
    expect(container.textContent).not.toContain('post_locked_info');
    expect(comments().every((comment) => comment.canReply === 'true' && comment.canVote === 'false')).toBe(true);
  });

  it('tells the author that their post waits in the moderation queue', async () => {
    testState.page.post = post({ pendingApproval: true });
    testState.ownCids = new Set(['post-cid']);
    await render();
    expect(container.textContent).toContain('post_pending_approval_info');
  });

  it('does not call a pending post a moderator opens theirs', async () => {
    testState.page.post = post({ pendingApproval: true });
    await render();
    expect(container.textContent).not.toContain('post_pending_approval_info');
  });

  it('tells the author that their linked comment waits in the moderation queue', async () => {
    testState.comments['post-cid'] = post();
    testState.ownCids = new Set(['reply-cid']);
    testState.page.post = { cid: 'reply-cid', communityAddress: 'example.bso', timestamp: 2, postCid: 'post-cid', parentCid: 'first', pendingApproval: true };
    await render();

    expect(container.textContent).toContain('comment_pending_approval_info');
    expect(container.textContent).not.toContain('post_pending_approval_info');
  });

  it('shows a linked reply as its own thread under the post, highlighted', async () => {
    testState.comments['post-cid'] = post();
    testState.page.post = { cid: 'reply-cid', communityAddress: 'example.bso', timestamp: 2, postCid: 'post-cid', parentCid: 'first' };
    await render();

    expect(container.querySelector('[data-post]')?.getAttribute('data-post')).toBe('post-cid');
    expect(container.textContent).toContain('single_comment_notice');
    expect(container.querySelector('a')?.getAttribute('href')).toContain('/comments/post-cid');
    expect(comments()).toEqual([{ cid: 'reply-cid', highlight: 'reply-cid', canReply: 'true', canVote: 'true' }]);
  });

  it('shows a context link from the reply’s top-level ancestor', async () => {
    const reply = { cid: 'reply-cid', communityAddress: 'example.bso', timestamp: 2, postCid: 'post-cid', parentCid: 'first', replyCount: 0 };
    const first = {
      cid: 'first',
      communityAddress: 'example.bso',
      timestamp: 1,
      postCid: 'post-cid',
      parentCid: 'post-cid',
      replyCount: 1,
      replies: { pages: { topAll: { comments: [reply] } } },
    };
    testState.comments['post-cid'] = post({ replies: { pages: { topAll: { comments: [first] } } } });
    testState.comments.first = first;
    testState.page.post = reply;
    testState.page.replyContextDepth = 3;
    await render();

    expect(comments()).toEqual([{ cid: 'first', highlight: 'reply-cid', canReply: 'true', canVote: 'true' }]);
  });

  it('uses the immediate parent for context=1 even when multiple ancestors are cached under a different sort', async () => {
    const reply = { cid: 'reply-cid', communityAddress: 'example.bso', timestamp: 3, postCid: 'post-cid', parentCid: 'first' };
    const first = { ...reply, cid: 'first', parentCid: 'second', replies: { pages: { best: { comments: [reply] } } } };
    const second = { ...first, cid: 'second', parentCid: 'post-cid', replies: { pages: { best: { comments: [first] } } } };
    testState.comments['post-cid'] = post({ replies: { pages: { best: { comments: [second] } } } });
    testState.comments.first = first;
    testState.comments.second = second;
    testState.page.post = reply;
    testState.page.replyContextDepth = 1;
    await render();
    expect(comments().map(({ cid }) => cid)).toEqual(['first']);

    testState.page.replyContextDepth = 2;
    await render();
    expect(comments().map(({ cid }) => cid)).toEqual(['second']);

    for (const validation of ['initializing', 'failed']) {
      testState.comments['post-cid'] = { ...testState.comments['post-cid'], validation };
      testState.page.post = { ...reply };
      await render();
      expect(comments().map(({ cid }) => cid)).toEqual(['reply-cid']);
    }
  });

  it('shows the over-18 warning instead of a gated post', async () => {
    testState.page.isNsfwGated = true;
    await render();

    expect(container.querySelector('[data-over-18]')).not.toBeNull();
    expect(container.querySelector('[data-post]')).toBeNull();
  });
});
