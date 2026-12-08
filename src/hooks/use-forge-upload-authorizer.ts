import { useAccount, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { createForgeUploadAuthorizer, getUploadExemptionServerUrl, type ForgeUploadAuthorizer } from '../lib/media-hosting';
import { getCommunityIdentifier } from './use-community-identifier';

/**
 * The Forge upload authorizer for a post to `communityAddress`, when that community's spam blocker can verify an
 * author's exemption (lib/media-hosting/forge-upload-authorization.ts). Undefined otherwise, and the upload goes
 * without a token, judged by its connection alone.
 */
const useForgeUploadAuthorizer = (communityAddress: string | undefined): ForgeUploadAuthorizer | undefined => {
  const account = useAccount();
  // The submit page already loads the chosen community; this reads its record without starting another load.
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress), onlyIfCached: true } : undefined);
  const serverUrl = getUploadExemptionServerUrl(community?.challenges);
  const privateKey = account?.signer?.privateKey;
  const accountAddress = account?.author?.address;
  const authorAddress = account?.signer?.address ?? accountAddress;
  // Older app releases stored a verified name in author.address; the spam blocker resolves it against the signer.
  const authorName = account?.author?.name ?? (typeof accountAddress === 'string' && accountAddress.endsWith('.bso') ? accountAddress : undefined);
  if (!serverUrl || !communityAddress || typeof privateKey !== 'string' || typeof authorAddress !== 'string') return undefined;
  return createForgeUploadAuthorizer({ serverUrl, communityAddress, authorAddress, authorName, privateKey });
};

export default useForgeUploadAuthorizer;
