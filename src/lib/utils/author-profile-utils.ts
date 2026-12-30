import type { Comment, Community } from '@bitsocial/bitsocial-react-hooks';
import { getPkcAddressFromPublicKey } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-address.js';

const KEY_ADDRESS = /^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/;
export const isAuthorKey = (address?: string): address is string => Boolean(address && KEY_ADDRESS.test(address));

/** The record retained by pkc-js after verification, before account edits overlay the hook result. */
export const getPublishedProfileRecord = (community: Community | undefined) => community?.raw?.communityIpfs;

export const getProfileSigner = (signature: Comment['signature']): string | undefined => {
  const key = signature?.publicKey;
  if (signature?.type !== 'ed25519' || typeof key !== 'string' || !/^[A-Za-z0-9+/]{43}=?$/.test(key)) return undefined;
  try {
    return getPkcAddressFromPublicKey(key);
  } catch {
    return undefined;
  }
};

export const isAuthorCopy = (crosspost: Comment['crosspost'], profileAddress?: string) =>
  Boolean(profileAddress && crosspost?.cid && getProfileSigner(crosspost.comment?.signature) === profileAddress);

export const isHiddenProfileEntry = (post: Comment) => Boolean(post.removed || post.deleted || post.edit?.deleted || post.purged);

/** Only votes on confirmed originals count, once each, even when a profile contains duplicate copies. */
export const getProfileOrigins = (posts: Comment[], profileAddress?: string): string[] => {
  const cids = new Set<string>();
  for (const post of posts) {
    if (!isHiddenProfileEntry(post) && isAuthorCopy(post.crosspost, profileAddress)) cids.add(post.crosspost.cid);
  }
  return [...cids];
};

export const getVerifiedOrigins = (comments: (Comment | undefined)[]) =>
  comments.flatMap((comment) => {
    const update = comment?.raw?.commentUpdate;
    if (!comment?.cid || update?.cid !== comment.cid || isHiddenProfileEntry(update) || update.pendingApproval) return [];
    // The hooks also overlay local vote and moderation drafts. Only the original signed counts belong here.
    return [{ parentCid: comment.parentCid, upvoteCount: update.upvoteCount, downvoteCount: update.downvoteCount }];
  });

/** An omitted name lookup and a failed resolver say nothing about the author's key. Cache only actual key lookups. */
const missingKey = (address: string) => 'seedit-profile-missing-' + address;
const day = 24 * 60 * 60 * 1000;
export const isMissingProfileCached = (address: string) => {
  try {
    return Number(localStorage.getItem(missingKey(address))) > Date.now();
  } catch {
    return false;
  }
};

export const cacheProfileStatus = (address: string, found: boolean) => {
  try {
    // Positive records, including their verified metadata and posts, are cached by useCommunity.
    if (found) localStorage.removeItem(missingKey(address));
    else localStorage.setItem(missingKey(address), String(Date.now() + day));
  } catch {
    // A storage-restricted browser can still resolve a profile on each visit.
  }
};
