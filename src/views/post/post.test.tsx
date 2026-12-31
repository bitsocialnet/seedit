// @vitest-environment jsdom

import '../../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostPage from './post';
import useContentOptionsStore from '../../stores/use-content-options-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  post: { cid: 'post-cid', communityAddress: 'example.bso', timestamp: 1, title: 'Test post', replyCount: 2 } as Record<string, any>,
  otherComments: {} as Record<string, Record<string, any>>,
  search: '',
  account: { id: 'alice', author: { address: 'reader.bso' } },
  ownCids: new Set<string>(),
  replies: [] as Record<string, any>[],
  loadMore: undefined as (() => Promise<void>) | undefined,
  isNsfwCommunity: false,
  mount: vi.fn(),
  unmount: vi.fn(),
  navigate: vi.fn(),
}));
const loadedPost = testState.post;

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useValidateComment: ({ comment }: { comment?: Record<string, any> }) => ({ state: comment?.validation ?? 'succeeded' }),
  useAccountComments: () => ({ accountComments: [] }),
  useIsAccountComment: ({ comment }: { comment?: Record<string, any> }) => Boolean(comment?.cid && testState.ownCids.has(comment.cid)),
  useComment: ({ commentCid }: { commentCid?: string }) => (commentCid === 'post-cid' ? testState.post : (testState.otherComments[commentCid ?? ''] ?? {})),
  useCommunity: () => ({ title: 'Example' }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children }: { children: React.ReactNode }) => createElement('a', null, children),
  useLocation: () => ({ pathname: '/s/example.bso/comments/post-cid', search: testState.search }),
  useParams: () => ({ communityAddress: 'example.bso', commentCid: 'post-cid' }),
  useNavigate: () => testState.navigate,
}));
vi.mock('../../hooks/use-account-comment', () => ({ default: () => undefined }));
vi.mock('../../hooks/use-replies', () => ({ default: () => ({ replies: testState.replies, loadMore: testState.loadMore }) }));
vi.mock('../../hooks/use-resolved-community-route', () => ({ default: () => ({ communityAddress: 'example.bso' }) }));
vi.mock('../../hooks/use-is-nsfw-community', () => ({ useIsNsfwCommunity: () => testState.isNsfwCommunity }));
vi.mock('../../hooks/use-state-string', () => ({ default: (comment?: { state?: string }) => (comment?.state === 'pending' ? 'publishing' : '') }));
vi.mock('../../components/error-display', () => ({ default: ({ error }: { error?: Error }) => (error ? createElement('span', null, `error: ${error.message}`) : null) }));
vi.mock('../../components/loading-ellipsis', () => ({ default: ({ string }: { string: string }) => string }));
vi.mock('../../components/over-18-warning', () => ({ default: () => createElement('div', { 'data-over-18-warning': true }) }));
vi.mock('../../components/post', () => ({ default: () => null }));
vi.mock('../../components/reply-form', () => ({ default: () => null }));
vi.mock('../../components/sidebar', () => ({ default: () => null }));
vi.mock('../../components/reply', async () => {
  const { createElement, useEffect, useState } = await import('react');
  const { useIsNewComment } = await import('../../hooks/use-new-comment');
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
        'data-new': useIsNewComment(reply),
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

describe('Post reply identity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.post = loadedPost;
    testState.loadMore = undefined;
    testState.replies = [
      { cid: 'first', timestamp: 1, author: { address: 'writer.bso' } },
      { cid: 'second', timestamp: 2, author: { address: 'writer.bso' } },
    ];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  it('renders only the first window of a large thread and leaves buffered replies behind Load more', async () => {
    testState.replies = Array.from({ length: 240 }, (_, index) => ({ cid: 'reply-' + index, timestamp: 1000 + index, parentCid: 'post-cid', postCid: 'post-cid' }));
    const loadMore = vi.fn(async () => {});
    testState.loadMore = loadMore;

    await render();

    const visible = replyOrder();
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(240);
    expect(visible).toEqual(testState.replies.slice(0, visible.length).map((reply) => reply.cid));
    expect(loadMore).not.toHaveBeenCalled();
    const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent === 'load_more');
    await act(async () => button!.click());
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it.each([2, 60])('keeps state with a pending attempt when deleting an earlier account comment among %i replies', async (count) => {
    const earlier = { index: 0, timestamp: 1, accountId: 'alice', publishAttemptId: 'a', content: 'earlier' };
    const later = { index: 1, timestamp: 2, accountId: 'alice', publishAttemptId: 'b', content: 'later' };
    const published = Array.from({ length: count - 2 }, (_, index) => ({ cid: 'reply-' + index, timestamp: 1000 + index }));
    testState.replies = [earlier, later, ...published];
    await render();
    const removed = getReplyInput('earlier');
    const original = getReplyInput('later');
    await act(async () => original.focus());

    testState.replies = [{ ...later, index: 0 }, ...published];
    await render();
    expect(getReplyInput('later')).toBe(original);
    expect(removed.isConnected).toBe(false);

    testState.replies = [{ ...later, index: 0, publishAttemptId: 'retry' }, ...published];
    await render();
    expect(getReplyInput('later')).not.toBe(original);
  });

  it('preserves an interacted branch outside the visible window across sorts until the reply is removed', async () => {
    const replies = Array.from({ length: 240 }, (_, index) => ({ cid: 'reply-' + index, timestamp: 1000 + index }));
    testState.replies = replies;
    await render();
    const editor = getReplyInput('reply-0');
    await act(async () => {
      editor.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(editor, 'Keep this draft');
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    });

    testState.replies = replies.map((reply) => ({ ...reply, timestamp: 5000 - reply.timestamp }));
    await render();
    expect(getReplyInput('reply-0')).toBe(editor);
    expect(editor.closest('[hidden]')).not.toBeNull();
    expect(getReplyInput('reply-1')).toBeNull();
    expect(getReplyInput('reply-239')).not.toBeNull();
    expect(replyOrder().length).toBeLessThan(30);

    testState.replies = replies;
    await render();
    expect(getReplyInput('reply-0')).toBe(editor);
    expect(editor.closest('[hidden]')).toBeNull();
    expect(editor.value).toBe('Keep this draft');

    testState.replies = replies.slice(1);
    await render();
    expect(editor.isConnected).toBe(false);
  });

  it.each(['scroll', 'new focus', 'pointer', 'keyboard', 'blur'])('restores a windowed editor only when focus was lost to scrolling (%s)', async (action) => {
    const replies = Array.from({ length: 60 }, (_, index) => ({ cid: 'reply-' + index, timestamp: 1000 + index }));
    testState.replies = replies;
    await render();
    const editor = getReplyInput('reply-0');
    await act(async () => editor.focus());
    if (action === 'blur') editor.blur();
    testState.replies = replies.map((reply) => ({ ...reply, timestamp: 5000 - reply.timestamp }));
    await render();
    expect(editor.closest('[hidden]')).not.toBeNull();
    // jsdom does not blur an input when the hidden attribute is set.
    editor.blur();
    if (action === 'new focus') {
      const other = getReplyInput('reply-59');
      await act(async () => other.focus());
      other.blur();
    }
    if (action === 'pointer') document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    if (action === 'keyboard') document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Tab' }));

    testState.replies = replies;
    await render();
    expect(getReplyInput('reply-0')).toBe(editor);
    expect(document.activeElement).toBe(action === 'scroll' ? editor : document.body);
  });

  it.each(['click', 'focus', 'keydown'])('preserves branch identity and windows a growing thread after a %s outside an editor', async (action) => {
    await render();
    const input = getReplyInput('first');
    const row = input.parentElement!;
    await act(async () => {
      if (action === 'focus') {
        row.tabIndex = -1;
        row.focus();
      } else if (action === 'click') {
        row.click();
      } else {
        row.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
      }
    });
    testState.replies = [...testState.replies, ...Array.from({ length: 150 }, (_, index) => ({ cid: 'more-' + index, timestamp: 3 + index }))];
    await render();

    expect(getReplyInput('first')).toBe(input);
    expect(replyOrder().length).toBeLessThan(30);
  });

  it('retains the active reply editor when a short thread grows beyond the windowing threshold', async () => {
    await render();
    const editor = getReplyInput('first');
    await act(async () => {
      editor.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(editor, 'Keep this draft');
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    });
    testState.replies = [...testState.replies, ...Array.from({ length: 150 }, (_, index) => ({ cid: 'more-' + index, timestamp: 3 + index }))];
    await render();
    expect(getReplyInput('first')).toBe(editor);
    expect(document.activeElement).toBe(editor);
    expect(editor.value).toBe('Keep this draft');
    expect(replyOrder().length).toBeLessThan(30);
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

  it('keeps the previous cutoff on quick returns and advances it at the next minute', async () => {
    localStorage.setItem('seedit:highlight-comments:alice', '["enabled"]');
    localStorage.setItem('seedit:comment-visits:alice', '[["post-cid",123,100]]');
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(200_000);
    try {
      const cutoff = () => container.querySelector<HTMLSelectElement>('[aria-label="highlight_comments_since"]')?.value;
      await render();
      expect(cutoff()).toBe('123');
      for (const second of [205, 215, 259]) {
        await act(async () => root.render(null));
        clock.mockReturnValue(second * 1000);
        await render();
        expect(cutoff()).toBe('123');
        expect(localStorage.getItem('seedit:comment-visits:alice')).toBe('[["post-cid",200,123,100]]');
      }
      await act(async () => root.render(null));
      clock.mockReturnValue(260_000);
      await render();
      expect(cutoff()).toBe('200');
      expect(localStorage.getItem('seedit:comment-visits:alice')).toBe('[["post-cid",260,200,123]]');
    } finally {
      clock.mockRestore();
      visible.mockRestore();
      localStorage.clear();
    }
  });

  it('marks another writer’s new reply without highlighting the active account’s own reply', async () => {
    localStorage.setItem('seedit:highlight-comments:alice', '["enabled"]');
    localStorage.setItem('seedit:comment-visits:alice', '[["post-cid",1]]');
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    try {
      testState.replies[0] = { cid: 'first', timestamp: 2, author: { address: 'reader.bso' } };
      await render();
      expect(getReplyInput('first').dataset.new).toBe('false');
      expect(getReplyInput('second').dataset.new).toBe('true');
    } finally {
      visible.mockRestore();
      localStorage.clear();
    }
  });

  it('records a hidden tab only once after it becomes visible and responds to opt-out in another tab', async () => {
    localStorage.setItem('seedit:highlight-comments:alice', '["enabled"]');
    localStorage.setItem('seedit:comment-visits:alice', '[["post-cid",123,100]]');
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      await render();
      expect(container.querySelector('[aria-label="highlight_comments_since"]')).toBeNull();
      expect(localStorage.getItem('seedit:comment-visits:alice')).toBe('[["post-cid",123,100]]');
      visible.mockReturnValue('visible');
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(container.querySelector('[aria-label="highlight_comments_since"]')).not.toBeNull();
      const current = localStorage.getItem('seedit:comment-visits:alice');
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(localStorage.getItem('seedit:comment-visits:alice')).toBe(current);
      await act(async () => {
        localStorage.clear();
        window.dispatchEvent(new StorageEvent('storage'));
      });
      expect(container.querySelector('[aria-label="highlight_comments_since"]')).toBeNull();
    } finally {
      visible.mockRestore();
      localStorage.clear();
    }
  });

  it.each(['closed', 'hidden'])('skips a queued visit if the page is %s before the lock arrives', async (state) => {
    localStorage.setItem('seedit:highlight-comments:alice', '["enabled"]');
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const original = Object.getOwnPropertyDescriptor(navigator, 'locks');
    const pending: (() => void)[] = [];
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (_key: string, work: () => void) =>
          new Promise<void>((resolve) => {
            pending.push(() => {
              work();
              resolve();
            });
          }),
      },
    });
    try {
      await render();
      expect(pending).toHaveLength(1);
      if (state === 'closed') await act(async () => root.render(null));
      else visible.mockReturnValue('hidden');
      await act(async () => pending.shift()!());
      expect(localStorage.getItem('seedit:comment-visits:alice')).toBeNull();
      if (state === 'hidden') {
        visible.mockReturnValue('visible');
        await act(async () => {
          document.dispatchEvent(new Event('visibilitychange'));
          pending.shift()!();
        });
        expect(JSON.parse(localStorage.getItem('seedit:comment-visits:alice')!)).toEqual([['post-cid', expect.any(Number)]]);
      }
    } finally {
      if (original) Object.defineProperty(navigator, 'locks', original);
      else Reflect.deleteProperty(navigator, 'locks');
      visible.mockRestore();
      localStorage.clear();
    }
  });

  it('does not record a partial thread or any visits while the setting is off', async () => {
    await render();
    expect(localStorage.getItem('seedit:comment-visits:alice')).toBeNull();
    localStorage.setItem('seedit:highlight-comments:alice', '["enabled"]');
    try {
      testState.post = { ...loadedPost, parentCid: 'parent', postCid: 'thread' };
      await render();
      expect(localStorage.getItem('seedit:comment-visits:alice')).toBeNull();
    } finally {
      localStorage.clear();
    }
  });

  it('keeps a failed reply available for retry without counting it as a comment', async () => {
    testState.post = { ...loadedPost, replyCount: 0 };
    testState.replies = [{ content: 'unsent', timestamp: 3, index: 0, state: 'failed', publishingState: 'failed' }];
    await render();
    expect(container.textContent).toContain('no_comments');
    expect(replyOrder()).toEqual(['unsent']);
  });

  it('lets the reader load buffered replies without showing a stale empty count', async () => {
    testState.post = { ...loadedPost, replyCount: 0 };
    const loadMore = vi.fn(async () => {});
    testState.loadMore = loadMore;
    await render();
    expect(container.textContent).not.toContain('no_comments');
    const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent === 'load_more');
    expect(loadMore).not.toHaveBeenCalled();
    await act(async () => button!.click());
    expect(loadMore).toHaveBeenCalledOnce();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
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
  const repliesTitle = () => container.querySelector('[class*="repliesTitle"] > span')?.textContent;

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

  it('distinguishes classic thread titles even when their first 40 characters match', async () => {
    const prefix = 'Community meeting minutes and decisions from ';
    testState.post = { ...loadedPost, title: prefix + 'March' };
    await render();
    expect(document.title).toBe(prefix + 'March : Example');
    testState.post = { ...loadedPost, title: prefix + 'April' };
    await render();
    expect(document.title).toBe(prefix + 'April : Example');
  });

  it('keeps a short, readable excerpt for untitled posts without cutting a Unicode character in half', async () => {
    const prefix = 'a'.repeat(39);
    testState.post = { ...loadedPost, title: '  ', content: prefix + '🐈 extra content' };
    await render();
    expect(document.title).toBe(prefix + '🐈 : Example');
  });

  it.each(['removed', 'deleted'])('never uses the body of a %s post as a browser title', async (flag) => {
    testState.post = { ...loadedPost, title: undefined, content: 'hidden body', [flag]: true };
    await render();
    expect(document.title).toBe('Example');
  });

  it('does not call a post whose update failed to load a failed post', async () => {
    testState.post = { cid: 'post-cid', communityAddress: 'example.bso', timestamp: 1, title: 'Test post', state: 'failed' };
    await render();
    expect(repliesTitle()).toBe('failed');
    expect(container.textContent).not.toContain('post_has_failed');
    expect(container.textContent).not.toContain('downloading_comments');
  });

  it('gives pending publication progress its own status line', async () => {
    testState.post = { communityAddress: 'example.bso', timestamp: 1, title: 'Posting', state: 'pending' };
    await render();
    expect(container.querySelector('[role="status"]')?.textContent).toContain('publishing');
    const status = container.querySelector('[role="status"]')!;
    const replyArea = container.querySelector('[class*="replyArea"]')!;
    expect(status.compareDocumentPosition(replyArea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('moves a permalink up the requested number of replies and keeps the target visible when a page is missing', async () => {
    const reply = { cid: 'post-cid', communityAddress: 'example.bso', parentCid: 'first', postCid: 'op-cid', timestamp: 1 };
    const first = { ...reply, cid: 'first', parentCid: 'second', replies: { pages: { topAll: { comments: [reply] } } }, replyCount: 1 };
    const second = { ...first, cid: 'second', parentCid: 'op-cid', replies: { pages: { topAll: { comments: [first] } } } };
    testState.post = reply;
    testState.otherComments = { first, second, 'op-cid': { ...loadedPost, cid: 'op-cid', replies: { pages: { topAll: { comments: [second] } } } } };
    for (const [context, expected] of [
      ['1', 'first'],
      ['2', 'second'],
      ['300', 'second'],
      ['0', 'post-cid'],
      ['-1', 'post-cid'],
      ['2.1', 'post-cid'],
    ]) {
      testState.search = '?context=' + context;
      await render();
      expect(replyOrder()).toEqual([expected]);
    }

    testState.search = '?context=2';
    testState.otherComments['op-cid'].validation = 'failed';
    await render();
    expect(replyOrder()).toEqual(['post-cid']);
    testState.otherComments = { 'op-cid': { ...loadedPost, cid: 'op-cid' } };
    await render();
    expect(replyOrder()).toEqual(['post-cid']);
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

  it.each(['unconfirmed', 'failed', 'succeeded'])('does not claim rejection or show a spinner for %s without a recorded failure', async (state) => {
    testState.post = { cid: undefined, communityAddress: 'example.bso', timestamp: 1, title: 'Test post', state, index: 0 };
    await render();
    expect(repliesTitle()).toBe('comments');
    expect(container.querySelector('[class*="loadingString"]')?.textContent).toBe('');
  });

  it('calls the account post whose publication failed a failed post', async () => {
    testState.post = { cid: undefined, communityAddress: 'example.bso', timestamp: 1, title: 'Test post', state: 'failed', publishingState: 'failed', index: 0 };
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
    expect(document.title).toBe('Seedit');

    // NSFW communities shown from the settings page without ever pressing continue on a warning.
    await setContentOptions({ hideNsfwCommunities: false, hasAcceptedWarning: false });
    await render();
    expect(hasOver18Warning()).toBe(false);
    expect(document.title).toBe('Test post : Example');
  });
});

describe('Post publication and approval', () => {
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

  it('distinguishes a local cancellation save from sending the post or downloading replies', async () => {
    const draft = { ...loadedPost, cid: undefined, replyCount: undefined, index: 0, state: 'pending' };
    testState.post = draft;
    await render();
    expect(container.textContent).toContain('post_is_pending');
    testState.post = { ...draft, publishingState: 'cancellation-pending' };
    await render();
    expect(container.textContent).toContain('comments');
    expect(container.textContent).not.toContain('post_is_pending');
    testState.post = { ...draft, state: 'unconfirmed' };
    await render();
    expect(container.textContent).not.toContain('post_is_pending');
    expect(container.textContent).not.toContain('post_has_failed');
    testState.post = { ...loadedPost, state: 'succeeded', replyCount: undefined };
    await render();
    expect(container.textContent).toContain('downloading_comments');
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
