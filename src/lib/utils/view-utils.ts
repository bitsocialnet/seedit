import { type Comment } from '@bitsocial/bitsocial-react-hooks';
import { getDirectoryCodes, isDirectoryCode, type SeeditDirectoryCode } from './directory-codes';
import { DIRECTORY_INDEX_PATH, getDirectoryAboutPath } from './community-route-utils';

export type ParamsType = {
  accountCommentIndex?: string;
  authorAddress?: string;
  commentCid?: string;
  communityAddress?: string;
  directoryCode?: string;
  timeFilterName?: string;
};

export type ViewType = 'home' | 'pending' | 'post' | 'submit' | 'community' | 'community/submit';

const sortTypes = ['/hot', '/new', '/active', '/top'];

/** Components pass `directoryCodes` from useDirectoryRegistry() so the link updates when published codes arrive. */
export const getAboutLink = (pathname: string, params: ParamsType, directoryCodes: readonly SeeditDirectoryCode[] = getDirectoryCodes()): string => {
  // some communities might use emojis in their address, so we need to decode the pathname
  const decodedPathname = decodeURIComponent(pathname);

  if (isCommunitiesDirectoryView(decodedPathname)) {
    return getDirectoryAboutPath(isDirectoryCode(params.directoryCode, directoryCodes) ? params.directoryCode : undefined);
  } else if (decodedPathname.startsWith(`/s/${params.communityAddress}/comments/${params.commentCid}`)) {
    return `/s/${params.communityAddress}/comments/${params.commentCid}/about`;
  } else if (decodedPathname.startsWith(`/s/${params.communityAddress}`)) {
    return `/s/${params.communityAddress}/about`;
  } else if (decodedPathname.startsWith('/profile')) {
    return '/profile/about';
  } else if (decodedPathname.startsWith('/u/')) {
    // a profile has no about page of its own; its sidebar is the page's
    return params.authorAddress ? getProfilePath(params.authorAddress) : '/about';
  } else if (decodedPathname.startsWith('/s/all')) {
    return '/s/all/about';
  } else {
    return '/about';
  }
};

export const isAllView = (pathname: string): boolean => {
  return pathname === '/s/all' || pathname.startsWith('/s/all/');
};

export const isAllAboutView = (pathname: string): boolean => {
  return pathname === '/s/all/about';
};

/** A profile page, /u/<address>[/<tab>]: the account's own or another author's. */
export const isAuthorView = (pathname: string): boolean => {
  return pathname.startsWith('/u/');
};

export const PROFILE_TABS = ['overview', 'submitted', 'comments', 'upvoted', 'downvoted', 'hidden', 'saved'] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];

/** The tabs only the account's own profile has, read from data kept on this device, as on Reddit. */
export const PRIVATE_PROFILE_TABS: ReadonlySet<ProfileTab> = new Set(['upvoted', 'downvoted', 'hidden', 'saved']);

export const getProfilePath = (address: string, tab: ProfileTab = 'overview'): string => (tab === 'overview' ? `/u/${address}` : `/u/${address}/${tab}`);

/** The canonical link to share a profile, which opens in the web app. */
export const getProfileUrl = (address: string): string => `https://seedit.app/#${getProfilePath(address)}`;

/** The tab of /u/<address>/<tab> or /profile/<tab>; overview for the page itself. */
export const getProfileTab = (pathname: string): ProfileTab => {
  const [, root, ...segments] = pathname.split('/');
  const segment = root === 'u' ? segments[1] : root === 'profile' ? segments[0] : undefined;
  return (PROFILE_TABS as readonly string[]).includes(segment ?? '') ? (segment as ProfileTab) : 'overview';
};

/**
 * Router state of a link to a profile: the comment it was opened from. An address without a profile still has a page,
 * the author's history followed back from that comment.
 */
export interface ProfileLinkState {
  commentCid?: string;
}

export const getProfileLinkState = (commentCid: string | undefined): ProfileLinkState | undefined => (commentCid ? { commentCid } : undefined);

export const isChangelogView = (pathname: string): boolean => {
  return pathname === '/changelog' || pathname.startsWith('/changelog#');
};

export const isCreateCommunityView = (pathname: string): boolean => {
  return pathname === '/communities/create';
};

