// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import useFailedCommentRetryStore from '../stores/use-failed-comment-retry-store';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import useFailedCommentActions, { getFailedCommentRetryOptions } from './use-failed-comment-actions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  rows: [] as Comment[],
  beforeSave: vi.fn(),
  calls: [] as string[],
  deleteComment: vi.fn(),
  navigate: vi.fn(),
  pathname: '/s/a.bso/comments/post',
  publishError: undefined as Error | undefined,
  publishOptions: undefined as Record<string, any> | undefined,
  signedIn: true,
}));
const alertMock = vi.fn();
vi.stubGlobal('alert', alertMock);

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({
  default: { getState: () => ({ activeAccountId: 'account', accountsComments: { account: testState.rows } }) },
}));

const removeRow = (index: number) => {
  testState.rows.splice(index, 1);
  testState.rows = testState.rows.map((row, i) => ({ ...row, index: i }));
};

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
// the real check reads the account; signed out, it opens sign-up and refuses
vi.mock('./use-sign-in', () => ({
  useRequireSignIn: () => () => {
    if (testState.signedIn) return true;
    useSignInModalStore.getState().open('signup');
    return false;
  },
}));
vi.mock('./use-publish-comment-with-challenge-abandon', () => ({
  default: (options: Record<string, any>) => ({
    publishComment: async () => {
      testState.publishOptions = options;
      testState.calls.push('publish');
      // the store validates the options before it adds the new attempt
      if (testState.publishError) throw testState.publishError;
      // the new attempt is stored at the end of the account's comments
      await testState.beforeSave();
      const pending = { accountId: 'account', index: testState.rows.length, author: {}, timestamp: 200, content: options.content };
      options.onPendingComment?.(pending.index, pending);
      testState.rows.push(pending);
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
    testState.rows = Array.from({ length: 7 }, (_, index) => (index === 3 ? failedReply : { index, accountId: 'account', timestamp: index, author: {} }));
    testState.beforeSave.mockReset();
    testState.deleteComment.mockReset().mockImplementation(async (index: number) => removeRow(index));
    testState.navigate.mockReset();
    testState.pathname = '/s/a.bso/comments/post';
    testState.publishError = undefined;
    testState.publishOptions = undefined;
    testState.signedIn = true;
    useSignInModalStore.getState().close();
    alertMock.mockReset();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    window.history.replaceState(null, '', '/');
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

  it('retries by publishing the failed comment again, then removing the failed copy', async () => {
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));
    expect(actions.canRetry).toBe(true);

    await act(async () => actions.retry());
    expect(testState.calls).toEqual(['publish', 'delete 3']);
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
    // stored at 7, then moved down to 6 when the failed copy at 3 was removed
    expect(testState.navigate).toHaveBeenCalledWith('/profile/6', { replace: true });
  });

  it('follows the failed row and its replacement when challenges are cancelled during both writes', async () => {
    testState.pathname = '/profile/3';
    const unrelated = { ...failedReply, index: 4, author: { ...failedReply.author } };
    testState.rows[4] = unrelated;
    testState.beforeSave.mockImplementation(() => removeRow(0));
    testState.deleteComment.mockImplementation(async (index: number) => {
      removeRow(index);
      removeRow(0);
    });
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));

    await act(async () => actions.retry());
    expect(testState.deleteComment).toHaveBeenCalledExactlyOnceWith(2);
    expect(testState.rows[1].author).toBe(unrelated.author);
    expect(testState.navigate).toHaveBeenCalledWith('/profile/4', { replace: true });
  });

  it('follows a retry that advances its publishing state while the deletion is being saved', async () => {
    testState.pathname = '/profile/3';
    testState.deleteComment.mockImplementation(async (index: number) => {
      removeRow(index);
      testState.rows[6] = { ...testState.rows[6], publishingState: 'waiting-challenge-verification' };
    });
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));

    await act(async () => actions.retry());
    expect(testState.navigate).toHaveBeenCalledWith('/profile/6', { replace: true });
  });

  it('does not remove a replacement row when the failed copy has already gone', async () => {
    testState.beforeSave.mockImplementation(() => removeRow(3));
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));

    await act(async () => actions.retry());
    expect(testState.deleteComment).not.toHaveBeenCalled();
  });

  it('prevents remounting the retry button from submitting the same row twice', async () => {
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));
    const pending = Promise.withResolvers<void>();
    testState.beforeSave.mockReturnValueOnce(pending.promise);
    let first!: Promise<void>;
    await act(async () => {
      first = actions.retry();
    });
    await act(async () => root.render(createElement(Harness, { key: 'again', comment: failedReply })));
    const busy = actions.isBusy;
    await act(async () => actions.retry());
    pending.resolve();
    await act(async () => first);
    expect(busy).toBe(true);
    expect(testState.calls).toEqual(['publish', 'delete 3']);
  });

  it('finishes the retry without navigating away from a page the user has since opened', async () => {
    testState.pathname = '/profile/3';
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));
    testState.beforeSave.mockImplementation(() => window.history.replaceState(null, '', '#/elsewhere'));
    await act(async () => actions.retry());
    expect(testState.calls).toEqual(['publish', 'delete 3']);
    expect(testState.navigate).not.toHaveBeenCalled();
  });

  it('does not guess between indistinguishable rows after a deletion', async () => {
    testState.rows[4] = { ...failedReply, index: 4 };
    testState.beforeSave.mockImplementation(() => removeRow(0));
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));
    await act(async () => actions.retry());
    expect(testState.deleteComment).not.toHaveBeenCalled();
  });

  it('does not delete the remaining twin if another action removed the retry target', async () => {
    testState.rows[4] = { ...failedReply, index: 4 };
    testState.beforeSave.mockImplementation(() => removeRow(3));
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));
    await act(async () => actions.retry());
    expect(testState.deleteComment).not.toHaveBeenCalled();
  });

  it('keeps the failed copy when publishing it again throws', async () => {
    testState.pathname = '/profile/3';
    testState.publishError = new Error('invalid options');
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));

    await act(async () => actions.retry());
    expect(testState.calls).toEqual(['publish']);
    expect(alertMock).toHaveBeenCalledWith('invalid options');
    expect(testState.navigate).not.toHaveBeenCalled();
    expect(actions.isBusy).toBe(false);
    expect(useFailedCommentRetryStore.getState().retrying).toHaveLength(0);
  });

  it('opens sign-up instead of retrying when signed out, keeping the failed copy', async () => {
    testState.signedIn = false;
    await act(async () => root.render(createElement(Harness, { comment: failedReply })));

    await act(async () => actions.retry());
    expect(testState.calls).toEqual([]);
    expect(useSignInModalStore.getState().mode).toBe('signup');
    expect(actions.isBusy).toBe(false);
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
      retryingDuringPublish = useFailedCommentRetryStore.getState().retrying[0]?.index;
    });

    await act(async () => actions.retry());
    expect(retryingDuringPublish).toBe(3);
    expect(useFailedCommentRetryStore.getState().retrying).toHaveLength(0);
  });

  it('offers nothing for a comment that did not fail', async () => {
    await act(async () => root.render(createElement(Harness, { comment: { ...failedReply, state: 'pending' } as Comment })));
    expect(actions.canAbandon).toBe(false);
    expect(actions.canRetry).toBe(false);
    await act(async () => actions.abandon());
    expect(testState.calls).toEqual([]);
  });
});
