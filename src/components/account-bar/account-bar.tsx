import { DmUnread } from '../dm-controls';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { useSignIn } from '../../hooks/use-sign-in';
import { isSettingsView } from '../../lib/utils/view-utils';
import { hasProfileRpc } from '../../stores/use-profile-store';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import styles from './account-bar.module.css';
import SearchBar from '../search-bar';
import SignInModal from '../sign-in-modal';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';

const AccountBar = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const account = useAccount();
  const { karma } = account || {};
  const { available, signedIn, profileAddress, logOut } = useSignIn();
  const isSignedOut = available && !signedIn;
  const openSignIn = useSignInModalStore((state) => state.open);
  const joinActions = {
    1: <button key='logIn' type='button' className={styles.linkButton} onClick={() => openSignIn('login')} />,
    2: <button key='signUp' type='button' className={styles.linkButton} onClick={() => openSignIn('signup')} />,
  };
  // Signed in, the name links to the account's public profile; without sign-in (the user's own node), to its own page.
  const userPath = signedIn && profileAddress ? `/u/${profileAddress}` : '/profile';
  const userLabel = signedIn
    ? account?.author?.displayName || `u/${profileAddress ? getShortDisplayAddress(profileAddress) : getDisplayAddress(account?.author?.shortAddress || '')}`
    : getDisplayAddress(account?.author?.shortAddress || '');

  const handleLogOut = () =>
    void logOut().catch((error: unknown) => {
      console.error(error);
      alert(error instanceof Error ? error.message : String(error));
    });

  const isInSettingsView = isSettingsView(location.pathname);

  const [searchVisible, setSearchVisible] = useState(false);
  const toggleSearchVisible = () => setSearchVisible(!searchVisible);
  const searchBarRef = useRef<HTMLDivElement>(null);
  const searchBarButtonRef = useRef<HTMLDivElement>(null);

  const unreadNotificationCount = account?.unreadNotificationCount ? ` ${account.unreadNotificationCount}` : '';
  const mailClass = unreadNotificationCount ? styles.mailIconUnread : styles.mailIconRead;

  const handleClickOutside = useCallback(
    (event: MouseEvent) => {
      const target = event.target as Node;

      const isOutsideSearchBar =
        searchBarRef.current && !searchBarRef.current.contains(target) && searchBarButtonRef.current && !searchBarButtonRef.current.contains(target);

      if (isOutsideSearchBar) {
        setSearchVisible(false);
      }
    },
    [searchBarRef],
  );

  // Derive focus intent from visibility to avoid effect; SearchBar will handle actual focusing
  const shouldFocusSearch = searchVisible;

  useEffect(() => {
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [handleClickOutside]);

  return (
    <div className={styles.content}>
      {isSignedOut ? (
        // old.reddit's invitation, with both actions opening the sign-in dialog; phones get the short form, which leaves
        // room for the bar's other links
        <>
          {hasProfileRpc(account) && account?.signer?.address && !account?.forgeHosting?.profile && <Link to={`/u/${account.signer.address}`}>{t('profile_local')}</Link>}
          <span className={`${styles.joinPrompt} ${styles.joinPromptLong}`}>
            <Trans i18nKey='want_to_join' components={joinActions} />
          </span>
          <span className={`${styles.joinPrompt} ${styles.joinPromptShort}`}>
            <Trans i18nKey='log_in_or_sign_up' components={joinActions} />
          </span>
        </>
      ) : (
        <>
          <span className={styles.user}>
            <Link to={userPath}>{userLabel}</Link>
            {karma && (
              <span className={styles.karma}>
                {' '}
                (<span className={styles.karmaScore}>{karma?.postScore + 1}</span>)
              </span>
            )}
          </span>
          <span className={styles.separator}>|</span>
          <Link to='/inbox' className={styles.iconButton}>
            <span className={`${styles.mailIcon} ${mailClass}`} />
            {unreadNotificationCount && <span className={styles.mailUnreadCount}>{unreadNotificationCount}</span>}
          </Link>
        </>
      )}
      {DmUnread && <DmUnread className={styles.textButton} />}
      <span className={styles.searchButton}>
        <span className={styles.separator}>|</span>
        <span className={styles.iconButton} onClick={toggleSearchVisible} ref={searchBarButtonRef}>
          🔎
        </span>
        {searchVisible && (
          <div className={styles.searchBar} ref={searchBarRef}>
            <SearchBar isFocused={shouldFocusSearch} />
          </div>
        )}
      </span>
      <span className={styles.separator}>|</span>
      <Link to='/settings' className={`${styles.textButton} ${isInSettingsView && styles.selectedTextButton}`}>
        {t('preferences')}
      </Link>
      {signedIn && (
        <>
          <span className={styles.separator}>|</span>
          <button type='button' className={`${styles.textButton} ${styles.linkButton}`} onClick={handleLogOut}>
            {t('log_out')}
          </button>
        </>
      )}
      {/* AccountBar renders on every old interface page; the dialog is in the top layer, outside the bar's box */}
      <SignInModal variant='old' />
    </div>
  );
};

export default AccountBar;
