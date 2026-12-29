import { deleteAccount } from '@bitsocial/bitsocial-react-hooks';
import accountsDatabase from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { dmStorageKeys } from '../dm-storage-keys';
import { persistRebasedStarterAccount, type StarterAccount } from './starter-account';
import { retireCommunityPreferences, withRetirementLock } from './community-preferences';

const getStoreAccountById = (accountId: string): StarterAccount | undefined => accountsStore.getState().accounts[accountId] as StarterAccount | undefined;

const setStoreAccountIfCurrent = (accountId: string, expectedAccount: StarterAccount, nextAccount: StarterAccount) => {
  accountsStore.setState((state) => {
    if (state.accounts[accountId] !== expectedAccount) return {};
    return {
      accounts: {
        ...state.accounts,
        [accountId]: nextAccount,
      },
    };
  });
};

// These writes go straight to the accounts database, so the hooks' deleteAccount does not order itself against them.
const pendingWriteAccountIds = new Map<Promise<void>, string>();
const accountDeletions = new Map<string, Promise<void>>();

const accountExists = async (id: string) => {
  try {
    const ids = await accountsDatabase.accountsMetadataDatabase.getItem<string[]>('accountIds');
    return ids?.includes(id);
  } catch {
    return undefined;
  }
};

// Also guard a same-tab retry on runtimes without Web Locks.
export const accountAvailableForRecovery = async (id: string) => (accountDeletions.has(id) ? undefined : accountExists(id));

export const persistStarterAccountUpdate = (accountId: string, computeAccount: (account: StarterAccount) => StarterAccount): Promise<void> => {
  if (accountDeletions.has(accountId)) return Promise.reject(new Error('Account disappeared while updating default communities'));
  const write = persistRebasedStarterAccount({
    getCurrentAccount: () => getStoreAccountById(accountId),
    computeAccount,
    persistAccount: (account) => accountsDatabase.addAccount(account),
    updateAccountIfCurrent: (expectedAccount, nextAccount) => setStoreAccountIfCurrent(accountId, expectedAccount, nextAccount),
  });
  pendingWriteAccountIds.set(write, accountId);
  const forgetWrite = () => pendingWriteAccountIds.delete(write);
  write.then(forgetWrite, forgetWrite);
  return write;
};

const retireAccount = async (accountId: string, accountName: string) => {
  const author = getStoreAccountById(accountId)?.signer?.address;
  const finishRetirement = retireCommunityPreferences(accountId);
  let survives: boolean | undefined = true;
  const remove = async (erase?: () => Promise<void>) => {
    if (accountsStore.getState().accountNamesToAccountIds[accountName] !== accountId || getStoreAccountById(accountId)?.signer?.address !== author)
      throw new Error('The account changed.');
    try {
      await deleteAccount(accountName);
      survives = false;
    } catch (error) {
      // The hooks can fail after removing the account from durable storage.
      survives = await accountExists(accountId);
      throw error;
    } finally {
      // Unlike preferences, the device cannot be restored after erasure.
      // Keep it when metadata is unavailable and the account is still loaded.
      if (survives === false || (survives === undefined && !getStoreAccountById(accountId))) await erase?.();
    }
  };
  try {
    if (author) await (await import('../dm-erasure')).withDmErasure({ author, ...dmStorageKeys(accountId) }, remove);
    else await remove();
  } finally {
    finishRetirement?.(survives);
  }
};

/** Delete an account once its in-flight default-community writes have landed, so none of them can restore the deleted database row. */
export const deleteAccountAfterStarterWrites = (accountName: string): Promise<void> => {
  const accountId = accountsStore.getState().accountNamesToAccountIds[accountName];
  if (!accountId) return deleteAccount(accountName);
  // A repeated request joins the deletion in progress, so the write guard stays up until that deletion ends.
  const deletionInProgress = accountDeletions.get(accountId);
  if (deletionInProgress) return deletionInProgress;
  const deletion = (async () => {
    try {
      const pendingWrites = [...pendingWriteAccountIds].filter(([, writeAccountId]) => writeAccountId === accountId).map(([write]) => write);
      await Promise.allSettled(pendingWrites);
      await withRetirementLock(accountId, () => retireAccount(accountId, accountName));
    } finally {
      accountDeletions.delete(accountId);
    }
  })();
  accountDeletions.set(accountId, deletion);
  return deletion;
};
