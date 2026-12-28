import { useMemo } from 'react';
import { useCommunities, useFeed, type UseFeedOptions, type UseFeedResult } from '@bitsocial/bitsocial-react-hooks';
import { hasLoadingFeedCommunities } from '../lib/utils/feed-sort-utils';
import { refreshLoadedComments } from '../lib/utils/comment-utils';

// The feed includes refreshed rows. Buffered posts stay out until the reader loads more.
export type UseFeedWithCompatibleSortResult = Omit<UseFeedResult, 'updatedFeed' | 'bufferedFeed'> & {
  /** Some of the feed's communities have not loaded their first record yet. */
  isLoadingCommunities: boolean;
};

/**
 * Wraps `useFeed` with `isLoadingCommunities` for progressive time-window probing.
 * `@bitsocial/bitsocial-react-hooks` handles client-side sorting of complete preloaded pages inside `useFeed`,
 * so passing all requested communities in one stable `useFeed` call keeps the feed key and loaded post order stable as
 * communities finish loading.
 */
const useFeedWithCompatibleSort = (options: UseFeedOptions = {}): UseFeedWithCompatibleSortResult => {
  const communityIdentifiers = useMemo(() => options.communities || [], [options.communities]);
  const { communities, communityLoadStatuses } = useCommunities({ communities: communityIdentifiers, accountName: options.accountName });
  const feedResult = useFeed(options);
  const feed = useMemo(() => refreshLoadedComments(feedResult.feed, feedResult.updatedFeed), [feedResult.feed, feedResult.updatedFeed]);
  const isLoadingCommunities = hasLoadingFeedCommunities(communities, communityLoadStatuses);

  return useMemo(
    () => ({
      feed,
      hasMore: feedResult.hasMore,
      loadMore: feedResult.loadMore,
      expandTimeWindow: feedResult.expandTimeWindow,
      reset: feedResult.reset,
      communityKeysWithNewerPosts: feedResult.communityKeysWithNewerPosts,
      communityKeysWithMore: feedResult.communityKeysWithMore,
      communityKeysWithUnavailableSort: feedResult.communityKeysWithUnavailableSort,
      isLoadingCommunities,
      state: feedResult.state,
      error: feedResult.error,
      errors: feedResult.errors,
    }),
    [feed, feedResult, isLoadingCommunities],
  );
};

export default useFeedWithCompatibleSort;
