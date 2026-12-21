// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountComment, Comment, PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import useFailedCommentRetryStore from '../stores/use-failed-comment-retry-store';
import useFailedCommentActions, { getFailedCommentRetryOptions } from './use-failed-comment-actions';

const fixture = vi.hoisted(() => ({
  activeAccountId: 'alice',
  rows: [] as AccountComment[],
  pathname: '/profile/1',
  navigate: vi.fn(),
  remove: vi.fn(),
  publishing: vi.fn(),
  retry: vi.fn(),
  signIn: vi.fn(),
}));

let currentAuthor = { publicKey: 'key' };
const getState = () => ({
  activeAccountId: fixture.activeAccountId,
  accounts: { alice: { author: currentAuthor } },
  accountsComments: { alice: fixture.rows },
});

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({
  default: Object.assign((select: (state: ReturnType<typeof getState>) => unknown) => select(getState()), { getState: () => getState() }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/publish-with-recovery.js', () => ({ isPublishing: fixture.publishing }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ deleteComment: fixture.remove }));
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: fixture.pathname, key: 'page' }),
  useNavigate: () => fixture.navigate,
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('./use-sign-in', () => ({ useRequireSignIn: () => fixture.signIn }));
vi.mock('./use-publish-comment-with-challenge-abandon', () => ({
  default: (options: PublishCommentOptions) => ({
    retryFailedComment: (failed: AccountComment) => fixture.retry(failed, options),
  }),
}));

const draft = (index: number): AccountComment => ({
  index,
  accountId: 'alice',
  publishAttemptId: 'attempt-' + index,
  state: 'stopped',
  publishingState: 'failed',
  timestamp: 100,
  communityAddress: 'a.bso',
  content: 'same body',
  author: { address: 'me.bso', publicKey: 'key', shortAddress: 'me.bso', displayName: 'me' },
});
const display = (row: AccountComment) => ({ ...row, state: 'failed' });
const removeEarlier = () => {
  fixture.rows = fixture.rows.slice(1).map((row, index) => ({ ...row, index }));
};

let actions: ReturnType<typeof useFailedCommentActions>;
const Harness = ({ comment }: { comment: Comment }) => {
  actions = useFailedCommentActions(comment);
  return null;
};

let root: Root;
const render = (comment: Comment = display(fixture.rows[1])) => act(() => root.render(<Harness comment={comment} />));

describe('useFailedCommentActions', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('alert', vi.fn());
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: vi.fn() } });
    fixture.activeAccountId = 'alice';
    fixture.rows = [draft(0), draft(1), draft(2)];
    fixture.pathname = '/profile/1';
    fixture.signIn.mockReturnValue(true);
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
    expect(useFailedCommentRetryStore.getState().retrying).toHaveLength(0);
    Reflect.deleteProperty(navigator, 'locks');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('preserves explicit reply roots, media, labels, original author proofs and keyed answers without local metadata', () => {
    const fields = {
      parentCid: 'parent',
      postCid: 'root',
      link: 'https://example.org/story',
      gallery: [{ link: 'https://example.org/image' }],
      flairs: [{ text: 'music' }],
      spoiler: true,
      nsfw: false,
      quotedCids: ['a'],
      challengeRequest: { challengeAnswers: { 3: 'answer' } },
    };
    const author = { ...draft(1).author, wallets: { eth: { signature: 'proof' } } };
    const original = { ...draft(1), ...fields, author, error: new Error('failed'), clients: {} };
    const options = getFailedCommentRetryOptions(original);
    expect(options).toEqual({ ...fields, content: 'same body', communityAddress: 'a.bso', author: { ...author, shortAddress: undefined } });
    expect(author.shortAddress).toBe('me.bso');
    expect(getFailedCommentRetryOptions({ ...original, challengeRequest: { challengeAnswers: ['old'] } })).not.toHaveProperty('challengeRequest');
    expect(getFailedCommentRetryOptions({ ...original, state: 'succeeded' })).toBeUndefined();
  });

  it.each([true, false])('follows only the chosen attempt after compaction (claim successful = %s)', async (claimed) => {
    const failed = display(fixture.rows[1]);
    await render(failed);
    fixture.retry.mockImplementation(async (selected: AccountComment, options: PublishCommentOptions) => {
      expect(selected).toEqual(failed);
      if (claimed) {
        const pending = { ...selected, publishAttemptId: 'replacement', state: 'publishing' };
        fixture.rows[1] = pending;
        options.onPendingComment(1, pending);
      }
      removeEarlier();
    });
    await act(() => actions.retry());
    expect(fixture.navigate).toHaveBeenCalledWith('/profile/0', { replace: true });
    expect(fixture.remove).not.toHaveBeenCalled();
    expect(fixture.rows[1].publishAttemptId).toBe('attempt-2');
  });

  it.each(['account switch', 'other route', 'new visit', 'missing replacement', 'thread reply'])('does not take over navigation after %s', async (change) => {
    if (change === 'thread reply') fixture.pathname = '/s/a.bso/comments/root';
    await render();
    fixture.retry.mockImplementation(async (selected: AccountComment, options: PublishCommentOptions) => {
      const replacement = { ...selected, publishAttemptId: 'replacement' };
      fixture.rows[1] = replacement;
      options.onPendingComment(1, replacement);
      if (change === 'account switch') fixture.activeAccountId = 'bob';
      if (change === 'other route') window.history.pushState(null, '', '/elsewhere');
      if (change === 'new visit') window.history.pushState({ key: 'another' }, '', '/');
      if (change === 'missing replacement') fixture.rows.splice(1, 1);
    });
    await act(() => actions.retry());
    expect(fixture.retry).toHaveBeenCalledOnce();
    expect(fixture.navigate).not.toHaveBeenCalled();
    expect(fixture.remove).not.toHaveBeenCalled();
  });

  it('shares the busy guard before React renders and releases it after a rejected creation', async () => {
    const error = new Error('creation failed');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fixture.retry.mockRejectedValueOnce(error);
    await render();
    await act(async () => {
      await Promise.all([actions.retry(), actions.retry(), actions.abandon()]);
    });
    expect(fixture.retry).toHaveBeenCalledOnce();
    expect(fixture.remove).not.toHaveBeenCalled();
    expect(window.alert).toHaveBeenCalledWith(error.message);
    expect(actions.isBusy).toBe(false);
    expect(actions.canRetry).toBe(true);
  });

  it('leaves the draft when sign-in is declined', async () => {
    fixture.signIn.mockReturnValue(false);
    await render();
    await act(() => actions.retry());
    expect(fixture.signIn).toHaveBeenCalledOnce();
    expect(fixture.retry).not.toHaveBeenCalled();
    expect(fixture.remove).not.toHaveBeenCalled();
  });

  it.each([true, false])('rejects a stale Delete even after rerender with an equal twin (IDs present = %s)', async (identified) => {
    if (!identified) for (const row of fixture.rows) delete row.publishAttemptId;
    const stale = display(fixture.rows[1]);
    await render(stale);
    const first = actions;
    removeEarlier();
    await render(stale);
    await act(() => first.abandon());
    await act(() => actions.abandon());
    expect(fixture.remove).not.toHaveBeenCalled();
    await render(display(fixture.rows[0]));
    await act(() => actions.abandon());
    expect(fixture.remove).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('binds a profile-enriched legacy draft to the row seen with that view, even with identical neighbors', async () => {
    for (const row of fixture.rows) {
      delete row.publishAttemptId;
      delete row.author;
    }
    const enriched = (row: AccountComment) => ({ ...display(row), author: { publicKey: 'key', address: 'key' } });
    const stale = enriched(fixture.rows[1]);
    await render(stale);
    expect(actions).toMatchObject({ canRetry: false, canAbandon: true, notice: 'retry_missing_identity' });
    const first = actions;
    removeEarlier();
    await render(stale);
    await act(() => first.abandon());
    await act(() => actions.abandon());
    expect(fixture.remove).not.toHaveBeenCalled();

    await render(enriched(fixture.rows[0]));
    await act(() => actions.retry());
    expect(fixture.retry).not.toHaveBeenCalled();
    await act(() => actions.abandon());
    expect(fixture.remove).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('does not match a stale legacy draft to a different body on first render', async () => {
    const row = fixture.rows[1];
    delete row.publishAttemptId;
    delete row.author;
    await render({ ...display(row), content: 'removed', author: { publicKey: 'key' } });
    await act(() => actions.abandon());
    expect(fixture.remove).not.toHaveBeenCalled();
  });

  it('does not send with a profile changed between rendering and activation', async () => {
    await render();
    currentAuthor = { ...currentAuthor };
    await act(() => actions.retry());
    expect(fixture.retry).not.toHaveBeenCalled();
    await render();
    await act(() => actions.retry());
    expect(fixture.retry).toHaveBeenCalledOnce();
  });

  it('does not delete or retry after a change of active account', async () => {
    await render();
    fixture.activeAccountId = 'bob';
    await act(() => actions.abandon());
    await act(() => actions.retry());
    expect(fixture.retry).not.toHaveBeenCalled();
    expect(fixture.remove).not.toHaveBeenCalled();
  });

  it.each([
    ['missing ID', { publishAttemptId: undefined }, 'retry_missing_identity'],
    ['different signer', { author: { publicKey: 'another' } }, 'retry_missing_identity'],
    ['no locks', { publishAttemptId: undefined }, 'retry_needs_locks'],
    ['expired', { publishingState: 'waiting-challenge-answers' }, 'publish_unconfirmed_notice'],
    ['still publishing', { state: 'publishing' }, 'publish_unconfirmed_notice'],
  ] as const)('explains why Retry is unavailable for %s and keeps explicit Delete', async (reason, override, notice) => {
    if (reason === 'no locks') Reflect.deleteProperty(navigator, 'locks');
    Object.assign(fixture.rows[1], override);
    await render();
    expect(actions).toMatchObject({ canAbandon: true, canRetry: false, notice });
    await act(() => actions.retry());
    expect(fixture.retry).not.toHaveBeenCalled();
    await act(() => actions.abandon());
    expect(fixture.remove).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('allows explicitly removing a stopped unconfirmed attempt without offering Retry', async () => {
    fixture.rows[1].publishingState = 'unconfirmed';
    await render({ ...fixture.rows[1], state: 'unconfirmed' });
    expect(actions).toMatchObject({ canRetry: false, canAbandon: true, notice: 'publish_unconfirmed_notice' });
    fixture.publishing.mockReturnValueOnce(true);
    await act(() => actions.abandon());
    expect(fixture.publishing).toHaveBeenCalledExactlyOnceWith('alice');
    expect(fixture.remove).not.toHaveBeenCalled();

    // The account can finish publishing without a change to the selected row.
    fixture.publishing.mockReturnValue(false);
    await act(() => actions.abandon());
    expect(fixture.remove).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each(['pending', 'unconfirmed', 'succeeded'])('offers neither action during an active exchange or after acceptance (%s)', async (state) => {
    fixture.rows[1].state = state === 'succeeded' ? 'stopped' : 'publishing';
    fixture.rows[1].publishingState = state;
    await render({ ...fixture.rows[1], state });
    expect(actions).toMatchObject({ canRetry: false, canAbandon: false });
    expect(actions.notice).toBe(state === 'unconfirmed' ? 'publish_unconfirmed_notice' : undefined);
  });
});
