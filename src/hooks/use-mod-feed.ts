import { useMemo } from 'react';
import { useFeed } from '@bitsocial/bitsocial-react-hooks';
import useVisibleAccountCommunities from './use-visible-account-communities';
import { useCommunityIdentifiers } from './use-community-identifier';
import { FEED_POSTS_PER_PAGE } from './use-feed-pagination';
import useFeedRoute from './use-feed-route';

/** The communities the account moderates, owns, or administers. */
const useModeratedCommunityAddresses = () => {
  const { accountCommunities } = useVisibleAccountCommunities();
  return useMemo(() => Object.keys(accountCommunities ?? {}), [accountCommunities]);
};

/** The s/mod feed: posts from every community the account moderates; both interfaces' s/mod pages use it. */
const useModFeed = () => {
  const communityAddresses = useModeratedCommunityAddresses();
  return { ...useFeedRoute(communityAddresses), communityAddresses };
};

const pendingApprovalQueue = ['pendingApproval'];

/**
 * The s/mod queue: posts and replies held for approval in every community the account moderates, newest first; both
 * interfaces' queue pages use it. A comment leaves the queue once its community publishes the moderator's decision.
 */
export const useModQueueFeed = () => {
  const communityAddresses = useModeratedCommunityAddresses();
  const communities = useCommunityIdentifiers(communityAddresses);
  // the hooks read the queue's pages for a mod queue, and use the sort only to merge them: without one, they would rank
  // the queue by each community's default sort, such as hot
  const { feed, hasMore, loadMore, reset, state } = useFeed({ communities, modQueue: pendingApprovalQueue, sortType: 'new', postsPerPage: FEED_POSTS_PER_PAGE });
  return { feed, hasMore, loadMore, reset, state, communityAddresses };
};

export default useModFeed;
