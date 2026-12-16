import { useEffect } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { reconcileBlockedDirectoryAccount } from '../../lib/utils/directory-blocks';
import type { SeeditDirectoryCode } from '../../lib/utils/directory-codes';
import { pickDirectoryWinner } from '../../lib/utils/directory-list-utils';
import { persistStarterAccountUpdate } from '../../lib/utils/starter-account-persistence';
import type { StarterAccount } from '../../lib/utils/starter-account';
import { useDirectoryList } from '../../hooks/use-directory-list';

const MAX_RETRIES = 3;
const FIRST_RETRY_DELAY_MS = 2000;

const BlockedDirectoryReconciler = ({ accountId, directoryCode }: { accountId: string; directoryCode: SeeditDirectoryCode }) => {
  const account = useAccount() as StarterAccount | undefined;
  const { list, loading, error } = useDirectoryList(directoryCode);
  // The cached or bundled list shown while the current one loads, or kept when loading it failed, may name a former winner.
  const winnerAddress = list && !loading && !error ? pickDirectoryWinner(list.communities)?.address : undefined;
  // Forgetting an address the account unblocked needs no list, so it is not held up while the list loads.
  const needsSave = Boolean(account && reconcileBlockedDirectoryAccount(account, directoryCode, winnerAddress) !== account);

  useEffect(() => {
    if (!needsSave) return;
    // A failed save is tried again a few times, later each time; nothing else would retry it until the winner changes.
    let isCancelled = false;
    let retryTimeout: ReturnType<typeof setTimeout> | undefined;
    const save = (retry: number) =>
      void persistStarterAccountUpdate(accountId, (currentAccount) => reconcileBlockedDirectoryAccount(currentAccount, directoryCode, winnerAddress)).catch((error) => {
        console.error(`Directory ${directoryCode} block reconciliation error:`, error);
        if (!isCancelled && retry < MAX_RETRIES) retryTimeout = setTimeout(() => save(retry + 1), FIRST_RETRY_DELAY_MS * 2 ** retry);
      });
    save(0);
    return () => {
      isCancelled = true;
      clearTimeout(retryTimeout);
    };
  }, [accountId, directoryCode, winnerAddress, needsSave]);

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
