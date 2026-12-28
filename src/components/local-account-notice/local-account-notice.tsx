import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import styles from './local-account-notice.module.css';

type Props = { accountId: string; profile?: boolean; modern?: boolean };

/** One dismissal per local account, shared by settings and the account's own profile. */
const LocalAccountNotice = ({ accountId, profile, modern }: Props) => {
  const { t } = useTranslation();
  const storageKey = 'seedit:local-key-notice:' + accountId;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === 'dismissed';
    } catch {
      return false;
    }
  });
  if (dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(storageKey, 'dismissed');
    } catch {
      /* Without storage the reminder can only be dismissed for this visit. */
    }
  };
  return (
    <div className={modern ? styles.modern : styles.classic} role='note'>
      <span>
        {t('local_account_backup_notice')} {profile && <Link to='/settings#exportAccount'>{t('settings')}</Link>}
      </span>
      <button type='button' aria-label={t('close')} onClick={dismiss}>
        ×
      </button>
    </div>
  );
};

export default LocalAccountNotice;
