import { useTranslation } from 'react-i18next';
import { dmTabFor, type DmTab } from '../lib/dm-inbox';
import useDmStore from '../stores/use-dm-store';

const privateTabs: DmTab[] = ['messages', 'requests'];

// Subscribe to counts only. No draft or thread body is needed in a header.
export const useDmUnread = () => {
  const messages = useDmStore((state) => (state.phase === 'active' ? state.threads.reduce((count, item) => (item.pending ? count : count + item.unread), 0) : 0));
  const requests = useDmStore((state) => (state.phase === 'active' ? state.threads.reduce((count, item) => (item.pending ? count + item.unread : count), 0) : 0));
  return { messages, requests };
};

const useEnabledDmTabs = (pathname: string) => {
  const { t } = useTranslation();
  const selected = dmTabFor(pathname);
  const counts = useDmUnread();
  const tabs = privateTabs.map((name) => {
    const unread = counts[name];
    const title = name === 'requests' ? t('dm_requests') : t('dm_messages');
    return { path: '/inbox/' + name, label: unread ? title + ' (' + unread + ')' : title, isActive: name === selected };
  });
  return { selected, tabs };
};

// Choose once at build time. An ordinary inbox has no private subscriptions.
const noTabs = { selected: undefined, tabs: [] };
const useDmTabs: typeof useEnabledDmTabs = import.meta.env.VITE_EXPERIMENTAL_NATIVE_DMS === 'true' ? useEnabledDmTabs : () => noTabs;
export default useDmTabs;
