import { useMemo } from 'react';
import { useAccountComments, useReplies, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { mergeRepliesWithPendingAccountReplies } from '../lib/utils/account-history-utils';
import { refreshLoadedComments } from '../lib/utils/comment-utils';

const useRepliesAndAccountReplies = (comment: Comment | undefined, { accountOnly = false } = {}) => {
  const { accountComments } = useAccountComments({ parentCid: comment?.cid || 'n/a' });
  // An inbox row shows the account's own answers, without opening a thread subscription.
  // With streamPage unset the first reply to an empty branch appears automatically.
  // Later arrivals wait in the buffer until the reader asks for them.
  // The account hook above owns pending and failed publications. Ask the public stream not to insert them a second time.
  // An unmounted reply has no way to cancel this store’s page prefetch. Read embedded pages, cached pages and live
  // notifications here. The hook still provides loadMore for the replies it buffers.
  const { replies, bufferedReplies, updatedReplies, hasMore, loadMore } = useReplies({
    comment: accountOnly ? undefined : comment,
    accountComments: { newerThan: 0 },
    onlyIfCached: true,
    // Both layouts sort the whole cached branch locally. A page size tied to the current count would create
    // a different feed on each arrival. Keep this stable so new nested replies still wait behind Load more.
    repliesPerPage: Number.MAX_SAFE_INTEGER,
  });
  const published = useMemo(() => (accountOnly ? [] : refreshLoadedComments(replies, updatedReplies)), [accountOnly, replies, updatedReplies]);
  const merged = useMemo(() => mergeRepliesWithPendingAccountReplies(published, accountComments), [published, accountComments]);

  return { replies: merged, loadMore: published.length && (hasMore || bufferedReplies.length) ? loadMore : undefined };
};

export default useRepliesAndAccountReplies;
