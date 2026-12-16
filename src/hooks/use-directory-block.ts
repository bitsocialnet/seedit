import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { blockDirectoryAccount, getBlockingDirectoryCode, isDirectoryBlocked, unblockDirectoryAccount } from '../lib/utils/directory-blocks';
import type { SeeditDirectoryCode } from '../lib/utils/directory-codes';
import { persistStarterAccountUpdate } from '../lib/utils/starter-account-persistence';
import type { StarterAccount } from '../lib/utils/starter-account';

/**
 * Block or unblock a whole directory: the community it recommends now and each one it recommends later, which
 * DirectoryBlockReconciler blocks as the directory changes. The directory is the route's, unless another blocked
 * directory blocked this community: only unblocking that one lasts. The returned actions resolve once the account is
 * saved, and reject if it is not.
 */
const useDirectoryBlock = (routeDirectoryCode: SeeditDirectoryCode | undefined, communityAddress: string | undefined) => {
  const account = useAccount() as StarterAccount | undefined;
  const directoryCode = isDirectoryBlocked(account, routeDirectoryCode)
    ? routeDirectoryCode
    : (getBlockingDirectoryCode(account, communityAddress) ?? routeDirectoryCode);
  const blocked = isDirectoryBlocked(account, directoryCode);

  const update = async (computeAccount: (account: StarterAccount, directoryCode: SeeditDirectoryCode) => StarterAccount) => {
    if (!account || !directoryCode) throw new Error('The account is not loaded yet, so the directory block could not be saved.');
    await persistStarterAccountUpdate(account.id, (currentAccount) => computeAccount(currentAccount, directoryCode));
  };

  const block = () => update((currentAccount, code) => blockDirectoryAccount(currentAccount, code, communityAddress));
  const unblock = () => update(unblockDirectoryAccount);

  return { directoryCode, blocked, block, unblock };
};

export default useDirectoryBlock;