export const isDomainView = (pathname: string): boolean => {
  return pathname.startsWith('/domain/');
};

export const isSearchView = (pathname: string): boolean => {
  // the router tolerates a trailing slash on the route, so the view flag must too
  return pathname === '/search' || pathname === '/search/';
};

export const isGoldView = (pathname: string): boolean => {
  return pathname === '/gold' || pathname.startsWith('/gold#');
};

export const isHomeView = (pathname: string): boolean => {
  if (pathname === '/') return true;

  const pathParts = pathname.split('/');
  if (pathParts.length >= 2) {
    const potentialSortType = '/' + pathParts[1];
    return sortTypes.includes(potentialSortType);
  }

  return false;
};

export const isHomeAboutView = (pathname: string): boolean => {
  return pathname === '/about' || pathname.startsWith('/about#');
};

export const isInboxView = (pathname: string): boolean => {
  return pathname.startsWith('/inbox');
};

export const isInboxCommentRepliesView = (pathname: string): boolean => {
  return pathname === `/inbox/commentreplies`;
};

export const isInboxPostRepliesView = (pathname: string): boolean => {
  return pathname === `/inbox/postreplies`;
};

export const isInboxUnreadView = (pathname: string): boolean => {
  return pathname === `/inbox/unread`;
};

export const isModView = (pathname: string): boolean => {
  return pathname === `/s/mod` || pathname.startsWith(`/s/mod/`);
};

/** The s/mod queue of posts and replies held for approval. */
export const MOD_QUEUE_PATH = '/s/mod/pending';

export const isModQueueView = (pathname: string): boolean => pathname === MOD_QUEUE_PATH;

export const isPendingPostView = (pathname: string, params: ParamsType): boolean => {
  return pathname === `/profile/${params.accountCommentIndex}`;
};

/** The /profile/<page> routes; any other /profile/<segment> is the pending page of an account comment. */
export const PROFILE_PAGE_SEGMENTS: ReadonlySet<string> = new Set(['about', 'upvoted', 'downvoted', 'hidden', 'saved', 'comments', 'submitted']);

/** Like isPendingPostView, for code outside the routes, which has no route params. Routes match regardless of case. */
export const isPendingPostPath = (pathname: string): boolean => {
  const segment = pathname.match(/^\/profile\/([^/]+)\/?$/i)?.[1];
  return segment !== undefined && !PROFILE_PAGE_SEGMENTS.has(segment.toLowerCase());
};

export interface RenderedPendingPost {
  accountId?: string;
  publishAttemptId?: string;
  accountCommentIndex?: string;
  key?: string;
}

// Posts to the same community can share a second. Use the original publication fields that
// survive assignment of a CID, ignoring the mutable account index and display metadata.
export const getPendingPostKey = (accountComment?: Comment): string | undefined => {
  if (accountComment?.timestamp === undefined) return undefined;
  const { title, content, link } = accountComment.original ?? accountComment;
  return JSON.stringify([accountComment.communityAddress, accountComment.timestamp, accountComment.parentCid, title, content, link]);
};

// abandoning a pending post deletes its account comment, so the post page that rendered it must go back
// instead of showing not found, also when a later account comment shifted into the same index
export const getPendingPostRedirect = (
  rendered: RenderedPendingPost,
  current: RenderedPendingPost,
  isValidAccountCommentIndex: boolean,
): 'back' | 'not-found' | undefined => {
  const wasRenderedHere = rendered.key !== undefined && rendered.accountCommentIndex === current.accountCommentIndex;
  // A newly published row loses its local ID. Compare the original fields only across that transition or on legacy rows.
  const samePost = rendered.publishAttemptId && current.publishAttemptId ? rendered.publishAttemptId === current.publishAttemptId : rendered.key === current.key;
  if (isValidAccountCommentIndex && (!wasRenderedHere || (rendered.accountId === current.accountId && samePost))) {
    return undefined;
  }
  return wasRenderedHere ? 'back' : 'not-found';
};

export const isPostPageView = (pathname: string, params: ParamsType): boolean => {
  // some communities might use emojis in their address, so we need to decode the pathname
  const decodedPathname = decodeURIComponent(pathname);
  return params.communityAddress && params.commentCid ? decodedPathname.startsWith(`/s/${params.communityAddress}/comments/${params.commentCid}`) : false;
};

