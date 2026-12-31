import { useEffect, useMemo } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import {
  useAccount,
  useAccountComments,
  useAuthor,
  useAuthorComments,
  useBlock,
  useComments,
  useCommunity,
  useFeed,
  type Comment,
  type Community,
} from '@bitsocial/bitsocial-react-hooks';
import useCommunitiesStore from '@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js';
import { hasProfileRpc, useHasLocalProfile } from '../stores/use-profile-store';
import {
  cacheProfileStatus,
  getProfileOrigins,
  getPublishedProfileRecord,
  getVerifiedOrigins,
  isAuthorKey,
  isHiddenProfileEntry,
  isMissingProfileCached,
} from '../lib/utils/author-profile-utils';
import { getShortDisplayAddress } from '../lib/utils/address-utils';
import { stripTripcodeProof } from '../lib/utils/tripcode-utils';
import { estimateAuthorKarma } from '../lib/utils/user-utils';
import { isModeratorRole } from '../lib/utils/post-utils';
import type { ProfileLinkState } from '../lib/utils/view-utils';
import { useAuthorProfileAddress } from './use-author-profile-address';
import { getCommunityIdentifier, getCommunityIdentifiers } from './use-community-identifier';
import { useSignIn } from './use-sign-in';
import useVisibleAccountCommunities from './use-visible-account-communities';

/** Whether an address has a profile: `found` once its BSIP-14 author community loads, `missing` if it has none. */
export type ProfileStatus = 'loading' | 'found' | 'missing' | 'unavailable';

export const getProfileStatus = (community: Community | undefined): ProfileStatus => {
  // A profile is the community anchored at the author's key that calls itself an author community.
  const published = getPublishedProfileRecord(community);
  if (published?.updatedAt) return published.suggested?.uiType === 'author' ? 'found' : 'missing';
  // A temporary network failure cannot establish a missing profile. Leave the key eligible for another lookup.
  return community?.error || community?.firstLoadFailed ? 'unavailable' : 'loading';
};

/** The comment a profile link was opened from (its router state), where the author's history starts. */
export const useProfileCommentCid = (): string | undefined => {
  const commentCid = (useLocation().state as ProfileLinkState | null)?.commentCid;
  return typeof commentCid === 'string' && commentCid ? commentCid : undefined;
};

const isAccountAddress = (account: ReturnType<typeof useAccount>, profileAddress: string | undefined, address: string | undefined) =>
  Boolean(address && (address === profileAddress || address === account?.author?.address || address === account?.signer?.address));

/**
 * The address of the account's own profile: its profile's (BSIP-14), or its key's, where the profile is anchored,
 * before it has one. Undefined while the account loads.
 */
export const useOwnProfileAddress = (): string | undefined => {
  const account = useAccount();
  const { profileAddress } = useSignIn();
  return profileAddress || account?.signer?.address || account?.author?.address;
};

/** Whether the address is the account's own profile, by its profile's address or the account's own. */
export const useIsOwnProfile = (address: string | undefined): boolean => {
  const account = useAccount();
  const { profileAddress } = useSignIn();
  return isAccountAddress(account, profileAddress, address);
};

/** The posts of a profile community's preloaded first page, which arrive with the community itself. */
const getPreloadedPosts = (community: Community | undefined): Comment[] => {
  const pages = community?.posts?.pages as Record<string, { comments?: Comment[] }> | undefined;
  return pages?.new?.comments ?? Object.values(pages ?? {})[0]?.comments ?? [];
};

// A bookmark has no comment for useAuthor. Match the profile's already resolved identity against the
// newest cached record for each community, including revocations under a different alias.
const useBookmarkedRoles = (key?: string, name?: string) => {
  const records = useCommunitiesStore(({ communities }: { communities: Record<string, Community> }) => (key ? communities : undefined));
  return useMemo(() => {
    if (!key || !records) return [];
    const latest = new Map<string, Community>();
    for (const community of Object.values(records)) {
      const id = community?.publicKey || community?.address;
      if (!id || id === key) continue;
      const previous = latest.get(id);
      if (!previous || (community.updatedAt ?? 0) > (previous.updatedAt ?? 0)) latest.set(id, community);
    }
    return [...latest].flatMap(([id, community]) => {
      const roles = community.roles;
      const hasRole = (address?: string) => address && roles && Object.hasOwn(roles, address) && isModeratorRole(roles[address]?.role);
      if (!hasRole(key) && !hasRole(name)) return [];
      const address = community.nameResolved === true ? community.name : community.address;
      return [community.nameResolved === false ? id : address || id];
    });
  }, [records, key, name]);
};

/**
 * Who the profile page at /u/:authorAddress shows: the account's own, from what this device keeps, or another author's,
 * from their profile community and, without one, from their comment history. Both interfaces read it, so the name,
 * karma, age and moderated communities agree.
 */
