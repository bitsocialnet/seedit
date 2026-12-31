import { useTranslation } from 'react-i18next';
import { useAccount, useSubscribe } from '@bitsocial/bitsocial-react-hooks';
import { persistStarterAccountUpdate } from '../lib/utils/starter-account-persistence';
import { joinDirectoryWinnerAccount, leaveCommunityAccount } from '../lib/utils/directory-account-transforms';
import type { SeeditDirectoryCode } from '../lib/utils/directory-codes';

interface UseCommunitySubscriptionOptions {
  address: string | undefined;
  directoryCode?: SeeditDirectoryCode;
  directoryRevision?: number;
  onUnsubscribe?: (address: string) => void;
}

/**
 * Join or leave one community. Joining through a directory route records the directory choice, and leaving also
 * clears starter and directory provenance, so the community is not added back later.
 */
const useCommunitySubscription = ({ address, directoryCode, directoryRevision, onUnsubscribe }: UseCommunitySubscriptionOptions) => {
  const { subscribe, subscribed, unsubscribe } = useSubscribe({ communityAddress: address });
  const account = useAccount();
  const { t } = useTranslation();

  const toggleSubscription = async () => {
    try {
      if (subscribed === false) {
        if (address && account && directoryCode && directoryRevision) {
          await persistStarterAccountUpdate(account.id, (currentAccount) => {
            return joinDirectoryWinnerAccount(currentAccount, {
              directoryCode,
              address,
              revision: directoryRevision,
              authoritative: true,
            });
          });
        } else {
          await subscribe();
        }
      } else if (subscribed === true) {
        if (address && account) {
          await persistStarterAccountUpdate(account.id, (currentAccount) => leaveCommunityAccount(currentAccount, address));
        } else {
          await unsubscribe();
        }
        if (onUnsubscribe && address) {
          onUnsubscribe(address);
        }
      }
    } catch (error) {
      console.error('Subscription update error:', error);
      alert(error instanceof Error ? error.message : t('failed'));
    }
  };

  return { subscribed, toggleSubscription };
};

export default useCommunitySubscription;