export const isPostPageAboutView = (pathname: string, params: ParamsType): boolean => {
  return params.communityAddress && params.commentCid ? pathname.startsWith(`/s/${params.communityAddress}/comments/${params.commentCid}/about`) : false;
};

export const isPostContextView = (pathname: string, params: ParamsType, search: string): boolean => {
  if (!params.communityAddress || !params.commentCid) return false;

  const decodedPathname = decodeURIComponent(pathname);
  const expectedPathBase = `/s/${params.communityAddress}/comments/${params.commentCid}`;

  if (!decodedPathname.startsWith(expectedPathBase)) return false;

  const searchParams = new URLSearchParams(search);
  const context = searchParams.get('context');

  return context !== null && !isNaN(Number(context));
};

/** The /profile routes: the pending page of an account comment, and the redirects to the account's own profile. */
export const isProfileView = (pathname: string): boolean => {
  return pathname.startsWith(`/profile`);
};

/** The account's hidden comments, which only its own profile lists. */
export const isProfileHiddenView = (pathname: string): boolean => {
  return (isAuthorView(pathname) || isProfileView(pathname)) && getProfileTab(pathname) === 'hidden';
};

export const isSettingsView = (pathname: string): boolean => {
  return (
    pathname === '/settings' ||
    pathname === '/settings/advanced' ||
    pathname === '/settings/p2p-stats' ||
    pathname === '/settings/content-options' ||
    (import.meta.env.DEV && pathname === '/settings/debug') ||
    pathname === '/settings/account-data'
  );
};

export const isSettingsAdvancedView = (pathname: string): boolean => {
  return pathname === '/settings/advanced';
};

export const isSettingsP2pStatsView = (pathname: string): boolean => {
  return pathname === '/settings/p2p-stats';
};

export const isSettingsContentOptionsView = (pathname: string): boolean => {
  return pathname === '/settings/content-options';
};

export const isSettingsDebugView = (pathname: string): boolean => {
  return import.meta.env.DEV && pathname === '/settings/debug';
};

export const isSettingsAccountDataView = (pathname: string): boolean => {
  return pathname === '/settings/account-data';
};

export const isSubmitView = (pathname: string): boolean => {
  return pathname.endsWith('/submit');
};

export const isCommunityView = (pathname: string, params: ParamsType): boolean => {
  // some communities might use emojis in their address, so we need to decode the pathname
  const decodedPathname = decodeURIComponent(pathname);
  return params.communityAddress ? decodedPathname.startsWith(`/s/${params.communityAddress}`) : false;
};

export const isCommunityAboutView = (pathname: string, params: ParamsType): boolean => {
  return params.communityAddress ? pathname.startsWith(`/s/${params.communityAddress}/about`) : false;
};

export const isCommunitySettingsView = (pathname: string, params: ParamsType): boolean => {
  return params.communityAddress ? pathname === `/s/${params.communityAddress}/settings` || pathname === `/s/${params.communityAddress}/settings/editor` : false;
};

export const isCommunitySubmitView = (pathname: string, params: ParamsType): boolean => {
  return params.communityAddress ? pathname === `/s/${params.communityAddress}/submit` : false;
};

export const isCommunitiesView = (pathname: string): boolean => {
  return pathname.startsWith('/communities');
};

export const isCommunitiesSubscriberView = (pathname: string): boolean => {
  return pathname === '/communities/subscriber';
};

export const isCommunitiesModeratorView = (pathname: string): boolean => {
  return pathname === '/communities/moderator';
};

export const isCommunitiesAdminView = (pathname: string): boolean => {
  return pathname === '/communities/admin';
};

export const isCommunitiesOwnerView = (pathname: string): boolean => {
  return pathname === '/communities/owner';
};

export const isCommunitiesDirectoryView = (pathname: string): boolean => {
  return pathname === DIRECTORY_INDEX_PATH || pathname.startsWith(`${DIRECTORY_INDEX_PATH}/`);
};

export const isCommunitiesDirectoryAboutView = (pathname: string): boolean => {
  return isCommunitiesDirectoryView(pathname) && pathname.endsWith('/about');
};
