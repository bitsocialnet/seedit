import { Link } from 'react-router-dom';
import { useAccount, type Account } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import { useDirectoryList } from '../../hooks/use-directory-list';
import { getDisplayAddress } from '../../lib/utils/address-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import type { SeeditDirectoryCode } from '../../lib/utils/directory-codes';
import { pickDirectoryWinner } from '../../lib/utils/directory-list-utils';
import type { SeeditDirectoryPreferences } from '../../lib/utils/directory-subscriptions';
import { persistStarterAccountUpdate } from '../../lib/utils/starter-account-persistence';
import { setDirectoryWinnerAutoSwitchAccount } from '../../lib/utils/directory-account-transforms';
import styles from './directory-auto-switch-control.module.css';

interface DirectoryAutoSwitchControlProps {
  directoryCode: SeeditDirectoryCode;
  /** The community the route opens. */
  openedAddress: string;
}

/**
 * Automatic switching follows the published list, so this controls the subscription to its winner, and names it while
 * votes make the route open another community.
 */
const DirectoryAutoSwitchControl = ({ directoryCode, openedAddress }: DirectoryAutoSwitchControlProps) => {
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
    <div className={styles.control}>
      {address.toLowerCase() !== openedAddress.toLowerCase() && (
        <div>
          {t('directory_you_still_follow')} <Link to={getCommunityPath(address)}>{getDisplayAddress(address)}</Link>.
        </div>
      )}
      <label title={t('directory_auto_switch_help')}>
        <input type='checkbox' checked={enabled} onChange={(event) => void handleChange(event.target.checked)} />
        {t('directory_auto_switch_label', { directoryCode })}
      </label>
    </div>
  );
};

export default DirectoryAutoSwitchControl;
