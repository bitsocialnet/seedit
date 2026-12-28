import { useMemo } from 'react';
import { ChallengeVerification, Comment, useAccountVote, useIsAccountComment } from '@bitsocial/bitsocial-react-hooks';
import usePublishVoteWithChallengeAbandon from './use-publish-vote-with-challenge-abandon';
import { useRequireSignIn } from './use-sign-in';
import { alertChallengeVerificationFailed } from '../lib/utils/challenge-utils';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';

const useUpvote = (comment: Comment): [boolean, () => void] => {
  const { vote } = useAccountVote({ commentCid: comment?.cid });
  const isOwnReply = useIsAccountComment(comment?.parentCid ? { comment } : undefined);
  // Only the implicit starting point requires a downvote. Clear either kind of stored self-vote first.
  const implicit = isOwnReply && !vote;
  const upvoted = implicit || vote === 1;
  const nextVote = implicit ? -1 : isOwnReply || upvoted ? 0 : 1;

  const publishVoteOptions = useMemo(
    () => ({
      commentCid: comment?.cid,
      vote: nextVote,
      communityAddress: getCommentCommunityAddress(comment),
      onChallengeVerification: (challengeVerification: ChallengeVerification, publication: any) =>
        new Promise<void>((resolve) => {
          alertChallengeVerificationFailed(challengeVerification, publication);
          resolve();
        }),
      onError: (error: Error) => {
        console.error(error);
        alert(error.message);
      },
    }),
    [comment, nextVote],
  );
  const { publishVote } = usePublishVoteWithChallengeAbandon(publishVoteOptions, comment);
  const requireSignIn = useRequireSignIn();
  const upvote = () => {
    if (requireSignIn()) publishVote();
  };

  return [upvoted, upvote];
};

export default useUpvote;
