import { useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { type ChallengeVerification, type Comment, deleteComment, type PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { shallow } from 'zustand/shallow';
import { alertChallengeVerificationFailed } from '../lib/utils/challenge-utils';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';
import useFailedCommentRetryStore from '../stores/use-failed-comment-retry-store';
import usePublishCommentWithChallengeAbandon from './use-publish-comment-with-challenge-abandon';
import { useRequireSignIn } from './use-sign-in';

// What the account records about the failed attempt, as opposed to what was published.
const retryExcludedFields = new Set([
  'accountId',
  'cid',
  'clients',
  'depth',
  'error',
  'errors',
  'index',
  'publishingState',
  'shortCommunityAddress',
  'state',
  'timestamp',
]);

const cloneRetryValue = (value: unknown) => {
  if (Array.isArray(value)) return [...value];
  if (value && typeof value === 'object') return { ...(value as Record<string, unknown>) };
  return value;
};

/** The failed comment's own content and options, to publish it again; undefined when it did not fail. */
export const getFailedCommentRetryOptions = (comment?: Comment): PublishCommentOptions | undefined => {
  if (!comment || comment.state !== 'failed') return undefined;

  const options: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(comment)) {
    if (retryExcludedFields.has(key) || value === undefined) continue;
    options[key] = cloneRetryValue(value);
  }

  if (options.author && typeof options.author === 'object' && !Array.isArray(options.author)) {
    const author = { ...(options.author as Record<string, unknown>) };
    delete author.shortAddress;
    options.author = author;
  }

  // A comment that failed before pkc-js keyed pre-answers by challenge index keeps them as an array, which pkc-js
  // now rejects. Retried without them, the community asks those challenges again.
  if (Array.isArray((options.challengeRequest as { challengeAnswers?: unknown } | undefined)?.challengeAnswers)) {
    delete options.challengeRequest;
  }

  const communityAddress = (options.communityAddress as string | undefined) ?? getCommentCommunityAddress(comment);
  if (!communityAddress) return undefined;
  options.communityAddress = communityAddress;
  return options as PublishCommentOptions;
};

const getPendingCommentPath = (index: number) => `/profile/${index}`;

// Hooks reindex the remaining account rows with shallow copies after a deletion.
// Require an unchanged failed row for deletion. The new attempt can advance while
// deletion is being saved, but retains its own author object through status updates.
const currentRowIndex = (row: Comment, kind: 'failed' | 'pending' = 'failed') => {
  const { activeAccountId, accountsComments } = accountsStore.getState();
  if (activeAccountId !== row.accountId) return;
  const matches = accountsComments[row.accountId]?.filter((entry) => {
    if (entry.author !== row.author) return false;
    if (kind === 'pending') return row.author && entry.timestamp === row.timestamp;
    return shallow({ ...entry, index: row.index }, row);
  });
  if (matches?.length === 1) return matches[0].index;
};

const reportError = (error: unknown) => {
  console.error(error);
  alert(error instanceof Error ? error.message : String(error));
};

/**
 * Retry or abandon a comment that failed to publish, which only its author sees. Retrying publishes the same comment
 * again and then removes the failed copy; abandoning removes it. On the failed post's own page, retrying follows the
 * new attempt to its page, and abandoning goes back, as the page does for any publication abandoned there.
 */
const useFailedCommentActions = (comment: Comment) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [isAbandoning, setIsAbandoning] = useState(false);
  const startRetry = useFailedCommentRetryStore((state) => state.startRetry);
  const endRetry = useFailedCommentRetryStore((state) => state.endRetry);
  // the account comment index the new attempt gets, reported by the publication itself
  const retryIndexRef = useRef<number | undefined>(undefined);

  const index = typeof comment.index === 'number' ? comment.index : undefined;
  const isRetrying = useFailedCommentRetryStore((state) => index !== undefined && state.retrying.some((row) => currentRowIndex(row) === index));
  const isBusy = isAbandoning || isRetrying;
  const retryOptions = useMemo(() => getFailedCommentRetryOptions(comment), [comment]);
  const publishOptions = useMemo<PublishCommentOptions>(
    () => ({
      ...retryOptions,
      onPendingComment: (pendingIndex: number) => {
        retryIndexRef.current = pendingIndex;
      },
      onChallengeVerification: (challengeVerification: ChallengeVerification, publication: Comment) => {
        alertChallengeVerificationFailed(challengeVerification, publication);
      },
      onError: (error: Error) => {
        console.error(error);
        alert(error.message);
      },
    }),
    [retryOptions],
  );
  const { publishComment } = usePublishCommentWithChallengeAbandon(publishOptions);
  const requireSignIn = useRequireSignIn();

  const isOwnPage = index !== undefined && pathname === getPendingCommentPath(index);
  const canAbandon = comment.state === 'failed' && index !== undefined;
  const canRetry = canAbandon && Boolean(retryOptions);

  // no finally clauses: the React Compiler cannot compile them
  const abandon = async () => {
    if (index === undefined || !canAbandon || isBusy) return;
    setIsAbandoning(true);
    try {
      await deleteComment(index);
    } catch (error) {
      reportError(error);
    }
    setIsAbandoning(false);
  };

  const retry = async () => {
    if (index === undefined || !canRetry || isBusy || !requireSignIn()) return;
    const { activeAccountId, accountsComments } = accountsStore.getState();
    const failed = activeAccountId && accountsComments[activeAccountId]?.[index];
    if (!failed || (comment.accountId && comment.accountId !== activeAccountId)) return;
    // If two raw rows are indistinguishable, a later deletion could leave only the other copy.
    const uniqueAtStart = currentRowIndex(failed) === index;
    const originalUrl = window.location.href;
    retryIndexRef.current = undefined;
    startRetry(failed);
    try {
      // The failed copy is removed only once the new attempt is stored, so a publish that throws first (invalid
      // options, a word filter, a transient error) keeps the comment and its retry. Removing it usually unmounts the
      // component that called this, so the rest finishes here rather than in a later render.
      await publishComment();
      const pendingIndex = retryIndexRef.current;
      const pending = pendingIndex !== undefined && accountsStore.getState().accountsComments[failed.accountId]?.[pendingIndex];
      const failedIndex = currentRowIndex(failed);
      if (uniqueAtStart && pending && failedIndex !== undefined && pending.index > failedIndex) {
        await deleteComment(failedIndex);
        // Another challenge can move the new attempt again while the deletion is being saved.
        const retryIndex = currentRowIndex(pending, 'pending');
        if (isOwnPage && window.location.href === originalUrl && retryIndex !== undefined) navigate(getPendingCommentPath(retryIndex), { replace: true });
      }
    } catch (error) {
      reportError(error);
    }
    endRetry(failed);
  };

  return { canAbandon, canRetry, isBusy, abandon, retry };
};

export default useFailedCommentActions;
