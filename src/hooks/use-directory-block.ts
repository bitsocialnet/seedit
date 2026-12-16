import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { blockDirectoryAccount, getBlockingDirectoryCode, isDirectoryBlocked, unblockDirectoryAccount } from '../lib/utils/directory-blocks';
import type { SeeditDirectoryCode } from '../lib/utils/directory-codes';
import { persistStarterAccountUpdate } from '../lib/utils/starter-account-persistence';
import type { StarterAccount } from '../lib/utils/starter-account';

/**
 * Block or unblock a whole directory: the community it recommends now and each one it recommends later, which
 * DirectoryBlockReconciler blocks as the directory changes. Without a route directory, the directory is the blocked one
 * that blocked this community, if any. The returned actions resolve once the account is saved, and reject if it is not.
 */
const useDirectoryBlock = (routeDirectoryCode: SeeditDirectoryCode | undefined, communityAddress: string | undefined) => {
  const account = useAccount() as StarterAccount | undefined;
  const directoryCode = routeDirectoryCode ?? getBlockingDirectoryCode(account, communityAddress);
  const blocked = isDirectoryBlocked(account, directoryCode);

  const update = async (computeAccount: (account: StarterAccount, directoryCode: SeeditDirectoryCode) => StarterAccount) => {
    if (!account || !directoryCode) return;
    await persistStarterAccountUpdate(account.id, (currentAccount) => computeAccount(currentAccount, directoryCode));
  };

  const block = () => update((currentAccount, code) => blockDirectoryAccount(currentAccount, code, communityAddress));
  const unblock = () => update(unblockDirectoryAccount);

  return { directoryCode, blocked, block, unblock };
};

export default useDirectoryBlock;
