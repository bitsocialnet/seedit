import type { Account } from '@bitsocial/bitsocial-react-hooks';
import communitiesStore from '@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js';
import { ensureHostedProfile, readForgeHosting } from './forge-hosting';

/** The RPC node keeps the started community across restarts. Only the app signs the delegation. */
export const startLocalProfile = async (account: Account, rotate = false): Promise<string> => {
  const { signer, pkc, author } = account;
  if (!account.pkcOptions?.pkcRpcClientsOptions?.length || !signer?.address || !signer.privateKey) throw new Error('Missing profile key or RPC node');
  await ensureHostedProfile(pkc, { address: signer.address, privateKey: signer.privateKey }, author?.displayName?.trim(), {
    feedOnly: true,
    // An imported key can have a published anchor even while the UI is still loading.
    checkHistory: true,
    rotate: rotate || Boolean(readForgeHosting(account).profile),
  });
  // The profile route may still hold a remote instance from before this node created the community.
  void communitiesStore
    .getState()
    .refreshCommunity({ publicKey: signer.address }, account)
    .catch(() => {});
  return signer.address;
};
