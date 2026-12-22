import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { type AccountComment, type Author, type ChallengeVerification, type Comment, deleteComment, type PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import useAccountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { isPublishing } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/publish-with-recovery.js';
import { isSameAccountComment } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/utils.js';
import { alertChallengeVerificationFailed } from '../lib/utils/challenge-utils';
import useFailedCommentRetryStore, { isRetrying } from '../stores/use-failed-comment-retry-store';
import useRetryCancellationStore, { rememberCancellation } from '../stores/use-retry-cancellation-store';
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
  'publishAttemptId',
  'publishingState',
  'shortCommunityAddress',
  'signer',
  'state',
  'timestamp',
]);

const cloneRetryValue = (value: unknown) => {
  if (Array.isArray(value)) return [...value];
  if (value && typeof value === 'object') return { ...(value as Record<string, unknown>) };
  return value;
};

const stoppedWithFailure = (row: Comment) => row.state === 'stopped' && row.publishingState === 'failed';

/** Rebuild the original options from the stored draft, before the activity view adds current profile fields. */
export const getFailedCommentRetryOptions = (comment?: Comment, currentAuthor: Author = {}): PublishCommentOptions | undefined => {
  if (!comment || !comment.communityAddress || !stoppedWithFailure(comment)) return undefined;

  const options: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(comment)) {
    if (retryExcludedFields.has(key) || value === undefined) continue;
    options[key] = cloneRetryValue(value);
  }

  if (options.author && typeof options.author === 'object' && !Array.isArray(options.author)) {
    // The hooks merge author fields over the current profile. Clear anything added since the draft.
    // An explicit address also clears a later name. Let the hooks derive legacy names from saved domains.
    const author: Author = { address: undefined, ...options.author };
    for (const field of Object.keys(currentAuthor)) {
      if (field !== 'name' && !(field in author)) author[field] = undefined;
    }
    delete author.shortAddress;
    options.author = author;
  }

  // A comment that failed before pkc-js keyed pre-answers by challenge index keeps them as an array, which pkc-js
  // now rejects. Retried without them, the community asks those challenges again.
  if (Array.isArray((options.challengeRequest as { challengeAnswers?: unknown } | undefined)?.challengeAnswers)) {
    delete options.challengeRequest;
  }

  return options;
};

const getPendingCommentPath = (index: number) => `/profile/${index}`;

// The account hooks also display expired rows as failed. Only a stopped failure can be claimed.
const getRetryNotice = (row: AccountComment, authorKey?: string) => {
  if (!stoppedWithFailure(row)) return 'publish_unconfirmed_notice';
  if (!row.communityAddress || !authorKey || (row.author?.publicKey ?? row.author?.address) !== authorKey) return 'retry_missing_identity';
  if (typeof navigator.locks?.request !== 'function') return 'retry_needs_locks';
  if (!row.publishAttemptId) return 'retry_missing_identity';
};

const getLegacyDraft = ({ accountId, index, publishAttemptId }: Comment) => {
  if (!publishAttemptId && typeof index === 'number') return useAccountsStore.getState().accountsComments[accountId]?.[index];
};

// Account hooks fill in missing author details on older drafts from the current profile.
// Compare the saved identity, including the original author reference when it survives.
const canIdentifyDraft = (row: AccountComment, comment: Comment, observed?: AccountComment) => {
  if (row.publishAttemptId) return true;
  if (row !== observed || (row.author?.address && row.author !== comment.author)) return false;
  return isSameAccountComment(row, row.author?.address || row.author?.publicKey ? comment : { ...comment, author: row.author });
};

const getDraftActions = (comment: Comment, row?: AccountComment, observed?: AccountComment, authorKey?: string) => {
  const { accountId, index, publishAttemptId } = comment;
  const selected =
    row && typeof index === 'number' && row.accountId === accountId && !row.cid && !comment.cid && row.publishAttemptId === publishAttemptId ? row : undefined;
  const stoppedUnconfirmed = comment.state === 'unconfirmed' && selected?.state === 'stopped' && selected.publishingState === 'unconfirmed';
  const canAbandon = Boolean(selected && (comment.state === 'failed' || stoppedUnconfirmed) && canIdentifyDraft(selected, comment, observed));
  const notice = selected && (comment.state === 'failed' || comment.state === 'unconfirmed') ? getRetryNotice(selected, authorKey) : undefined;
  const canRetry = comment.state === 'failed' && canAbandon && !notice;
  return { selected, canAbandon, notice, canRetry };
};

const reportError = (error: unknown) => {
  console.error(error);
  alert(error instanceof Error ? error.message : String(error));
};

