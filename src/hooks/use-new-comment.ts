import { createContext, useContext } from 'react';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';

export const NewCommentsSince = createContext<{ since: number; authorAddress?: string } | undefined>(undefined);

/** Only complete threads opt in. A pending reply or a permalink never gets a visit badge. */
export const useIsNewComment = (comment: Comment) => {
  const visit = useContext(NewCommentsSince);
  if (!visit || (visit.authorAddress && comment.author?.address === visit.authorAddress)) return false;
  return Boolean(comment.cid && !comment.deleted && !comment.removed && !comment.pendingApproval && comment.timestamp > visit.since);
};
