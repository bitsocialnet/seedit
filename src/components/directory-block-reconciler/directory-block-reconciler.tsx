import { useEffect } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { reconcileBlockedDirectoryAccount } from '../../lib/utils/directory-blocks';
import type { SeeditDirectoryCode } from '../../lib/utils/directory-codes';
import { pickDirectoryWinner } from '../../lib/utils/directory-list-utils';
import { persistStarterAccountUpdate } from '../../lib/utils/starter-account-persistence';
import type { StarterAccount } from '../../lib/utils/starter-account';
import { useDirectoryList } from '../../hooks/use-directory-list';

const BlockedDirectoryReconciler = ({ accountId, directoryCode }: { accountId: string; directoryCode: SeeditDirectoryCode }) => {
  const account = useAccount() as StarterAccount | undefined;
  const { list } = useDirectoryList(directoryCode);
  const winnerAddress = list ? pickDirectoryWinner(list.communities)?.address : undefined;
  const winnerIsBlocked = Boolean(winnerAddress && account?.blockedAddresses?.[winnerAddress]);

  useEffect(() => {
    if (!winnerAddress || winnerIsBlocked) return;
    void persistStarterAccountUpdate(accountId, (currentAccount) => reconcileBlockedDirectoryAccount(currentAccount, directoryCode, winnerAddress)).catch((error) =>
      console.error(`Directory ${directoryCode} block reconciliation error:`, error),
    );
  }, [accountId, directoryCode, winnerAddress, winnerIsBlocked]);

  return null;
};

/** Keeps each blocked directory's current recommendation blocked, so a community that takes over the directory later stays out of feeds too. */
const DirectoryBlockReconciler = () => {
  const account = useAccount() as StarterAccount | undefined;
  if (!account?.id) return null;
  const blockedCodes = Object.keys(account.seeditBlockedDirectories ?? {}) as SeeditDirectoryCode[];

  return blockedCodes.map((directoryCode) => <BlockedDirectoryReconciler key={directoryCode} accountId={account.id} directoryCode={directoryCode} />);
};

export default DirectoryBlockReconciler;
