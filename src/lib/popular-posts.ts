import type { Comment } from '@bitsocial/bitsocial-react-hooks';

// Ported from 5chan's Popular Threads (src/lib/popular-threads.ts), for seedit's communities: a text post can be
// popular too, so a post needs no thumbnail, and only posts sharing a link count as the same pick.

export const MAX_POPULAR_POSTS = 8;
// Each page load samples the card from the most popular communities, so a refresh rotates posts without surfacing
// communities that have gone quiet.
const CANDIDATE_POOL_SIZE = MAX_POPULAR_POSTS * 2;
// Activity relevance halves every 3 days.
const HALF_LIFE_SECONDS = 72 * 3600;

export type PopularPostCandidate = {
  post: Comment;
  score: number;
};

export type CommunityPosts = {
  address: string;
  /** The community's preloaded posts, or undefined while it has not loaded. */
  posts: Comment[] | undefined;
};

/**
 * Time-decayed popularity: the reply count divided by the age of the latest activity, so a stale post with many old
 * replies loses to a newer post with a few recent ones.
 */
export const popularityScore = (post: Comment, nowSeconds: number): number => {
  const lastActivity = post.lastReplyTimestamp ?? post.timestamp ?? 0;
  const ageSeconds = Math.max(0, nowSeconds - lastActivity);
  const replies = post.replyCount ?? 0;
  return Math.max(replies, 0.1) / (1 + ageSeconds / HALF_LIFE_SECONDS);
};

const isEligiblePost = ({ cid, deleted, locked, pinned, removed, title }: Comment) => Boolean(cid && title) && !deleted && !removed && !locked && !pinned;

const byScoreDescending = (a: PopularPostCandidate, b: PopularPostCandidate) => b.score - a.score;

/**
 * Each community's most popular post, most popular first. A community whose best post links what a more popular
 * community's pick links falls back to its next best post.
 */
export const getCommunityTopPosts = (communities: CommunityPosts[], scoreTimestamp: number): PopularPostCandidate[] => {
  // One address listed twice is the same community, and contributes one post.
  const seenAddresses = new Set<string>();
  const rankedCommunityPosts = communities.flatMap(({ address, posts }) => {
    if (!address || !posts || seenAddresses.has(address)) return [];
    seenAddresses.add(address);
    const ranked = posts
      .filter(isEligiblePost)
      .map((post) => ({ post, score: popularityScore(post, scoreTimestamp) }))
      .sort(byScoreDescending);
    return ranked.length ? [ranked] : [];
  });
  rankedCommunityPosts.sort((a, b) => byScoreDescending(a[0], b[0]));

  const selectedLinks = new Set<string>();
  const topPosts: PopularPostCandidate[] = [];
  for (const ranked of rankedCommunityPosts) {
    const topPost = ranked.find(({ post }) => !post.link || !selectedLinks.has(post.link));
    if (topPost) {
      topPosts.push(topPost);
      if (topPost.post.link) selectedLinks.add(topPost.post.link);
    }
  }
  return topPosts.sort(byScoreDescending);
};

const shuffle = <T>(items: T[]): T[] => {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
};

/** The top of the ranking in random order; the card shows the first posts of it. */
export const getPopularPostPool = (topPosts: PopularPostCandidate[]): PopularPostCandidate[] => shuffle(topPosts.slice(0, CANDIDATE_POOL_SIZE));

/** The posts the card shows, most popular first. */
export const toPopularPosts = (candidates: PopularPostCandidate[]): Comment[] =>
  candidates
    .slice(0, MAX_POPULAR_POSTS)
    .sort(byScoreDescending)
    .map(({ post }) => post);
