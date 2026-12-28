import { useMemo } from 'react';
import { useAccount, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { sortThreadReplies, type ThreadReplySort } from '../lib/utils/post-utils';
import useReplies from './use-replies';

/** A thread's direct replies, including the account's unpublished ones, in the order both interfaces show them. */
const useSortedReplies = (comment: Comment | undefined, sortBy: ThreadReplySort) => {
  const { replies, loadMore } = useReplies(comment);
  const accountAuthorAddress = useAccount()?.author?.address;
  const sorted = useMemo(() => sortThreadReplies(replies, sortBy, accountAuthorAddress), [replies, sortBy, accountAuthorAddress]);
  return { replies: sorted, loadMore };
};

export default useSortedReplies;
