import { useMemo } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import {
  useAccount,
  useAccountComments,
  useAccountCommunities,
  useAuthor,
  useAuthorComments,
  useBlock,
  useCommunities,
  useCommunity,
  type Comment,
  type Community,
} from '@bitsocial/bitsocial-react-hooks';
import { getPublishedProfileRecord } from '../lib/utils/author-profile-utils';
import { getShortDisplayAddress } from '../lib/utils/address-utils';
import { stripTripcodeProof } from '../lib/utils/tripcode-utils';
import { estimateAuthorKarma, findAuthorCommunities } from '../lib/utils/user-utils';
import type { ProfileLinkState } from '../lib/utils/view-utils';
import { useAuthorProfileAddress } from './use-author-profile-address';
import { getCommunityIdentifier, getCommunityIdentifiers } from './use-community-identifier';
import { useDefaultSubscriptionAddresses } from './use-default-subscriptions';
import { useSignIn } from './use-sign-in';

/** Whether an address has a profile: `found` once its BSIP-14 author community loads, `missing` if it has none. */
export type ProfileStatus = 'loading' | 'found' | 'missing' | 'unavailable';

export const getProfileStatus = (community: Community | undefined): ProfileStatus => {
  // A profile is the community anchored at the author's key that calls itself an author community.
  const published = getPublishedProfileRecord(community);
  if (published?.updatedAt) return published.suggested?.uiType === 'author' ? 'found' : 'missing';
  // pkc-js keeps retrying an address it cannot resolve, so a failed first load is the most that will be known.
  return community?.error || community?.firstLoadFailed ? 'missing' : 'loading';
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

  const profileCommunity = useCommunity(profileKeyAddress ? { community: getCommunityIdentifier(profileKeyAddress) } : undefined);
  const profileStatus: ProfileStatus = profileAddress.error
    ? 'unavailable'
    : !profileKeyAddress && profileAddress.state === 'succeeded'
      ? 'missing'
      : getProfileStatus(profileCommunity);
  const profile = profileStatus === 'found' ? profileCommunity : undefined;
  const publishedProfile = getPublishedProfileRecord(profile);
  const profilePosts = getPreloadedPosts(profile);

  // The account's own history, which only its own profile reads.
  const { accountComments } = useAccountComments();
  const { accountComments: oldestAccountComment } = useAccountComments({ page: 0, pageSize: 1, order: 'asc' });
  const { accountCommunities } = useAccountCommunities();

  // Another author's history, followed back from the comment the link was opened from. The history loaded before stays
  // known for the session, also when the page opens without a comment.
  const otherAuthorAddress = isOwnProfile ? undefined : authorAddress;
  const author = useAuthor(otherAuthorAddress && commentCid ? { authorAddress: otherAuthorAddress, commentCid } : undefined);
  const { authorComments } = useAuthorComments({ authorAddress: otherAuthorAddress, commentCid: otherAuthorAddress ? commentCid : undefined });

  // An author's moderated communities are found among the communities already cached for this account.
  const defaultCommunityAddresses = useDefaultSubscriptionAddresses();
  const cachedCommunityIdentifiers = useMemo(
    () => getCommunityIdentifiers([...(account?.subscriptions || []), ...defaultCommunityAddresses]),
    [account?.subscriptions, defaultCommunityAddresses],
  );
  const cachedCommunities = useCommunities({ communities: cachedCommunityIdentifiers, onlyIfCached: true }).communities?.filter(Boolean) || [];

  // Known posts and replies of another author: the history from their comments and the profile's own posts, once each.
  const knownComments = useMemo(() => {
    const byCid = new Map<string, Comment>();
    for (const comment of [...authorComments, ...profilePosts]) if (comment?.cid && !byCid.has(comment.cid)) byCid.set(comment.cid, comment);
    return [...byCid.values()];
  }, [authorComments, profilePosts]);

  // On the account's own profile, the profile's posts that this device's history does not hold, made on another device.
  const otherDevicePosts = useMemo(() => {
    if (!isOwnProfile) return [];
    const deviceCids = new Set(accountComments.map((comment) => comment?.cid).filter(Boolean));
    return profilePosts.filter((post) => post?.cid && !deviceCids.has(post.cid));
  }, [isOwnProfile, accountComments, profilePosts]);

  const otherDeviceKarma = estimateAuthorKarma(otherDevicePosts);
  const karma = isOwnProfile
    ? {
        postScore: (account?.karma?.postScore ?? 0) + otherDeviceKarma.postScore,
        replyScore: (account?.karma?.replyScore ?? 0) + otherDeviceKarma.replyScore,
      }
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

  // The profile is a community the account owns, which is not one it moderates.
  const moderatedCommunities = [
    ...new Set(isOwnProfile ? Object.keys(accountCommunities || {}) : findAuthorCommunities(authorAddress, Object.values(cachedCommunities))),
  ].filter((address) => address !== authorAddress && address !== profileKeyAddress && address !== ownProfileAddress);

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
    /** Post karma counts from 1, as on old Reddit. */
    postKarma: postScore + 1,
    commentKarma: replyScore,
    /** Posts and replies: the account's own from this device and its profile's posts from others, the known ones of another author. */
    contributions: isOwnProfile ? accountComments.length + otherDevicePosts.length : knownComments.length,
    /** The oldest known sign of the account: its oldest comment or its profile's creation. */
    oldestCommentTimestamp: accountAgeTimestamp,
    moderatedCommunities,
    commentCid,
    isOwnProfile,
    /** Another author's page, which the account can block. */
    isOtherAuthor: Boolean(authorAddress) && !isOwnProfile,
    /** The account's own profile that the default host has not created yet: creating it can be retried here. */
    canCreateProfile: isOwnProfile && signInAvailable && signedIn && !ownProfileAddress,
    /** On the account's own profile, the profile community it posts to and edits, once it has one. */
    ownProfileAddress: isOwnProfile ? ownProfileAddress || (profileStatus === 'found' ? profileKeyAddress : undefined) : undefined,
    blocked,
    block,
    unblock,
  };
};

export default useAuthorProfile;
