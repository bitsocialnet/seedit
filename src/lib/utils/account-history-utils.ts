import { type AccountPublicationsFilter, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { getProfileOrigins, isAuthorCopy, isHiddenProfileEntry } from './author-profile-utils';
import { getCommentCommunityAddress } from './comment-utils';

export const getAccountHistoryOrder = (sortType: string): 'asc' | 'desc' => (sortType === 'new' ? 'desc' : 'asc');

/** Account comments that are posts. A post has no parentCid at all, so the check cannot depend on the key being there. */
export const isAccountPost: AccountPublicationsFilter = (publication) => !(publication as Comment).parentCid;

/** Account publications that are replies. */
export const isAccountReply: AccountPublicationsFilter = (publication) => ('parentCid' in publication ? Boolean(publication.parentCid) : false);

export const getAccountHistoryPage = (currentPage: number): number => Math.max(currentPage - 1, 0);

/**
 * The account's own profile list: the posts of its profile community, which carry what every device of the account
 * posted there, and this device's history (posts still publishing, comments in other communities), each comment once,
 * in the page's order. While the profile has pages left to load, this device's comments that belong after the last
 * loaded post wait for them, so loading more only adds at the end.
 */
export const mergeProfilePostsWithAccountComments = (
  profilePosts: Comment[],
  accountComments: Comment[],
  { order, profileHasMore, profileAddress }: { order: 'asc' | 'desc'; profileHasMore: boolean; profileAddress?: string },
): Comment[] => {
  const copies = new Set(getProfileOrigins(profilePosts, profileAddress));
  const timestamp = (post: Comment) => (copies.has(post.crosspost?.cid) ? post.crosspost.comment.timestamp : undefined) ?? post.timestamp ?? 0;
  const compare = (a: Comment, b: Comment) => (order === 'desc' ? timestamp(b) - timestamp(a) : timestamp(a) - timestamp(b));
  const profileCids = new Set(profilePosts.map((post) => post?.cid).filter(Boolean));
  const lastProfilePost = profilePosts[profilePosts.length - 1];
  const deviceComments = accountComments.filter(
    (comment) =>
      comment &&
      !(comment.cid && profileCids.has(comment.cid)) &&
      !(comment.communityAddress === profileAddress && profileAddress && isHiddenProfileEntry(comment)) &&
      !(profileHasMore && lastProfilePost && compare(comment, lastProfilePost) > 0),
  );
  for (const post of deviceComments) {
    if (profileAddress && post.communityAddress === profileAddress && post.cid && isAuthorCopy(post.crosspost, profileAddress)) copies.add(post.crosspost.cid);
  }
  return [...profilePosts.filter((post) => !isHiddenProfileEntry(post)), ...deviceComments.filter((post) => !copies.has(post.cid))].sort(compare);
};

export const getOldestAccountHistoryTimestamp = (accountComments: { timestamp?: number }[] | undefined, fallbackTimestamp = Date.now() / 1000): number =>
  accountComments?.[0]?.timestamp ?? fallbackTimestamp;

export const getPublishedReplies = (comment: Comment | undefined): Comment[] => {
  const pageValues = comment?.replies?.pages ? Object.values(comment.replies.pages) : [];
  const firstPageObject = pageValues[0] as { comments?: Comment[] } | undefined;
  return firstPageObject?.comments || [];
};

export const mergeRepliesWithPendingAccountReplies = (publishedReplies: Comment[], accountReplies: Comment[]): Comment[] => {
  const replyCids = new Set(publishedReplies.map((reply) => reply?.cid));
  const accountRepliesNotYetPublished = accountReplies.filter((accountReply) => !replyCids.has(accountReply?.cid));

  return [
    // Keep the most recent unpublished account replies at the top.
    ...[...accountRepliesNotYetPublished].reverse(),
    ...publishedReplies,
  ];
};

export const filterOptimisticLocalPosts = (accountComments: Comment[], feed: Comment[], communityAddress: string, nowSeconds = Date.now() / 1000): Comment[] =>
  accountComments.filter((comment) => {
    const { cid, deleted, postCid, removed, state, timestamp } = comment || {};

    return (
      !deleted &&
      !removed &&
      timestamp > nowSeconds - 60 * 60 &&
      state === 'succeeded' &&
      cid &&
      cid === postCid &&
      getCommentCommunityAddress(comment) === communityAddress &&
      !feed.some((post) => post.cid === cid)
    );
  });
