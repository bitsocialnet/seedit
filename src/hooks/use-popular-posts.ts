import { useEffect, useState } from 'react';
import { type Comment, type Community, getPreloadedPostSortType } from '@bitsocial/bitsocial-react-hooks';
import { getCommunityTopPosts, getPopularPostPool, MAX_POPULAR_POSTS, toPopularPosts, type PopularPostCandidate } from '../lib/popular-posts';
import useCommunitiesLoadingStartTimestamps from '../stores/use-communities-loading-start-timestamps-store';

// Ported from 5chan's usePopularPosts, which fills its home page's Popular Threads box.
const COMMUNITY_LOADING_TIMEOUT_SECONDS = 30;
// Once the card can be filled, stop waiting for communities still loading after this long, so one slow or offline
// community cannot hold the card back.
const FILLED_CARD_COMMUNITY_WAIT_SECONDS = 8;

type PopularPostsCacheEntry = {
  // Fixed per page load, so the ranking does not drift while communities load.
  scoreTimestamp: number;
  posts: Comment[];
  revealed: boolean;
};

const popularPostsCache = new Map<string, PopularPostsCacheEntry>();

const getCacheEntry = (inputKey: string): PopularPostsCacheEntry => {
  let entry = popularPostsCache.get(inputKey);
  if (!entry) {
    entry = { scoreTimestamp: Math.floor(Date.now() / 1000), posts: [], revealed: false };
    popularPostsCache.set(inputKey, entry);
  }
  return entry;
};

const isCommunityStillLoading = (community: Community | undefined, loadingStartTimestamp: number | undefined, nowSeconds: number, timeoutSeconds: number) => {
  if (community?.updatedAt) return false;
  if (!loadingStartTimestamp) return true;
  return nowSeconds - loadingStartTimestamp < timeoutSeconds;
};

/** The current time in seconds, ticking every five seconds while asked to. */
const useTickingSeconds = (isTicking: boolean) => {
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!isTicking) return;
    const interval = setInterval(() => setNowSeconds(Math.floor(Date.now() / 1000)), 5000);
    return () => clearInterval(interval);
  }, [isTicking]);
  return nowSeconds;
};

/**
 * Ranks each community's most popular post once the communities have loaded, then shows a random sample from the top
 * of that ranking, one post per community. Waiting matters: communities load in a fixed order, so revealing the first
 * to arrive would show the same communities on every visit. The revealed posts stay until the page reloads or the
 * communities change, so posts never disappear during background loads or repeat navigation.
 */
const usePopularPosts = (communities: Array<Community | undefined>, communityAddresses: string[]) => {
  const inputKey = [...communityAddresses].sort().join(',');
  const cacheEntry = getCacheEntry(inputKey);
  const { revealed, scoreTimestamp } = cacheEntry;

  const nowSeconds = useTickingSeconds(!revealed);
  const loadingStartTimestamps = useCommunitiesLoadingStartTimestamps(communityAddresses);

  const getTopPosts = (): PopularPostCandidate[] => {
    if (revealed) return [];
    const communityPosts = communityAddresses.map((address, index) => {
      // A community preloads one page of posts under whichever sort it chooses, not always hot.
      const community = communities[index];
      const preloadedSortType = getPreloadedPostSortType(community);
      const comments = (preloadedSortType ? community?.posts?.pages?.[preloadedSortType]?.comments : undefined) as Record<string, Comment> | undefined;
      return { address, posts: comments ? Object.values(comments) : undefined };
    });
    return getCommunityTopPosts(communityPosts, scoreTimestamp);
  };
  const topPosts = getTopPosts();

  const waitSeconds = topPosts.length >= MAX_POPULAR_POSTS ? FILLED_CARD_COMMUNITY_WAIT_SECONDS : COMMUNITY_LOADING_TIMEOUT_SECONDS;
  const hasPendingCommunities = communityAddresses.some((_, index) =>
    isCommunityStillLoading(communities[index], loadingStartTimestamps[index], nowSeconds, waitSeconds),
  );

  if (!revealed && !hasPendingCommunities && topPosts.length > 0) {
    cacheEntry.posts = toPopularPosts(getPopularPostPool(topPosts));
    cacheEntry.revealed = true;
  }

  // Not loading and nothing revealed means no community had a post to rank: the caller has nothing to show.
  const isLoading = !cacheEntry.revealed && hasPendingCommunities;
  return { popularPosts: cacheEntry.revealed ? cacheEntry.posts : [], isLoading };
};

export const clearPopularPostsCacheForTest = () => popularPostsCache.clear();

export default usePopularPosts;
