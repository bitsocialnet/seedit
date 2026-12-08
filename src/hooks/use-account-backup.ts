import { useTranslation } from 'react-i18next';
import { exportAccount, useAccount } from '@bitsocial/bitsocial-react-hooks';
import { getEditableAccountData } from '../lib/utils/account-data-utils';
import { exportFile } from '../lib/utils/file-export-utils';
import { deleteAccountAfterStarterWrites } from '../lib/utils/starter-account-persistence';

export interface AccountExportOptions {
  includePkcOptions: boolean;
  includePostHistory: boolean;
  includeVoteHistory: boolean;
}

const reportError = (error: unknown) => {
  if (error instanceof Error) {
    alert(error.message);
    console.log(error);
  } else {
    console.error('An unknown error occurred:', error);
  }
};

/**
 * Exporting and deleting the account; both interfaces' settings pages use it. There is no switching or importing: the
 * app shows one account, the signed-in one, and keeps the generated ones it browses with out of sight.
 */
const useAccountBackup = () => {
  const { t } = useTranslation();
  const account = useAccount();

  const exportAccountToFile = async ({ includePkcOptions, includePostHistory, includeVoteHistory }: AccountExportOptions) => {
    try {
      if (!account) throw new Error('No account available to export');

      const exportedAccount = JSON.parse(await exportAccount());

      // exportAccount might not include pkcOptions, so they come from useAccount()
      const accountDataToInclude = getEditableAccountData(account);
      if (!includePkcOptions) delete accountDataToInclude.pkcOptions;
      exportedAccount.account = accountDataToInclude;

      if (!includePostHistory) {
        delete exportedAccount.accountComments;
        delete exportedAccount.accountEdits;
      }
      if (!includeVoteHistory) delete exportedAccount.accountVotes;

      await exportFile({ content: JSON.stringify(exportedAccount, null, 2), fileName: `${account.name}.json`, mimeType: 'application/json' });
    } catch (error) {
      reportError(error);
    }
  };

  /** Deletes the account after two confirmations; it cannot be undone. */
  const deleteAccountWithConfirmation = (accountName: string | undefined) => {
    if (!accountName) return;
    if (window.confirm(t('delete_confirm', { value: accountName, interpolation: { escapeValue: false } })) && window.confirm(t('double_confirm'))) {
      // waits for pending starter subscription writes, which would otherwise recreate the deleted account
      deleteAccountAfterStarterWrites(accountName).catch((error) => {
        console.error('Failed to delete account:', error);
        alert(error instanceof Error ? error.message : String(error));
      });
    }
  };

  return { account, exportAccountToFile, deleteAccountWithConfirmation };
};

export default useAccountBackup;
