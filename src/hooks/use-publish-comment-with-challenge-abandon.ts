import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Challenge,
  ChallengeVerification,
  Comment,
  type Community,
  PublishCommentOptions,
  PublishErrorInfo,
  useAccount,
  usePublishComment,
} from '@bitsocial/bitsocial-react-hooks';
import { type PostFlairOptions, withPublicationFlairs } from '../lib/utils/publication-flairs';
import type { PostingAnalyticsAttempt } from '../lib/posting-analytics';
import useChallengesStore from '../stores/use-challenges-store';

// A publication keeps the callbacks of the options object it started with, even after its form
// unmounts or starts another publication, so its analytics attempt is looked up by that object.
const publicationAttempts = new WeakMap<object, PostingAnalyticsAttempt>();

type Submission = { accountId?: string; draft: PublishCommentOptions; save?: Promise<void>; saveFailed?: boolean };

const saveProfileCopy = async (comment: Comment) => {
  const { backupPublishedPost } = await import('../stores/profile-backup');
  await backupPublishedPost(comment);
};

/** onAbandon runs after the pending comment is discarded, so the caller can restore what it published. */
const usePublishCommentWithChallengeAbandon = (
  publishCommentOptions: PublishCommentOptions,
  onAbandon?: () => void,
  cancelRetry?: (abandon: () => Promise<void>) => Promise<void>,
  community?: Community,
  postFlairs?: PostFlairOptions,
) => {
  const account = useAccount();
  const accountId = account?.id;
  const preparedOptions = withPublicationFlairs(publishCommentOptions, account, community, postFlairs);
  const sameDraft = useCallback(
    (submission: Submission) => submission.accountId === accountId && submission.draft === publishCommentOptions,
    [accountId, publishCommentOptions],
  );
  const addChallenge = useChallengesStore((state) => state.addChallenge);
  const abandonPublishRef = useRef<(() => Promise<void>) | undefined>(undefined);
  const latestPublishRef = useRef<Submission | undefined>(undefined);

  const publishOptionsWithAbandon = useMemo(() => {
    const options: PublishCommentOptions = {
      ...preparedOptions,
      onChallenge: async (challenge: Challenge, publication?: Comment, abandonPublication?: () => Promise<void>) => {
        publicationAttempts.get(options)?.challenge();
        addChallenge([challenge, publication], async () => {
          publicationAttempts.get(options)?.finish('post_cancelled');
          const latest = latestPublishRef.current;
          const ownsDraft = !latest || sameDraft(latest);
          // The callback targets this exact attempt. Cancelling an unanswered retry retains its failed draft.
          if (abandonPublication && cancelRetry) await cancelRetry(abandonPublication);
          else if (abandonPublication) await abandonPublication();
          else if (ownsDraft) await abandonPublishRef.current?.();
          else await publication?.stop?.();

          // Another submission can take over the form while the deletion is being saved.
          if (ownsDraft && latestPublishRef.current === latest) {
            if (latest) latest.save = undefined;
            onAbandon?.();
          }
        });
      },
      onChallengeVerification: (challengeVerification: ChallengeVerification, comment: Comment) => {
        publicationAttempts.get(options)?.verify(challengeVerification);
        if (challengeVerification.challengeSuccess && comment?.cid && !comment.parentCid) {
          void saveProfileCopy(comment).catch(() => console.warn('Could not save the profile copy'));
        }
        return publishCommentOptions?.onChallengeVerification?.(challengeVerification, comment);
      },
      onError: (error: Error, publication?: Comment, info?: PublishErrorInfo) => {
        // The hook reports a failed initial save here and then resolves the promise.
        const latest = latestPublishRef.current;
        if (latest && sameDraft(latest) && !publication && info?.final) {
          latest.saveFailed = true;
          latest.save = undefined;
        }
        publicationAttempts.get(options)?.finish('post_publish_failed');
        return publishCommentOptions?.onError?.(error);
      },
    };
    return options;
  }, [preparedOptions, addChallenge, cancelRetry, onAbandon, publishCommentOptions, sameDraft]);

  const publishResult = usePublishComment(publishOptionsWithAbandon);
  useEffect(() => {
    abandonPublishRef.current = publishResult.abandonPublish;
  }, [publishResult.abandonPublish]);

  const { publishComment: publish } = publishResult;
  // usePublishComment publishes with the options of the render that returned it, which are these.
  const publishComment = useCallback(
    (attempt?: PostingAnalyticsAttempt, onSaved?: () => void) => {
      // A saved row can precede React's index effect. Share this draft's save until the form changes it.
      const latest = latestPublishRef.current;
      if (latest?.save && sameDraft(latest)) return latest.save;

      const submission: Submission = { accountId, draft: publishCommentOptions };
      latestPublishRef.current = submission;
      if (attempt) publicationAttempts.set(publishOptionsWithAbandon, attempt);
      else publicationAttempts.delete(publishOptionsWithAbandon);
      const save = Promise.resolve(publish()).then(
        () => {
          // onPendingComment runs before storage. A failed write resolves too, after reporting onError.
          if (submission.save && latestPublishRef.current === submission) onSaved?.();
          if (!onAbandon) submission.save = undefined;
        },
        (error) => {
          submission.save = undefined;
          throw error;
        },
      );
      if (!submission.saveFailed) submission.save = save;
      return save;
    },
    [accountId, onAbandon, publish, publishCommentOptions, publishOptionsWithAbandon, sameDraft],
  );

  return { ...publishResult, publishComment };
};

export default usePublishCommentWithChallengeAbandon;