// Navigation and a queued challenge both belong to this claim, even after the controls remount.
const createRetry = (accountId: string, selected?: AccountComment, currentAuthor?: Author) => {
  let replacementId: string | undefined;
  let cancellation: { failed: boolean } | undefined;
  const publishOptions: PublishCommentOptions = {
    ...getFailedCommentRetryOptions(selected, currentAuthor),
    onPendingComment: (_: number, pending: AccountComment) => {
      replacementId = pending.publishAttemptId;
    },
    onChallengeVerification: (verification: ChallengeVerification, publication: Comment) => {
      alertChallengeVerificationFailed(verification, publication);
    },
    onError: (error: Error) => {
      // The SDK reports a failed cancellation write through onError and resolves the promise.
      if (cancellation) cancellation.failed = true;
      else reportError(error);
    },
  };
  const cancelRetry = async (abandon: () => Promise<void>) => {
    const save = async () => {
      cancellation = { failed: false };
      try {
        await abandon();
        return !cancellation.failed;
      } finally {
        cancellation = undefined;
      }
    };
    if (!(await save()) && replacementId) rememberCancellation(accountId, replacementId, save);
  };
  return { publishOptions, cancelRetry, getReplacementId: () => replacementId };
};

const useFailedCommentActions = (comment: Comment) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname, key } = useLocation();
  const [isAbandoning, setIsAbandoning] = useState(false);
  const { accountId, index, publishAttemptId } = comment;
  const row = useAccountsStore((state) => (state.activeAccountId === accountId ? state.accountsComments[accountId]?.[index] : undefined));
  // A store update can move an identical neighbor into this slot before the view receives a new comment.
  const observed = useMemo(() => getLegacyDraft(comment), [comment]);
  const currentAuthor = useAccountsStore((state) => state.accounts[accountId]?.author);
  const busy = useFailedCommentRetryStore((state) => isRetrying(state.retrying, comment));
  const { selected, canAbandon, notice, canRetry } = getDraftActions(comment, row, observed, currentAuthor?.publicKey);
  const cancellation = useRetryCancellationStore(
    (state) => selected && state.cancellations.find((item) => item.accountId === accountId && item.publishAttemptId === publishAttemptId),
  );
  const isBusy = isAbandoning || busy || Boolean(cancellation?.saving);
  const { publishOptions, cancelRetry, getReplacementId } = useMemo(() => createRetry(accountId, selected, currentAuthor), [accountId, selected, currentAuthor]);
  const { retryFailedComment } = usePublishCommentWithChallengeAbandon(publishOptions, undefined, cancelRetry);
  const requireSignIn = useRequireSignIn();

  const stillSelected = () => {
    const { activeAccountId, accountsComments } = useAccountsStore.getState();
    return activeAccountId === accountId && accountsComments[accountId]?.[index] === selected && !isRetrying(useFailedCommentRetryStore.getState().retrying, comment);
  };

  const abandon = async () => {
    if (!canAbandon || isBusy || !stillSelected()) return;
    // During automatic recovery even a stopped publication can be waiting for its signed replay.
    // The SDK releases this account-wide flag without a render notification. Check it on click.
    if (selected?.publishingState === 'unconfirmed' && isPublishing(accountId)) {
      alert(t('pending'));
      return;
    }
    setIsAbandoning(true);
    try {
      await deleteComment(index);
    } catch (error) {
      reportError(error);
    }
    setIsAbandoning(false);
  };

  const retry = async () => {
    if (!selected || !canRetry || isBusy || !requireSignIn() || !stillSelected()) return;
    if (useAccountsStore.getState().accounts[accountId]?.author !== currentAuthor) return;
    const originalUrl = window.location.href;
    const originalKey = window.history.state?.key;
    const failed = { ...comment, accountId, index };
    useFailedCommentRetryStore.getState().startRetry(failed, key);
    try {
      // The hook claims the saved attempt in place. Only a successful claim reports a replacement ID.
      await retryFailedComment(failed);
      const { activeAccountId, accountsComments } = useAccountsStore.getState();
      if (
        pathname === getPendingCommentPath(index) &&
        window.location.href === originalUrl &&
        window.history.state?.key === originalKey &&
        accountId === activeAccountId
      ) {
        // An earlier challenge may have moved either the replacement or the still-recoverable draft.
        const replacementId = getReplacementId();
        const current = accountsComments[accountId]?.find((entry) => entry.publishAttemptId === (replacementId ?? publishAttemptId));
        if (current && (replacementId || current.index !== index)) navigate(getPendingCommentPath(current.index), { replace: true });
      }
    } catch (error) {
      reportError(error);
    }
    useFailedCommentRetryStore.getState().endRetry(failed);
  };

  const saveAgain =
    cancellation &&
    (async () => {
      if (!isBusy && stillSelected()) await cancellation.save();
    });
  return { canAbandon, canRetry, notice, isBusy, abandon, retry, saveAgain };
};

export default useFailedCommentActions;
