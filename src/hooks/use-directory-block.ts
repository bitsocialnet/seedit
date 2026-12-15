import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { blockDirectoryAccount, isDirectoryBlocked, unblockDirectoryAccount } from '../lib/utils/directory-blocks';
import type { SeeditDirectoryCode } from '../lib/utils/directory-codes';
import { persistStarterAccountUpdate } from '../lib/utils/starter-account-persistence';
import type { StarterAccount } from '../lib/utils/starter-account';

/**
 * Block or unblock a whole directory: the community it recommends now and each one it recommends later, which
 * DirectoryBlockReconciler blocks as the directory changes. The returned actions resolve once the account is saved.
 */
const useDirectoryBlock = (directoryCode: SeeditDirectoryCode | undefined, winnerAddress: string | undefined) => {
  const account = useAccount() as StarterAccount | undefined;
  const blocked = isDirectoryBlocked(account, directoryCode);

  const update = async (computeAccount: (account: StarterAccount, directoryCode: SeeditDirectoryCode) => StarterAccount) => {
    if (!account || !directoryCode) return;
    try {
      await persistStarterAccountUpdate(account.id, (currentAccount) => computeAccount(currentAccount, directoryCode));
    } catch (error) {
      console.error(`Directory ${directoryCode} block update error:`, error);
    }
  };

  const block = () => update((currentAccount, code) => blockDirectoryAccount(currentAccount, code, winnerAddress));
  const unblock = () => update(unblockDirectoryAccount);

  return { blocked, block, unblock };
};

export default useDirectoryBlock;
