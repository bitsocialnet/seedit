import { useEffect, useRef } from 'react';
import { createAccount, setAccount, setActiveAccount, useAccount, useAccounts } from '@bitsocial/bitsocial-react-hooks';
import { migrateProviderDefaults } from '../lib/provider-defaults';
import { getBrowserPureP2PAccountOptions, shouldUpgradeBrowserPureP2PAccount } from '../lib/p2p-runtime';

type AccountShape = Record<string, unknown> & {
  id?: string;
  name?: string;
};

export const useBrowserPureP2PAccountUpgrade = () => {
  const account = useAccount() as AccountShape | undefined;
  const { accounts = [], state: accountsState } = useAccounts();
  const activeAccountRecoveryNameRef = useRef<string | undefined>(undefined);
  const missingAccountRecoveryStartedRef = useRef(false);
  const upgradingAccounts = useRef(new Set<string>());
  const firstAccountName = accounts[0]?.name;

  useEffect(() => {
    const accountsStoreInitializing = window.BITSOCIAL_REACT_HOOKS_ACCOUNTS_STORE_INITIALIZING === true;

    if (account?.id) {
      // Recovery finished, so a later deletion of this account must be able to recover again.
      missingAccountRecoveryStartedRef.current = false;
      activeAccountRecoveryNameRef.current = undefined;
      return;
    }

    if (accounts.length === 0) {
      if (accountsStoreInitializing || missingAccountRecoveryStartedRef.current) return;

      missingAccountRecoveryStartedRef.current = true;
      void createAccount().catch((error) => {
        missingAccountRecoveryStartedRef.current = false;
        console.error('Failed to recover missing browser account', error);
      });
      return;
    }

    if (!firstAccountName) return;
    if (activeAccountRecoveryNameRef.current === firstAccountName) return;

    activeAccountRecoveryNameRef.current = firstAccountName;
    void setActiveAccount(firstAccountName).catch((error) => {
      activeAccountRecoveryNameRef.current = undefined;
      console.error('Failed to recover missing active browser account', error);
    });
  }, [account?.id, accounts.length, accountsState, firstAccountName]);

  useEffect(() => {
    for (const saved of accounts) {
      if (!saved?.id || upgradingAccounts.current.has(saved.id)) continue;

      // Only the active browser account can switch transport. Every account can have saved
      // provider defaults, including inactive accounts that still receive comment updates.
      const switchToPureP2P = saved.id === account?.id && shouldUpgradeBrowserPureP2PAccount(saved);
      const pkcOptions = switchToPureP2P ? getBrowserPureP2PAccountOptions(saved) : saved.pkcOptions && migrateProviderDefaults(saved.pkcOptions);
      if (pkcOptions === saved.pkcOptions) continue;

      upgradingAccounts.current.add(saved.id);
      void setAccount({ ...saved, pkcOptions })
        .then(() => {
          if (switchToPureP2P) window.location.reload();
        })
        .catch((error) => {
          console.error('Failed to upgrade account providers', error);
        })
        .finally(() => upgradingAccounts.current.delete(saved.id));
    }
  }, [account?.id, accounts]);
};
