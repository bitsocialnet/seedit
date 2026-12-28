import { createContext, useContext } from 'react';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';

export const NewCommentsSince = createContext<number | undefined>(undefined);

/** Only complete threads opt in. A pending reply or a permalink never gets a visit badge. */
export const useIsNewComment = (comment: Comment) => {
  const since = useContext(NewCommentsSince);
  return Boolean(since !== undefined && comment.cid && !comment.deleted && !comment.removed && !comment.pendingApproval && comment.timestamp > since);
};
