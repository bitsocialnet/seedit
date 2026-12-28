import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { setVisitTracking, visitSession, withVisitLock } from '../lib/utils/comment-visits';
import { resumeAfterFailedDeletion } from '../lib/utils/community-preferences';
import { accountAvailableForRecovery } from '../lib/utils/starter-account-persistence';

const changed = 'seedit-comment-highlights';
const subscribe = (listener: () => void) => {
  window.addEventListener('storage', listener);
  window.addEventListener(changed, listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener(changed, listener);
  };
};

export const useHighlightCommentsSetting = () => {
  const { t } = useTranslation();
  const account = useAccount();
  const id = account?.id;
  const session = useSyncExternalStore(subscribe, () => (id ? visitSession(id) : undefined));
  const setEnabled = async (next: boolean) => {
    if (!id) return;
    try {
      await withVisitLock(id, async () => {
        if (setVisitTracking(id, next)) return;
        if ((await resumeAfterFailedDeletion(id, accountAvailableForRecovery)) && setVisitTracking(id, next)) return;
        alert(t('failed'));
      });
    } catch {
      alert(t('failed'));
    }
    window.dispatchEvent(new Event(changed));
  };
  return { id, authorAddress: account?.author?.address, enabled: Boolean(session), session, setEnabled };
};
