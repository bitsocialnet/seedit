// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import useFailedCommentRetryStore from '../stores/use-failed-comment-retry-store';
import useFailedCommentActions, { getFailedCommentRetryOptions } from './use-failed-comment-actions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  calls: [] as string[],
  deleteComment: vi.fn(),
  navigate: vi.fn(),
  pathname: '/s/a.bso/comments/post',
  publishOptions: undefined as Record<string, any> | undefined,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  deleteComment: (index: number) => {
    testState.calls.push(`delete ${index}`);
    return testState.deleteComment(index);
  },
}));
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: testState.pathname }),
  useNavigate: () => testState.navigate,
}));
vi.mock('./use-publish-comment-with-challenge-abandon', () => ({
  default: (options: Record<string, any>) => ({
    publishComment: async () => {
      testState.publishOptions = options;
      testState.calls.push('publish');
      // the new attempt is stored at the end of the account's comments
      options.onPendingComment?.(7);
    },
  }),
}));

const failedReply = {
  index: 3,
  accountId: 'account',
  state: 'failed',
  publishingState: 'failed',
  timestamp: 100,
  error: new Error('no reply'),
  communityAddress: 'a.bso',
  parentCid: 'parent',
  postCid: 'post',
  content: 'my reply',
  author: { address: 'me.bso', shortAddress: 'me.bso', displayName: 'me' },
} as unknown as Comment;

let actions: ReturnType<typeof useFailedCommentActions>;
const Harness = ({ comment }: { comment: Comment }) => {
  actions = useFailedCommentActions(comment);
  return null;
};

let container: HTMLDivElement;
let root: Root;

describe('useFailedCommentActions', () => {
  beforeEach(() => {
    testState.calls = [];
    testState.deleteComment.mockReset().mockResolvedValue(undefined);
    testState.navigate.mockReset();
    testState.pathname = '/s/a.bso/comments/post';
    testState.publishOptions = undefined;
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('publishes the failed comment again, without what the account recorded about the failure', () => {
    const options = getFailedCommentRetryOptions(failedReply) as Record<string, any>;
    expect(options).toEqual({
      communityAddress: 'a.bso',
      parentCid: 'parent',
      postCid: 'post',
      content: 'my reply',
      author: { address: 'me.bso', displayName: 'me' },
    });
    expect(getFailedCommentRetryOptions({ ...failedReply, state: 'succeeded' } as Comment)).toBeUndefined();
  });

  it('retries by removing the failed copy, then publishing it again', async () => {
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));
    expect(actions.canRetry).toBe(true);

    await act(async () => actions.retry());
    expect(testState.calls).toEqual(['delete 3', 'publish']);
    expect(testState.publishOptions).toMatchObject({ content: 'my reply', parentCid: 'parent' });
    expect(testState.publishOptions).not.toHaveProperty('index');
    expect(testState.publishOptions).not.toHaveProperty('state');
    // a reply shows in its thread, so nothing moves
    expect(testState.navigate).not.toHaveBeenCalled();
  });

  it("follows a retried post from its own page to the new attempt's page", async () => {
    testState.pathname = '/profile/3';
    const failedPost = { ...failedReply, parentCid: undefined, postCid: undefined, title: 'my post' } as unknown as Comment;
    await act(async () => root.render(createElement(Harness, { comment: failedPost })));

    await act(async () => actions.retry());
    expect(testState.navigate).toHaveBeenCalledWith('/profile/7', { replace: true });
  });

  it('abandons by removing the failed copy', async () => {
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));

    await act(async () => actions.abandon());
    expect(testState.calls).toEqual(['delete 3']);
  });

  it("marks the retry while it runs, so the post's page does not take the gap for an abandonment", async () => {
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));
    let retryingDuringPublish: number | null = null;
    testState.deleteComment.mockImplementation(async () => {
      retryingDuringPublish = useFailedCommentRetryStore.getState().retryingAccountCommentIndex;
    });

    await act(async () => actions.retry());
    expect(retryingDuringPublish).toBe(3);
    expect(useFailedCommentRetryStore.getState().retryingAccountCommentIndex).toBeNull();
  });

  it('offers nothing for a comment that did not fail', async () => {
    await act(async () => root.render(createElement(Harness, { comment: { ...failedReply, state: 'pending' } as Comment })));
    expect(actions.canAbandon).toBe(false);
    expect(actions.canRetry).toBe(false);
    await act(async () => actions.abandon());
    expect(testState.calls).toEqual([]);
  });
});
