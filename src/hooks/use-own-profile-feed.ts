import { useMemo } from 'react';
import { useAccountComments, useFeed } from '@bitsocial/bitsocial-react-hooks';
import { getAccountHistoryOrder, isAccountPost, isAccountReply, mergeProfilePostsWithAccountComments } from '../lib/utils/account-history-utils';
import type { AuthorFeedTab } from './use-author-feed';
import { getCommunityIdentifiers } from './use-community-identifier';
import useSuggestionFeedLoader from './use-suggestion-feed-loader';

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
  // Profiles publish only 'new'. To reach the oldest posts, page backwards through that feed
  // without waiting for a scroll to the bottom, then sort the merged history locally.
  const profileFeed = useFeed({ communities: profileCommunities, sortType: 'new' });
  const profileHasMore = readsProfile && profileFeed.hasMore && profileFeed.state !== 'failed' && !profileFeed.error;
  const oldestFirst = order === 'asc';
  useSuggestionFeedLoader({
    requestKey: profileAddress || '',
    feedLength: profileFeed.feed.length,
    hasMore: profileHasMore,
    loadMore: profileFeed.loadMore,
    shouldLoad: readsProfile && oldestFirst,
    targetFeedLength: Number.POSITIVE_INFINITY,
  });

  // While loading newest-first, only the newest end of the history is complete.
  const deferOlderComments = profileHasMore && !oldestFirst;

  const comments = useMemo(
    () =>
      readsProfile
        ? mergeProfilePostsWithAccountComments(profileFeed.feed, accountComments, { order, profileHasMore: deferOlderComments, profileAddress })
        : accountComments,
    [readsProfile, profileFeed.feed, accountComments, order, deferOlderComments, profileAddress],
  );
  const error = historyError || (readsProfile ? profileFeed.error : undefined);

  return { comments, hasMore: profileHasMore, loadMore: oldestFirst ? undefined : profileFeed.loadMore, error };
};

export default useOwnProfileFeed;
