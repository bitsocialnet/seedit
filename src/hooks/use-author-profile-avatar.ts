import { useMemo } from 'react';
import { type Comment, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { getPublishedProfileRecord, getProfileSigner } from '../lib/utils/author-profile-utils';

/** Read a known BSIP-14 profile without probing peers for every author in a feed. */
export const useAuthorProfileAvatar = (comment: Comment) => {
  // Pseudonymous comments are signed by a community-held alias, not the author's profile key.
  const { signature, pseudonymityMode } = comment;
  const signerAddress = useMemo(() => (pseudonymityMode ? undefined : getProfileSigner(signature)), [signature, pseudonymityMode]);
  const profile = useCommunity(signerAddress ? { community: { publicKey: signerAddress }, onlyIfCached: true } : undefined);
  const published = getPublishedProfileRecord(profile);
  const avatarUrl =
    published?.updatedAt && published.suggested?.uiType === 'author' && typeof published.suggested.avatarUrl === 'string' ? published.suggested.avatarUrl : undefined;
  return { address: signerAddress || comment.author?.address, avatarUrl };
};
