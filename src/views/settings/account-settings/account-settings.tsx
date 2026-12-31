import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { AccountAccess } from '../../../components/sign-in-modal';
import useAccountBackup from '../../../hooks/use-account-backup';
import LocalAccountNotice from '../../../components/local-account-notice';
import { useSignIn } from '../../../hooks/use-sign-in';
import useSignInModalStore from '../../../stores/use-sign-in-modal-store';
import styles from './account-settings.module.css';
import { getDisplayAddress } from '../../../lib/utils/address-utils';

const ExportAccountButton = () => {
  const { exportAccountToFile } = useAccountBackup();
  const [showExportAccountOptions, setShowExportAccountOptions] = useState(false);
  const [includePkcOptions, setIncludePkcOptions] = useState(true);
  const [includePostHistory, setIncludePostHistory] = useState(true);
  const [includeVoteHistory, setIncludeVoteHistory] = useState(true);

  const handleExportAccount = () => exportAccountToFile({ includePkcOptions, includePostHistory, includeVoteHistory });

  return (
    <>
      <Trans
        i18nKey='download_account_backup'
        components={{
          1: <button key='downloadAccountButton' type='button' onClick={handleExportAccount} />,
        }}
      />
      <span className={styles.exportAccountOptions}>
        <span className={styles.exportAccountOptionsButton} onClick={() => setShowExportAccountOptions(!showExportAccountOptions)}>
          {showExportAccountOptions ? 'hide options' : 'options'}
        </span>
      </span>
      {showExportAccountOptions && (
        <div className={styles.exportAccountOptions}>
          <div className={styles.exportAccountOption}>
            <input type='checkbox' id='includePkcOptions' name='includePkcOptions' checked={includePkcOptions} onChange={(e) => setIncludePkcOptions(e.target.checked)} />
            <label htmlFor='includePkcOptions'>Include PKC options</label>
          </div>
          <div className={styles.exportAccountOption}>
            <input
              type='checkbox'
              id='includePostHistory'
              name='includePostHistory'
              checked={includePostHistory}
              onChange={(e) => setIncludePostHistory(e.target.checked)}
            />
            <label htmlFor='includePostHistory'>Include post history</label>
          </div>
          <div className={styles.exportAccountOption}>
            <input
              type='checkbox'
              id='includeVoteHistory'
              name='includeVoteHistory'
              checked={includeVoteHistory}
              onChange={(e) => setIncludeVoteHistory(e.target.checked)}
            />
            <label htmlFor='includeVoteHistory'>Include vote history</label>
          </div>
        </div>
      )}
    </>
  );
};

/** Signed out there is no account to show, only the way to get one. */
const SignedOutAccountSettings = () => {
  const { t } = useTranslation();
  const openSignIn = useSignInModalStore((state) => state.open);
  return (
    <span className={styles.categorySettings}>
      <Trans
        i18nKey='want_to_join'
        components={{
          1: <button key='logIn' type='button' className={styles.linkButton} onClick={() => openSignIn('login')} />,
          2: <button key='signUp' type='button' className={styles.linkButton} onClick={() => openSignIn('signup')} />,
        }}
      />{' '}
      <button type='button' className={styles.linkButton} onClick={() => openSignIn('import')}>
        {t('import_account_key')}
      </button>
    </span>
  );
};

const AccountSettings = () => {
  const { t } = useTranslation();
  const { account, deleteAccountWithConfirmation } = useAccountBackup();
  const { available, signedIn, email, logOut } = useSignIn();

  if (available && !signedIn) return <SignedOutAccountSettings />;

  const handleLogOut = () =>
    void logOut().catch((error: unknown) => {
      console.error(error);
      alert(error instanceof Error ? error.message : String(error));
    });

  return (
    <span className={styles.categorySettings}>
      <div className={styles.accountAddress}>
        {signedIn ? email : `u/${getDisplayAddress(account?.author?.shortAddress || '')}`}
        <Link to='/settings/account-data'>{t('edit')}</Link>
        {signedIn && (
          <button type='button' className={styles.logOutButton} onClick={handleLogOut}>
            {t('log_out')}
          </button>
        )}
      </div>
      <div className={styles.accountData}>
        {signedIn && <div className={styles.backupNotice}>{t('account_backup_notice')}</div>}
        {!signedIn && account?.id && <LocalAccountNotice key={account.id} accountId={account.id} />}
        <div className={styles.accountButtons}>
          <div className={styles.accountAccess}>
            <AccountAccess />
          </div>
          <div>
            <ExportAccountButton />
          </div>
          {/* Deleting removes only this device's copy, so it is offered only where the account lives on this device alone. */}
          {!signedIn && (
            <div className={styles.deleteAccountBox}>
              <Trans
                i18nKey='delete_this_account'
                components={{
                  1: <button key='deleteAccountButton' onClick={() => deleteAccountWithConfirmation(account?.name)} />,
                }}
              />
            </div>
          )}
        </div>
      </div>
    </span>
  );
};

export default AccountSettings;
