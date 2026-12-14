import { useMemo } from 'react';
import { useAccountComments, useFeed } from '@bitsocial/bitsocial-react-hooks';
import { getAccountHistoryOrder, isAccountPost, isAccountReply, mergeProfilePostsWithAccountComments } from '../lib/utils/account-history-utils';
import type { AuthorFeedTab } from './use-author-feed';
import { getCommunityIdentifiers } from './use-community-identifier';

/**
 * The account's own posts and replies for a tab of its profile. Posts come from its profile community, so a post made
 * on another device shows here too, merged with this device's history: posts still publishing, and posts and replies in
 * other communities). A published backup replaces its original in the list. Replies come from this device's history only.
 */
const useOwnProfileFeed = (tab: AuthorFeedTab, sortType: 'new' | 'old', profileAddress: string | undefined) => {
  const order = getAccountHistoryOrder(sortType);
  const filter = tab === 'submitted' ? isAccountPost : tab === 'comments' ? isAccountReply : undefined;
  const { error: historyError, accountComments } = useAccountComments({ filter, order });

  // The profile's feed lists posts only.
  const readsProfile = Boolean(profileAddress) && tab !== 'comments';
  const profileCommunities = useMemo(() => (readsProfile ? getCommunityIdentifiers([profileAddress]) : []), [readsProfile, profileAddress]);
  const profileFeed = useFeed({ communities: profileCommunities, sortType });
  const profileHasMore = readsProfile && profileFeed.hasMore;

  const comments = useMemo(
    () => (readsProfile ? mergeProfilePostsWithAccountComments(profileFeed.feed, accountComments, { order, profileHasMore, profileAddress }) : accountComments),
    [readsProfile, profileFeed.feed, accountComments, order, profileHasMore, profileAddress],
  );
  const error = historyError || (readsProfile ? profileFeed.error : undefined);

  return { comments, hasMore: profileHasMore, loadMore: profileFeed.loadMore, error };
};

export default useOwnProfileFeed;
