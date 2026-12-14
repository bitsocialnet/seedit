import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@ui-sdk/react/menu';
import { useSignIn } from '../../hooks/use-sign-in';
import useTheme from '../../hooks/use-theme';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { hasProfileRpc } from '../../stores/use-profile-store';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import ModernCommunityAvatar from '../modern-community-avatar';
import { ChevronDownIcon, InfoIcon, LogOutIcon, MoonIcon, MoreIcon, SettingsIcon, UserIcon } from '../modern-icons';
import styles from './modern-layout.module.css';

// The static shell and the live app render in separate roots, with different generated IDs, so the trigger has its own.
const TRIGGER_ID = 'modern-account-menu-trigger';

/** Dark mode and settings, in the menu whether or not anyone is signed in. */
const DarkModeItem = () => {
  const { t } = useTranslation();
  const [theme, setTheme] = useTheme();
  const isDark = theme === 'dark';
  return (
    <MenuCheckboxItem
      className={styles.menuItem}
      render={<button type='button' />}
      value='dark-mode'
      checked={isDark}
      closeOnSelect={false}
      onCheckedChange={(checked) => setTheme(checked ? 'dark' : 'light')}
    >
      <MoonIcon />
      <span className={`${styles.menuItemText} ${styles.sentenceCase}`}>{t('dark_mode')}</span>
      <span className={`${styles.switch} ${isDark ? styles.switchOn : ''}`} aria-hidden='true' />
    </MenuCheckboxItem>
  );
};

const SettingsItem = () => {
  const { t } = useTranslation();
  return (
    <MenuItem className={styles.menuItem} render={<Link to='/settings' />}>
      <SettingsIcon />
      <span className={`${styles.menuItemText} ${styles.sentenceCase}`}>{t('settings')}</span>
    </MenuItem>
  );
};

const AboutItem = () => {
  const { t } = useTranslation();
  return (
    <MenuItem className={styles.menuItem} render={<Link to='/about' />}>
      <InfoIcon />
      <span className={`${styles.menuItemText} ${styles.sentenceCase}`}>{t('about')}</span>
    </MenuItem>
  );
};

/** Signed out, as on reddit.com: a log-in button, and the preferences in a small menu beside it. */
const SignedOutMenu = () => {
  const account = useAccount();
  const { t } = useTranslation();
  const openSignIn = useSignInModalStore((state) => state.open);
  return (
    <>
      <button type='button' className={`${styles.primaryButton} ${styles.logInButton}`} onClick={() => openSignIn('login')}>
        <span className={styles.sentenceCase}>{t('log_in')}</span>
      </button>
      <Menu modal={false}>
        <MenuTrigger id={TRIGGER_ID} className={styles.iconButton} aria-label={t('options')}>
          <MoreIcon />
        </MenuTrigger>
        <MenuContent className={styles.menu} aria-label={t('options')} align='end' sideOffset={6} collisionPadding={8}>
          {hasProfileRpc(account) && account?.signer?.address && !account?.forgeHosting?.profile && (
            <MenuItem className={styles.menuItem} render={<Link to={`/u/${account.signer.address}`} />}>
              <UserIcon />
              <span className={styles.menuItemText}>{t('profile_local')}</span>
            </MenuItem>
          )}
          <DarkModeItem />
          <SettingsItem />
          <MenuSeparator className={styles.menuDivider} />
          <AboutItem />
        </MenuContent>
      </Menu>
    </>
  );
};

/**
 * The account's menu, as reddit's: its profile first, then display and settings, then log out. Without sign-in (the
 * user runs their own node) there is no log out, and the profile is the account's own page.
 */
const AccountMenu = ({ canLogOut }: { canLogOut: boolean }) => {
  const { t } = useTranslation();
  const account = useAccount();
  const { profileAddress, logOut } = useSignIn();
  const address: string = profileAddress || account?.author?.address || '';
  const userAddress = `u/${profileAddress ? getShortDisplayAddress(profileAddress) : getDisplayAddress(account?.author?.shortAddress || '')}`;
  const displayName: string | undefined = account?.author?.displayName;
  // A signed-in account whose profile was not created yet retries it from its own profile page.
  const profilePath = canLogOut && profileAddress ? `/u/${profileAddress}` : '/profile';
  const avatar = address ? (
    <ModernCommunityAvatar address={address} size='medium' />
  ) : (
    <span className={styles.userAvatar}>
      <UserIcon size={18} />
    </span>
  );

  const handleLogOut = () =>
    void logOut().catch((error: unknown) => {
      console.error(error);
      alert(error instanceof Error ? error.message : String(error));
    });

  return (
    <Menu modal={false}>
      <MenuTrigger id={TRIGGER_ID} className={styles.userButton} aria-label={t('account')}>
        {avatar}
        <ChevronDownIcon size={16} />
      </MenuTrigger>
      <MenuContent className={styles.menu} aria-label={t('account')} align='end' sideOffset={6} collisionPadding={8}>
        <MenuItem className={`${styles.menuItem} ${styles.menuProfileItem}`} render={<Link to={profilePath} />}>
          {avatar}
          <span className={styles.menuItemStack}>
            <span className={styles.sentenceCase}>{t('view_profile')}</span>
            <span className={styles.menuItemDetail}>{displayName ? `${displayName} · ${userAddress}` : userAddress}</span>
          </span>
        </MenuItem>
        <DarkModeItem />
        <SettingsItem />
        {canLogOut && (
          <MenuItem className={styles.menuItem} render={<button type='button' />} onSelect={handleLogOut}>
            <LogOutIcon />
            <span className={`${styles.menuItemText} ${styles.sentenceCase}`}>{t('log_out')}</span>
          </MenuItem>
        )}
        <MenuSeparator className={styles.menuDivider} />
        <AboutItem />
      </MenuContent>
    </Menu>
  );
};

const ModernUserMenu = () => {
  const { available, signedIn } = useSignIn();
  if (available && !signedIn) return <SignedOutMenu />;
  return <AccountMenu canLogOut={signedIn} />;
};

export default ModernUserMenu;
