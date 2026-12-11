import { useMemo } from 'react';
import { type Comment, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { getPublishedProfileRecord } from '../lib/utils/author-profile-utils';
import { getPkcAddressFromPublicKey } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-address.js';

/** Read a known BSIP-14 profile without probing peers for every author in a feed. */
export const useAuthorProfileAvatar = (comment: Comment) => {
  const publicKey = comment.signature?.type === 'ed25519' ? comment.signature.publicKey : undefined;
  const pseudonymityMode = comment.pseudonymityMode;
  const signerAddress = useMemo(() => {
    // Pseudonymous comments are signed by a community-held alias, not the author's profile key.
    if (typeof publicKey !== 'string' || !/^[A-Za-z0-9+/]{43}=?$/.test(publicKey) || pseudonymityMode) return undefined;
    try {
      return getPkcAddressFromPublicKey(publicKey);
    } catch {
      return undefined;
    }
  }, [publicKey, pseudonymityMode]);
  const profile = useCommunity(signerAddress ? { community: { publicKey: signerAddress }, onlyIfCached: true } : undefined);
  const published = getPublishedProfileRecord(profile);
  const avatarUrl =
    published?.updatedAt && published.suggested?.uiType === 'author' && typeof published.suggested.avatarUrl === 'string' ? published.suggested.avatarUrl : undefined;
  return { address: signerAddress || comment.author?.address, avatarUrl };
};
