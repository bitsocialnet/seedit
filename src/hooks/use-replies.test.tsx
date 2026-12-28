// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import useReplies from './use-replies';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  accountComments: [] as Comment[],
  streamAccount: [] as Comment[],
  accountParent: undefined as string | undefined,
  loaded: [] as Comment[],
  buffered: [] as Comment[],
  updated: [] as Comment[],
  options: undefined as unknown,
  loadMore: vi.fn(async () => {}),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccountComments: ({ parentCid }: { parentCid: string }) => {
    testState.accountParent = parentCid;
    return { accountComments: testState.accountComments };
  },
  useReplies: (options: { accountComments?: { newerThan?: number } }) => {
    testState.options = options;
    return {
      replies: !testState.streamAccount.length || options.accountComments?.newerThan === 0 ? testState.loaded : [...testState.loaded, ...testState.streamAccount],
      bufferedReplies: testState.buffered,
      updatedReplies: testState.updated,
      hasMore: false,
      loadMore: testState.loadMore,
    };
  },
}));

let container: HTMLDivElement;
let root: Root;
let hookResult: ReturnType<typeof useReplies>;

const HookHarness = ({ comment, accountOnly }: { comment: Comment; accountOnly?: boolean }) => {
  hookResult = useReplies(comment, { accountOnly });
  return null;
};

const pages = { best: { comments: [{ cid: 'published-1' }, { cid: 'published-2' }] } };

describe('useReplies', () => {
  beforeEach(() => {
    testState.accountComments = [];
    testState.streamAccount = [];
    testState.loaded = pages.best.comments;
    testState.buffered = [];
    testState.updated = [];
    testState.loadMore.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('puts the newest unpublished account replies before the published page', async () => {
    testState.accountComments = [{ cid: 'published-1' }, { cid: 'pending-1' }, { cid: 'pending-2' }];

    await act(() => root.render(createElement(HookHarness, { comment: { cid: 'parent', replies: { pages } } })));

    expect(hookResult.replies.map((reply) => reply.cid)).toEqual(['pending-2', 'pending-1', 'published-1', 'published-2']);
  });

  it('only reads the account’s replies to an inbox parent without requesting a public thread', async () => {
    testState.accountComments = [{ cid: 'mine' }, { index: 2, state: 'pending' }];
    testState.buffered = [{ cid: 'another' }];
    await act(() => root.render(createElement(HookHarness, { comment: { cid: 'notification' }, accountOnly: true })));
    expect(testState.accountParent).toBe('notification');
    expect(testState.options).toEqual({ comment: undefined, accountComments: { newerThan: 0 }, onlyIfCached: true });
    expect(hookResult.replies).toEqual([{ index: 2, state: 'pending' }, { cid: 'mine' }]);
    expect(hookResult.loadMore).toBeUndefined();
  });

  it('reads preloaded replies and buffered arrivals without starting background page requests', async () => {
    const comment = { cid: 'parent', replies: { pages } };
    testState.buffered = [{ cid: 'arrival' }];
    await act(() => root.render(createElement(HookHarness, { comment })));
    expect(testState.options).toMatchObject({ onlyIfCached: true });
    expect(hookResult.replies).toEqual(pages.best.comments);
    await hookResult.loadMore?.();
    expect(testState.loadMore).toHaveBeenCalledOnce();
    testState.loadMore.mockClear();
  });

  it('uses the account store as the only source of unpublished replies when a submission fails', async () => {
    testState.streamAccount = [{ index: 4, state: 'publishing' }];
    testState.accountComments = [
      { index: 4, state: 'failed' },
      { index: 5, state: 'publishing' },
    ];
    await act(() => root.render(createElement(HookHarness, { comment: { cid: 'parent' } })));
    expect(hookResult.replies).toEqual([{ index: 5, state: 'publishing' }, { index: 4, state: 'failed' }, ...pages.best.comments]);
    testState.accountComments = [
      { index: 4, state: 'failed' },
      { index: 5, cid: 'published-2', state: 'succeeded' },
    ];
    await act(() => root.render(createElement(HookHarness, { comment: { cid: 'parent' } })));
    expect(hookResult.replies).toEqual([{ index: 4, state: 'failed' }, ...pages.best.comments]);
  });

  it('keeps the same replies array while the comment object changes but its reply pages do not', async () => {
    await act(() => root.render(createElement(HookHarness, { comment: { cid: 'parent', upvoteCount: 1, replies: { pages } } })));
    const firstResult = hookResult.replies;

    await act(() => root.render(createElement(HookHarness, { comment: { cid: 'parent', upvoteCount: 2, replies: { pages } } })));
    expect(hookResult.replies).toBe(firstResult);

    const updatedPages = { best: { comments: [...pages.best.comments, { cid: 'published-3' }] } };
    testState.loaded = updatedPages.best.comments;
    await act(() => root.render(createElement(HookHarness, { comment: { cid: 'parent', upvoteCount: 2, replies: { pages: updatedPages } } })));
    expect(hookResult.replies.map((reply) => reply.cid)).toEqual(['published-1', 'published-2', 'published-3']);
  });

  it('shows a notification reply once before and after the parent page arrives, without overriding streamPage', async () => {
    const comment = { cid: 'parent', depth: 1 };
    const inbox = { cid: 'from-inbox', parentCid: 'parent', updatedAt: 1 };
    testState.loaded = [];
    await act(() => root.render(createElement(HookHarness, { comment })));
    expect(testState.options).toEqual({ comment, accountComments: { newerThan: 0 }, onlyIfCached: true });
    expect(hookResult.replies).toEqual([]);
    testState.loaded = [inbox];
    await act(() => root.render(createElement(HookHarness, { comment })));
    expect(hookResult.replies).toEqual([inbox]);
    const refreshed = { ...inbox, updatedAt: 2, content: 'confirmed' };
    testState.updated = [refreshed];
    testState.accountComments = [inbox];
    const replies = { pages: { best: { comments: [refreshed] } } };
    await act(() => root.render(createElement(HookHarness, { comment: { ...comment, replies } })));
    expect(hookResult.replies).toEqual([refreshed]);
    expect(hookResult.loadMore).toBeUndefined();
  });

  it('keeps new buffered replies behind a load action on a populated list', async () => {
    const comment = { cid: 'parent' };
    testState.buffered = [{ cid: 'late' }];
    await act(() => root.render(createElement(HookHarness, { comment })));
    expect(hookResult.replies).toEqual(pages.best.comments);
    expect(testState.loadMore).not.toHaveBeenCalled();
    await hookResult.loadMore?.();
    expect(testState.loadMore).toHaveBeenCalledOnce();
  });
});