const useAuthorProfile = () => {
  const { authorAddress } = useParams();
  const commentCid = useProfileCommentCid();
  const account = useAccount();
  const { available: signInAvailable, signedIn, profileAddress: ownProfileAddress } = useSignIn();
  const profileAddress = useAuthorProfileAddress(authorAddress);
  const profileKeyAddress = profileAddress.address;
  const isOwnProfile = isAccountAddress(account, ownProfileAddress, profileKeyAddress);
  const { blocked, unblock, block } = useBlock({ address: authorAddress });

  const localProfile = useHasLocalProfile(account);
  const cachedMiss = useMemo(() => Boolean(!isOwnProfile && profileKeyAddress && isMissingProfileCached(profileKeyAddress)), [isOwnProfile, profileKeyAddress]);
  const profileCommunity = useCommunity(
    profileKeyAddress ? { community: getCommunityIdentifier(profileKeyAddress), ...(cachedMiss ? { onlyIfCached: true } : {}) } : undefined,
  );
  const profileStatus: ProfileStatus = profileAddress.error
    ? 'unavailable'
    : !profileKeyAddress && profileAddress.state === 'succeeded'
      ? 'missing'
      : cachedMiss && !getPublishedProfileRecord(profileCommunity)?.updatedAt
        ? 'missing'
        : getProfileStatus(profileCommunity);
  useEffect(() => {
    if (!profileKeyAddress || isOwnProfile || profileAddress.error) return;
    if (profileStatus === 'found') cacheProfileStatus(profileKeyAddress, true);
    if (!cachedMiss && profileStatus === 'missing') cacheProfileStatus(profileKeyAddress, false);
  }, [cachedMiss, profileAddress.error, profileKeyAddress, isOwnProfile, profileStatus]);
  const profile = profileStatus === 'found' ? profileCommunity : undefined;
  const publishedProfile = getPublishedProfileRecord(profile);
  // Subscribe to the same pages as the profile feed. Additional pages count as the reader scrolls.
  const profileCommunities = useMemo(() => (profileStatus === 'found' ? getCommunityIdentifiers([profileKeyAddress]) : []), [profileStatus, profileKeyAddress]);
  const { feed } = useFeed({ communities: profileCommunities, sortType: 'new' });
  const profilePosts = useMemo(() => {
    const byCid = new Map<string, Comment>();
    for (const post of [...getPreloadedPosts(profile), ...feed]) if (post?.cid) byCid.set(post.cid, post);
    return [...byCid.values()].filter((post) => !isHiddenProfileEntry(post));
  }, [profile, feed]);
  const originCids = useMemo(() => getProfileOrigins(profilePosts, profileKeyAddress), [profilePosts, profileKeyAddress]);
  // Visible crossposts load their origins. Reading the cache avoids a burst of lookups for every offscreen post.
  const { comments: origins } = useComments({ commentCids: originCids, onlyIfCached: true });

  // The account's own history, which only its own profile reads.
  const { accountComments } = useAccountComments();
  const { accountComments: oldestAccountComment } = useAccountComments({ page: 0, pageSize: 1, order: 'asc' });
  const { accountCommunities } = useVisibleAccountCommunities();

  // Another author's history, followed back from the comment the link was opened from. The history loaded before stays
  // known for the session, also when the page opens without a comment.
  const otherAuthorAddress = isOwnProfile ? undefined : authorAddress;
  const author = useAuthor(otherAuthorAddress && commentCid ? { authorAddress: otherAuthorAddress, commentCid } : undefined);
  const bookmarkKey =
    otherAuthorAddress && !commentCid && !profileAddress.error && profileAddress.state === 'succeeded' && isAuthorKey(profileKeyAddress) ? profileKeyAddress : undefined;
  const bookmarkedRoles = useBookmarkedRoles(bookmarkKey, otherAuthorAddress?.includes('.') ? otherAuthorAddress : undefined);
  const { authorComments } = useAuthorComments({ authorAddress: otherAuthorAddress, commentCid: otherAuthorAddress ? commentCid : undefined });

  // Known posts and replies of another author: the history from their comments and the profile's own posts, once each.
  const knownComments = useMemo(() => {
    const byCid = new Map<string, Comment>();
    const copied = new Set(originCids);
    for (const comment of [...profilePosts, ...authorComments]) {
      if (comment?.cid && !byCid.has(comment.cid) && !copied.has(comment.cid)) byCid.set(comment.cid, comment);
    }
    return [...byCid.values()];
  }, [authorComments, profilePosts, originCids]);

  const ownContributions = useMemo(() => {
    if (!isOwnProfile) return 0;
    const copied = new Set(originCids);
    const cids = new Set(profilePosts.map((post) => post.cid));
    let pending = 0;
    for (const post of accountComments) {
      if (!post.cid) pending++;
      else if (!copied.has(post.cid)) cids.add(post.cid);
    }
    return cids.size + pending;
  }, [isOwnProfile, accountComments, originCids, profilePosts]);

  // BSIP-14 only counts votes confirmed by the original communities. Votes on copies are unrelated.
  const hasProfile = Boolean(profile || (isOwnProfile && (ownProfileAddress || localProfile)));
  const karma = hasProfile
    ? estimateAuthorKarma(getVerifiedOrigins(origins))
    : isOwnProfile
      ? { postScore: account?.karma?.postScore ?? 0, replyScore: account?.karma?.replyScore ?? 0 }
      : estimateAuthorKarma(knownComments);
  const { postScore, replyScore } = karma;
  const knownTimestamps = isOwnProfile ? [(oldestAccountComment[0] as { timestamp?: number } | undefined)?.timestamp] : knownComments.map(({ timestamp }) => timestamp);
  // The profile's creation dates the account when nothing older is known.
  const timestamps = [...knownTimestamps, publishedProfile?.createdAt].filter((timestamp): timestamp is number => typeof timestamp === 'number' && timestamp > 0);
  const accountAgeTimestamp = timestamps.length ? Math.min(...timestamps) : undefined;

  const ownDisplayName = stripTripcodeProof(account?.author?.displayName);
  const profileTitle = typeof publishedProfile?.title === 'string' ? publishedProfile.title.trim() : '';
  const otherAuthor = author?.author ?? knownComments.find((comment) => comment.author?.address === authorAddress)?.author;
  const displayName = (isOwnProfile ? ownDisplayName || profileTitle : profileTitle || stripTripcodeProof(otherAuthor?.displayName)) || undefined;
  const shortAddress: string | undefined =
    (isOwnProfile ? account?.author?.shortAddress : otherAuthor?.shortAddress) || getShortDisplayAddress(authorAddress) || undefined;

  // The hook matches verified names and keys against the latest known community records.
  // An empty list means no known roles. Exclude the profile community itself, including aliases.
  const communities = isOwnProfile
    ? Object.keys(accountCommunities || {})
    : bookmarkKey
      ? bookmarkedRoles
      : author.knownCommunityRoles
          .filter(({ communityPublicKey }) => !communityPublicKey || communityPublicKey !== profileKeyAddress)
          .map(({ communityAddress }) => communityAddress);
  const moderatedCommunities = [...new Set(communities)].filter((address) => address !== authorAddress && address !== profileKeyAddress && address !== ownProfileAddress);

  return {
    address: authorAddress,
    shortAddress,
    displayName,
    /** The profile's about text. */
    description: typeof publishedProfile?.description === 'string' ? publishedProfile.description : undefined,
    avatarUrl: typeof publishedProfile?.suggested?.avatarUrl === 'string' ? publishedProfile.suggested.avatarUrl : undefined,
    bannerUrl: typeof publishedProfile?.suggested?.bannerUrl === 'string' ? publishedProfile.suggested.bannerUrl : undefined,
    profileStatus,
    profileResolution: profileAddress,
    postKarma: hasProfile ? postScore : postScore + 1,
    commentKarma: replyScore,
    karmaByCommunity: isOwnProfile ? account?.karmaByCommunity : undefined,
    /** Posts and replies: the account's own from this device and its profile's posts from others, the known ones of another author. */
    contributions: isOwnProfile ? ownContributions : knownComments.length,
    /** The oldest known sign of the account: its oldest comment or its profile's creation. */
    oldestCommentTimestamp: accountAgeTimestamp,
    moderatedCommunities,
    commentCid,
    isOwnProfile,
    /** A default host can keep an encrypted key. Its signed-out browsing account stays hidden. */
    localAccountId: isOwnProfile && !signedIn && !signInAvailable ? account?.id : undefined,
    /** Another author's page, which the account can block. */
    isOtherAuthor: Boolean(authorAddress) && !isOwnProfile,
    /** The account's own profile that the default host has not created yet: creating it can be retried here. */
    canCreateProfile: isOwnProfile && signInAvailable && signedIn && !ownProfileAddress && !localProfile,
    canCreateLocalProfile: isOwnProfile && (!signedIn || !signInAvailable) && hasProfileRpc(account) && !localProfile,
    localProfileStarted: isOwnProfile && localProfile ? (profileCommunity?.started ?? (profileStatus === 'missing' ? false : undefined)) : undefined,
    /** On the account's own profile, the profile community it posts to and edits, once it has one. */
    ownProfileAddress: isOwnProfile ? ownProfileAddress || (localProfile || profileStatus === 'found' ? profileKeyAddress : undefined) : undefined,
    blocked,
    block,
    unblock,
  };
};

export default useAuthorProfile;
