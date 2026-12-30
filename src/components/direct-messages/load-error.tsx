import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import useChallengesStore from '../../stores/use-challenges-store';
import type { DirectMessagesProps } from './direct-messages';
import styles from './load-error.module.css';

// WebKit can reuse a failed module response even on reload. Revalidate only
// the same-origin, fingerprinted assets already linked by this build.
const recheckAssets = async () => {
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"], link[rel="stylesheet"]');
  await Promise.allSettled(
    Array.from(links, async (link) => {
      const url = new URL(link.href);
      if (url.origin !== location.origin || url.search || url.hash || !/\/assets\/(dm-runtime|direct-messages)-[\w-]+\.(js|css)$/.test(url.pathname)) return;
      await fetch(url, { cache: 'reload', mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(3500) });
    }),
  );
};

// Keep this fallback independent of both lazy modules and their styles.
const LoadError = ({ retryClassName }: DirectMessagesProps) => {
  const { t } = useTranslation();
  const busy = useChallengesStore((state) => state.challenges.length > 0);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async (button: HTMLButtonElement) => {
    setRefreshing(true);
    await recheckAssets().finally(() => setRefreshing(false));
    // Never reload over a new challenge or after leaving the private tab.
    if (button.isConnected && !useChallengesStore.getState().challenges.length) window.location.reload();
  };
  return (
    <p className={styles.notice} role='alert'>
      {t('dm_title')}
      <button type='button' className={retryClassName ?? styles.retry} disabled={busy || refreshing} onClick={(event) => void refresh(event.currentTarget)}>
        {t(refreshing ? 'loading' : 'refresh_to_update')}
      </button>
    </p>
  );
};

export default LoadError;
