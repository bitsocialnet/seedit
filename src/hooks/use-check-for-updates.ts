import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { version as packageVersion } from '../../package.json';

const commitRef = import.meta.env.VITE_COMMIT_REF;
const isAndroid = Capacitor.getPlatform() === 'android';
const LATEST_RELEASE_URL = 'https://github.com/bitsocialnet/seedit/releases/latest';

export interface UpdateCheckResult {
  /** latest: this build is current; update: a newer one exists; error: the check failed */
  status: 'latest' | 'update' | 'error';
  message: string;
  /** The newer desktop or Android app, which refreshing the page does not install. */
  download?: { url: string; label: string };
}

/**
 * Compares this build with the latest release (and development commit, on development builds). It tells the user
 * in a dialog, unless showDialogs is false, when the caller shows the returned result instead.
 */
const useCheckForUpdates = ({ showDialogs = true }: { showDialogs?: boolean } = {}) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult>();

  // no finally clause: the React Compiler cannot compile one
  const checkForUpdates = async () => {
    setLoading(true);
    try {
      const packageRes = await fetch('https://raw.githubusercontent.com/bitsocialnet/seedit/master/package.json', { cache: 'no-cache' });
      const packageData = await packageRes.json();
      const messages: string[] = [];
      let download: UpdateCheckResult['download'];

      if (packageVersion !== packageData.version) {
        const newVersionText = t('new_stable_version', { newVersion: packageData.version, oldVersion: packageVersion });
        const apkUrl = `https://github.com/bitsocialnet/seedit/releases/download/v${packageData.version}/seedit-${packageData.version}.apk`;
        if (window.electronApi?.isElectron) {
          download = { url: LATEST_RELEASE_URL, label: LATEST_RELEASE_URL.replace(/^https:\/\//, '') };
          messages.push(`${newVersionText} ${t('download_latest_desktop', { link: '' }).trim()}`);
        } else if (isAndroid) {
          download = { url: apkUrl, label: `seedit-${packageData.version}.apk` };
          messages.push(newVersionText);
        } else {
          messages.push(`${newVersionText} ${t('refresh_to_update')}`);
        }

        if (showDialogs) {
          const updateActionText = window.electronApi?.isElectron
            ? t('download_latest_desktop', { link: LATEST_RELEASE_URL, interpolation: { escapeValue: false } })
            : isAndroid
              ? t('download_latest_android')
              : t('refresh_to_update');
          if (isAndroid) {
            if (window.confirm(newVersionText + ' ' + updateActionText)) {
              window.open(apkUrl, '_blank', 'noreferrer');
            }
          } else {
            alert(newVersionText + ' ' + updateActionText);
          }
        }
      }

      if (commitRef && commitRef.length > 0) {
        const commitRes = await fetch('https://api.github.com/repos/bitsocialnet/seedit/commits?per_page=1&sha=development', { cache: 'no-cache' });
        const commitData = await commitRes.json();
        const latestCommitHash = commitData[0].sha;

        if (latestCommitHash.trim() !== commitRef.trim()) {
          const newVersionText =
            t('new_development_version', { newCommit: latestCommitHash.slice(0, 7), oldCommit: commitRef.slice(0, 7) }) + ' ' + t('refresh_to_update');
          if (showDialogs) alert(newVersionText);
          messages.push(newVersionText);
        }
      }

      if (messages.length > 0) {
        setResult({ status: 'update', message: messages.join(' '), download });
      } else {
        const latestText = commitRef
          ? t('latest_development_version', { commit: commitRef.slice(0, 7), link: 'https://seedit.eth.limo/#/', interpolation: { escapeValue: false } })
          : t('latest_stable_version', { version: packageVersion });
        if (showDialogs) alert(latestText);
        setResult({ status: 'latest', message: latestText });
      }
    } catch (error) {
      const errorText = 'Failed to fetch latest version info: ' + error;
      if (showDialogs) alert(errorText);
      setResult({ status: 'error', message: errorText });
    }
    setLoading(false);
  };

  return { checkForUpdates, loading, result };
};

export default useCheckForUpdates;
