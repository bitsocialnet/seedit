import { useState } from 'react';
import { type Comment, type PublishCommentModerationOptions, useEditedComment, usePublishCommentModeration } from '@bitsocial/bitsocial-react-hooks';
import { alertChallengeVerificationFailed } from '../lib/utils/challenge-utils';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';
import challengesStore from '../stores/use-challenges-store';

const { addChallenge } = challengesStore.getState();

/** How a moderator rejects a comment held for approval: telling its author, or deleting it as spam without a word. */
type RejectionKind = 'notify' | 'spam';

type ApprovalModeration = PublishCommentModerationOptions['commentModeration'];

/**
 * What approving or rejecting a comment held for approval publishes. pkc-js purges a comment rejected with
 * `approved: false` alone, so its author is never told; any other field keeps the comment, which pkc-js marks removed,
 * and the author's client notifies them of the rejection, with the reason when there is one. A rejection the author is
 * told about therefore always sends `removed: true`, which pkc-js would set anyway, so the reason can stay optional.
 */
const getApprovalModeration = (decision: 'approve' | RejectionKind, reason = ''): ApprovalModeration => {
  if (decision === 'approve') return { approved: true };
  if (decision === 'spam') return { approved: false };
  const trimmedReason = reason.trim();
  return { approved: false, removed: true, ...(trimmedReason && { reason: trimmedReason }) };
};

/**
 * A moderator approving or rejecting a comment held for approval; both interfaces' approval controls use it. `approved`
 * is the decision once the moderator published one: true approved, false rejected, undefined while undecided.
 */
const useCommentApproval = (comment: Comment | undefined) => {
  const { editedComment } = useEditedComment({ comment });
  const post: Comment | undefined = editedComment || comment;
  const [rejection, setRejection] = useState<RejectionKind>('notify');
  const [reason, setReason] = useState('');

  const getOptions = (commentModeration: ApprovalModeration): PublishCommentModerationOptions => ({
    commentCid: post?.cid,
    communityAddress: getCommentCommunityAddress(post),
    commentModeration,
    onChallenge: (...args: any) => addChallenge([...args, post]),
    onChallengeVerification: alertChallengeVerificationFailed,
    onError: (error: Error) => {
      console.warn(error);
      alert(error.message);
    },
  });
  // usePublishCommentModeration publishes the options of the render that returned it, so each decision has its own
  const { publishCommentModeration: approve } = usePublishCommentModeration(getOptions(getApprovalModeration('approve')));
  const { publishCommentModeration: reject } = usePublishCommentModeration(getOptions(getApprovalModeration(rejection, reason)));

  const approved: boolean | undefined = typeof post?.approved === 'boolean' ? post.approved : undefined;

  return { approved, rejection, setRejection, reason, setReason, approve, reject };
};

export default useCommentApproval;
