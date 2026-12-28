import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { isVisitTrackingEnabled, setVisitTracking } from '../lib/utils/comment-visits';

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
  const id = useAccount()?.id;
  const enabled = useSyncExternalStore(subscribe, () => Boolean(id && isVisitTrackingEnabled(id)));
  const setEnabled = (next: boolean) => {
    if (!id) return;
    if (!setVisitTracking(id, next)) alert(t('failed'));
    window.dispatchEvent(new Event(changed));
  };
  return { id, enabled, setEnabled };
};
