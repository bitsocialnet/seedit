import { useAccount, type Account } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import { useDirectoryList } from '../../hooks/use-directory-list';
import type { SeeditDirectoryCode } from '../../lib/utils/directory-codes';
import { pickDirectoryWinner } from '../../lib/utils/directory-list-utils';
import type { SeeditDirectoryPreferences } from '../../lib/utils/directory-subscriptions';
import { persistStarterAccountUpdate } from '../../lib/utils/starter-account-persistence';
import { setDirectoryWinnerAutoSwitchAccount } from '../../lib/utils/directory-account-transforms';
import styles from './directory-auto-switch-control.module.css';

/** Automatic switching follows the published list, so this controls its winner even while votes make the route open another community. */
const DirectoryAutoSwitchControl = ({ directoryCode }: { directoryCode: SeeditDirectoryCode }) => {
  const { t } = useTranslation();
  const { list } = useDirectoryList(directoryCode);
  const address = list ? pickDirectoryWinner(list.communities)?.address : undefined;
  const account = useAccount() as (Account & { seeditDirectoryPreferences?: SeeditDirectoryPreferences }) | undefined;
  const slot = account?.seeditDirectoryPreferences?.slots?.[directoryCode];

  if (!account || !list || !address || !account.subscriptions?.includes(address)) return null;
  const enabled = slot?.subscriptionAddress === address && slot.autoSwitch;

  const handleChange = async (nextEnabled: boolean) => {
    try {
      await persistStarterAccountUpdate(account.id, (currentAccount) => {
        return setDirectoryWinnerAutoSwitchAccount(currentAccount, { directoryCode, address, revision: list.revision, authoritative: true }, nextEnabled);
      });
    } catch (error) {
      console.error('Directory automatic switching update error:', error);
      alert(error instanceof Error ? error.message : t('failed'));
    }
  };

  return (
    <label className={styles.control} title={t('directory_auto_switch_help')}>
      <input type='checkbox' checked={enabled} onChange={(event) => void handleChange(event.target.checked)} />
      {t('directory_auto_switch_label', { directoryCode })}
    </label>
  );
};

export default DirectoryAutoSwitchControl;
