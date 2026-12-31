import { useAccount, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { createForgeUploadAuthorizer, getUploadExemptionServer, type ForgeUploadAuthorizer } from '../lib/media-hosting';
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
  const server = getUploadExemptionServer(community?.challenges);
  const privateKey = account?.signer?.privateKey;
  const accountAddress = account?.author?.address;
  const authorAddress = account?.signer?.address ?? accountAddress;
  // Older app releases stored a verified name in author.address; the spam blocker resolves it against the signer.
  const authorName = account?.author?.name ?? (typeof accountAddress === 'string' && accountAddress.endsWith('.bso') ? accountAddress : undefined);
  const passWallet = server?.acceptsPasses ? account?.author?.wallets?.eth : undefined;
  if (!server || (!server.declaresExemptions && !passWallet)) return undefined;
  if (!communityAddress || typeof privateKey !== 'string' || typeof authorAddress !== 'string') return undefined;
  return createForgeUploadAuthorizer({
    serverUrl: server.serverUrl,
    communityAddress,
    authorAddress,
    authorName,
    privateKey,
    ...(passWallet ? { wallets: { eth: passWallet } } : {}),
  });
};

export default useForgeUploadAuthorizer;
