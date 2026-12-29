import { useTranslation } from 'react-i18next';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { handleNSFWSubscriptionPrompt } from '../lib/utils/nsfw-subscription-utils';
import useContentOptionsStore from '../stores/use-content-options-store';
import { useDefaultSubscriptions } from './use-default-subscriptions';

const useNsfwCommunityVisibility = () => {
  const { t } = useTranslation();
  const account = useAccount();
  const defaultCommunities = useDefaultSubscriptions();
  const hideNsfwCommunities = useContentOptionsStore((state) => state.hideNsfwCommunities);
  const setHidden = useContentOptionsStore((state) => state.setHideNsfwCommunities);

  const changeVisibility = async (hide: boolean) => {
    setHidden(hide);
    try {
      await handleNSFWSubscriptionPrompt({ account, defaultCommunities, hide, confirmMessage: t(hide ? 'leave_nsfw_communities' : 'join_nsfw_communities') });
    } catch (error) {
      alert(error instanceof Error ? error.message : t('failed'));
    }
  };
  return { hideNsfwCommunities, changeVisibility };
};

export default useNsfwCommunityVisibility;
