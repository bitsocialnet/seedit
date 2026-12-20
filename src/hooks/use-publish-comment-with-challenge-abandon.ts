import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Challenge, ChallengeVerification, Comment, PublishCommentOptions, usePublishComment } from '@bitsocial/bitsocial-react-hooks';
import type { PostingAnalyticsAttempt } from '../lib/posting-analytics';
import useChallengesStore from '../stores/use-challenges-store';

// A publication keeps the callbacks of the options object it started with, even after its form
// unmounts or starts another publication, so its analytics attempt is looked up by that object.
const publicationAttempts = new WeakMap<object, PostingAnalyticsAttempt>();

type Submission = { draft: PublishCommentOptions; pending?: Promise<void> };

const saveProfileCopy = async (comment: Comment) => {
  const { backupPublishedPost } = await import('../stores/profile-backup');
  await backupPublishedPost(comment);
};

/** onAbandon runs after the pending comment is discarded, so the caller can restore what it published. */
const usePublishCommentWithChallengeAbandon = (publishCommentOptions: PublishCommentOptions, onAbandon?: () => void) => {
  const addChallenge = useChallengesStore((state) => state.addChallenge);
  const abandonPublishRef = useRef<(() => Promise<void>) | undefined>(undefined);
  const latestPublishRef = useRef<Submission | undefined>(undefined);

  const publishOptionsWithAbandon = useMemo(() => {
    const options: PublishCommentOptions = {
      ...publishCommentOptions,
      onChallenge: async (challenge: Challenge, publication?: Comment, abandonPublication?: () => Promise<void>) => {
        publicationAttempts.get(options)?.challenge();
        addChallenge([challenge, publication], async () => {
          publicationAttempts.get(options)?.finish('post_cancelled');
          const latest = latestPublishRef.current;
          const ownsDraft = !latest || latest.draft === publishCommentOptions;
          // The challenge callback discards this exact pending comment. The hook result abandons the latest one.
          if (abandonPublication) await abandonPublication();
          else if (ownsDraft) await abandonPublishRef.current?.();
          else await publication?.stop?.();

          // Another submission can take over the form while the deletion is being saved.
          if (ownsDraft && latestPublishRef.current === latest) onAbandon?.();
        });
      },
      onChallengeVerification: (challengeVerification: ChallengeVerification, comment: Comment) => {
        publicationAttempts.get(options)?.verify(challengeVerification);
        if (challengeVerification.challengeSuccess && comment?.cid && !comment.parentCid) {
          void saveProfileCopy(comment).catch(() => console.warn('Could not save the profile copy'));
        }
        return publishCommentOptions?.onChallengeVerification?.(challengeVerification, comment);
      },
      onError: (error: Error) => {
        publicationAttempts.get(options)?.finish('post_publish_failed');
        return publishCommentOptions?.onError?.(error);
      },
    };
    return options;
  }, [addChallenge, onAbandon, publishCommentOptions]);

  const publishResult = usePublishComment(publishOptionsWithAbandon);
  useEffect(() => {
    abandonPublishRef.current = publishResult.abandonPublish;
  }, [publishResult.abandonPublish]);

  const { publishComment: publish } = publishResult;
  // usePublishComment publishes with the options of the render that returned it, which are these.
  const publishComment = useCallback(
    (attempt?: PostingAnalyticsAttempt) => {
      // A second save can arrive before the pending comment is stored and the form clears the draft.
      const latest = latestPublishRef.current;
      if (latest?.pending && latest.draft === publishCommentOptions) return latest.pending;

      const submission: Submission = { draft: publishCommentOptions };
      latestPublishRef.current = submission;
      if (attempt) publicationAttempts.set(publishOptionsWithAbandon, attempt);
      else publicationAttempts.delete(publishOptionsWithAbandon);
      submission.pending = Promise.resolve(publish()).finally(() => {
        submission.pending = undefined;
      });
      return submission.pending;
    },
    [publish, publishCommentOptions, publishOptionsWithAbandon],
  );

  return { ...publishResult, publishComment };
};

export default usePublishCommentWithChallengeAbandon;
