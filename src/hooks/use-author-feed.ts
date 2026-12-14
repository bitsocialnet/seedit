import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuthorComments, useFeed, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { mergeProfilePostsWithAccountComments } from '../lib/utils/account-history-utils';
import type { ProfileLinkState } from '../lib/utils/view-utils';
import { useProfileCommentCid, type ProfileStatus } from './use-author-profile';
import type { AuthorProfileResolution } from './use-author-profile-address';
import { getCommunityIdentifiers } from './use-community-identifier';

export type AuthorFeedTab = 'overview' | 'submitted' | 'comments';

const noComments: (Comment | undefined)[] = [];

/**
 * Another author's posts and replies for a tab of their profile at /u/:authorAddress. Overview and posts list the posts
 * made to their profile community once it loads. Their comments elsewhere, and everything while the profile loads or
 * when the address has none, come from their history followed back from the comment the profile link was opened from
 * (router state).
 */
const useAuthorFeed = (tab: AuthorFeedTab, profileStatus: ProfileStatus, profileResolution: AuthorProfileResolution) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { authorAddress } = useParams();
  const commentCid = useProfileCommentCid();
  const profileAddress = profileResolution.address;

  const { authorComments, error: historyError, lastCommentCid, hasMore: historyHasMore, loadMore: loadMoreHistory } = useAuthorComments({ commentCid, authorAddress });
  // Without a comment the history cannot start, which the hooks report as an error that says nothing to the reader.
  const authorError = (commentCid ? historyError : undefined) || profileResolution.error;

  const showsProfilePosts = profileStatus === 'found' && tab !== 'comments';
  const profileCommunities = useMemo(() => (showsProfilePosts ? getCommunityIdentifiers([profileAddress]) : []), [showsProfilePosts, profileAddress]);
  const profileFeed = useFeed({ communities: profileCommunities, sortType: 'new' });

  const profilePosts = useMemo(
    () => mergeProfilePostsWithAccountComments(profileFeed.feed, [], { order: 'desc', profileHasMore: false, profileAddress }),
    [profileFeed.feed, profileAddress],
  );

  const prevErrorMessageRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (authorError && authorError.message !== prevErrorMessageRef.current) {
      console.log(authorError);
      prevErrorMessageRef.current = authorError.message;
    }
  }, [authorError]);

  const historyComments = useMemo(() => {
    if (tab === 'comments') return authorComments?.filter((comment) => comment && comment.parentCid) || noComments;
    if (tab === 'submitted') return authorComments?.filter((comment) => comment && !comment.parentCid) || noComments;
    return authorComments || noComments;
  }, [authorComments, tab]);

  // Follow the author's latest comment, so the history starts from their newest one; the URL stays the profile's.
  useEffect(() => {
    if (authorAddress && lastCommentCid && commentCid && lastCommentCid !== commentCid) {
      navigate(
        { pathname: location.pathname, search: location.search, hash: location.hash },
        { replace: true, state: { ...(location.state as ProfileLinkState | null), commentCid: lastCommentCid } },
      );
    }
  }, [authorAddress, lastCommentCid, commentCid, navigate, location.pathname, location.search, location.hash, location.state]);

  const hasHistory = Boolean(commentCid || authorComments?.length);

  if (showsProfilePosts) {
    return {
      source: 'profile' as const,
      comments: profilePosts as (Comment | undefined)[],
      hasMore: profileFeed.hasMore,
      loadMore: profileFeed.loadMore,
      error: profileFeed.error,
      shouldShowError: Boolean(profileFeed.error?.message && profileFeed.feed.length === 0),
      isMissingProfile: false,
    };
  }
  return {
    source: hasHistory ? ('history' as const) : ('none' as const),
    // The history can hold places for comments that have not loaded.
    comments: historyComments,
    // Until the profile loads there may still be posts to show.
    hasMore: hasHistory ? historyHasMore : profileStatus === 'loading',
    loadMore: loadMoreHistory,
    error: authorError,
    // only show backend errors if the user gets no data
    shouldShowError: Boolean(authorError?.message && historyComments.length === 0),
    /** Neither a profile nor a comment to follow the author's history from. */
    isMissingProfile: profileStatus === 'missing' && !hasHistory,
  };
};

export default useAuthorFeed;
