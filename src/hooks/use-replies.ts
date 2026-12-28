import { useMemo } from 'react';
import { useAccountComments, useReplies, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { mergeRepliesWithPendingAccountReplies } from '../lib/utils/account-history-utils';
import { refreshLoadedComments } from '../lib/utils/comment-utils';

const useRepliesAndAccountReplies = (comment: Comment | undefined) => {
  const { accountComments } = useAccountComments({ parentCid: comment?.cid || 'n/a' });
  // With streamPage unset the first reply to an empty branch appears automatically.
  // Later arrivals wait in the buffer until the reader asks for them.
  const { replies, bufferedReplies, updatedReplies, hasMore, loadMore } = useReplies({ comment });
  const published = useMemo(() => refreshLoadedComments(replies, updatedReplies), [replies, updatedReplies]);
  const merged = useMemo(() => mergeRepliesWithPendingAccountReplies(published, accountComments), [published, accountComments]);

  return { replies: merged, loadMore: published.length && (hasMore || bufferedReplies.length) ? loadMore : undefined };
};

export default useRepliesAndAccountReplies;
