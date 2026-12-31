import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useCommunity } from '@bitsocial/bitsocial-react-hooks';
import useVisibleAccountCommunities from '../../hooks/use-visible-account-communities';
import useSubscriptionOrder, { type ReorderLink } from '../../hooks/use-subscription-order';
import { useCommunityLink } from '../../hooks/use-community-display-name';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import { DIRECTORY_INDEX_PATH } from '../../lib/utils/community-route-utils';
import { isAllView, isHomeView } from '../../lib/utils/view-utils';
import useModernNavStore from '../../stores/use-modern-nav-store';
import useRecentCommunitiesStore from '../../stores/use-recent-communities-store';
import BugReportItem from '../bug-report-item';
import ModernCommunityAvatar from '../modern-community-avatar';
import { CompassIcon, DirectoryIcon, GlobeIcon, HomeIcon, MenuIcon, ShieldIcon } from '../modern-icons';
import styles from './modern-layout.module.css';

// A community is not highlighted while it is open: its page already shows which community it is.
const NavCommunity = ({ address, reorder }: { address: string; reorder?: ReorderLink }) => {
  // Only what is already cached: the nav must not start a network load for every subscription.
  const community = useCommunity({ community: getCommunityIdentifier(address), onlyIfCached: true });
  const { name: communityName, path: communityPath } = useCommunityLink(address);

  return (
    <li>
      <Link to={communityPath} className={styles.navItem} title={address} {...reorder?.(address)}>
        <ModernCommunityAvatar address={address} avatarUrl={community?.suggested?.avatarUrl} />
        <span className={styles.navLabel}>s/{communityName}</span>
      </Link>
    </li>
  );
};

const footerLinks = [
  { label: 'Blog', href: 'https://bitsocial.net/blog?q=seedit' },
  { label: 'About', to: '/about' },
  { label: 'Changelog', to: '/changelog' },
  { label: 'Docs', href: 'https://bitsocial.net/docs' },
  { label: 'Contributors', href: 'https://github.com/bitsocialnet/seedit/graphs/contributors' },
  { label: 'Seedit Gold', to: '/gold' },
];

/** The site footer's links and license line, under the communities as reddit's navigation ends with its own. */
const NavFooter = () => (
  <footer className={styles.navFooter}>
    <ul className={styles.navFooterLinks}>
      {footerLinks.map(({ label, href, to }) => (
        <li key={label}>
          {to ? (
            <Link to={to}>{label}</Link>
          ) : (
            <a href={href} target='_blank' rel='noopener noreferrer'>
              {label}
            </a>
          )}
        </li>
      ))}
      <BugReportItem />
    </ul>
    <p className={styles.navFooterLegal}>
      Seedit is FOSS under GPL-3.0-or-later.{' '}
      <a className={styles.navFooterPoweredBy} href='https://bitsocial.net' target='_blank' rel='noopener noreferrer'>
        Powered by Bitsocial
        <img src='assets/logo/bitsocial.svg' alt='' width='20' height='20' />
      </a>
    </p>
  </footer>
);

/** The communities visited last, latest first, as reddit's navigation lists them. */
const NavRecentCommunities = () => {
  const { t } = useTranslation();
  const recentCommunities = useRecentCommunitiesStore((state) => state.addresses);
  if (recentCommunities.length === 0) return null;

  return (
    <div className={styles.navSection}>
      <h2 className={styles.navHeading}>{t('recent')}</h2>
      <ul className={styles.navList}>
        {recentCommunities.map((address) => (
          <NavCommunity key={address} address={address} />
        ))}
      </ul>
    </div>
  );
};

interface ModernNavProps {
  isOpen: boolean;
  onClose: () => void;
}

const ModernNav = ({ isOpen, onClose }: ModernNavProps) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { subscriptions, reorder } = useSubscriptionOrder('vertical');
  const isHome = isHomeView(pathname);
  const isAll = isAllView(pathname);
  const isDirectories = pathname === DIRECTORY_INDEX_PATH || pathname.startsWith(`${DIRECTORY_INDEX_PATH}/`);
  const isCommunities = !isDirectories && (pathname === '/communities' || pathname.startsWith('/communities/'));
  // s/mod is offered once the account moderates a community
  const moderatesCommunities = Object.keys(useVisibleAccountCommunities().accountCommunities ?? {}).length > 0;
  const isMod = pathname === '/s/mod' || pathname.startsWith('/s/mod/');

  const isCollapsed = useModernNavStore((state) => state.isCollapsed);
  const setCollapsed = useModernNavStore((state) => state.setCollapsed);
  // A click on the button collapses the navigation with the pointer still over it, which would hold it open as the
  // hover flyout: it slides away at once instead, and the hover opens it again once the pointer has left.
  const [isJustCollapsed, setJustCollapsed] = useState(false);
  const toggleCollapsed = () => {
    setCollapsed(!isCollapsed);
    setJustCollapsed(!isCollapsed);
  };

  return (
    <>
      {isOpen && <button type='button' className={styles.navBackdrop} aria-label={t('close')} tabIndex={-1} onClick={onClose} />}
      {/* From 1024px the navigation can collapse to a strip; the pointer over the strip slides it out over the page. */}
      <div
        className={`${styles.navRail} ${isCollapsed ? styles.navRailCollapsed : ''} ${isJustCollapsed ? styles.navRailJustCollapsed : ''}`}
        onPointerLeave={isJustCollapsed ? () => setJustCollapsed(false) : undefined}
      >
        <button
          type='button'
          className={styles.navCollapseButton}
          aria-label={isCollapsed ? t('expand_navigation') : t('collapse_navigation')}
          aria-expanded={!isCollapsed}
          aria-controls='modern-nav'
          onClick={toggleCollapsed}
        >
          <MenuIcon size={18} />
        </button>
        <nav id='modern-nav' className={`${styles.nav} ${isOpen ? styles.navOpen : ''}`} aria-label={t('navigation_menu')}>
          <ul className={styles.navList}>
            <li>
              <Link to='/' className={`${styles.navItem} ${isHome ? styles.navItemActive : ''}`} aria-current={isHome ? 'page' : undefined}>
                <HomeIcon />
                <span className={`${styles.navLabel} ${styles.sentenceCase}`}>{t('home')}</span>
              </Link>
            </li>
            <li>
              <Link to='/s/all' className={`${styles.navItem} ${isAll ? styles.navItemActive : ''}`} aria-current={isAll ? 'page' : undefined}>
                <GlobeIcon />
                <span className={`${styles.navLabel} ${styles.sentenceCase}`}>{t('all')}</span>
              </Link>
            </li>
            <li>
              <Link to='/communities' className={`${styles.navItem} ${isCommunities ? styles.navItemActive : ''}`} aria-current={isCommunities ? 'page' : undefined}>
                <CompassIcon />
                <span className={`${styles.navLabel} ${styles.sentenceCase}`}>{t('communities')}</span>
              </Link>
            </li>
            <li>
              <Link
                to={DIRECTORY_INDEX_PATH}
                className={`${styles.navItem} ${isDirectories ? styles.navItemActive : ''}`}
                aria-current={isDirectories ? 'page' : undefined}
              >
                <DirectoryIcon />
                <span className={`${styles.navLabel} ${styles.sentenceCase}`}>{t('directories')}</span>
              </Link>
            </li>
            {moderatesCommunities && (
              <li>
                <Link
                  to='/s/mod'
                  className={`${styles.navItem} ${isMod ? styles.navItemActive : ''}`}
                  aria-current={isMod ? 'page' : undefined}
                  title={t('communities_you_moderate')}
                >
                  <ShieldIcon />
                  <span className={styles.navLabel}>s/mod</span>
                </Link>
              </li>
            )}
          </ul>
          <NavRecentCommunities />
          <div className={styles.navSection}>
            <h2 className={styles.navHeading}>{t('my_communities')}</h2>
            {subscriptions.length > 0 ? (
              <ul className={styles.navList}>
                {subscriptions.map((address) => (
                  <NavCommunity key={address} address={address} reorder={reorder} />
                ))}
              </ul>
            ) : (
              <p className={`${styles.navEmpty} ${styles.sentenceCase}`}>{t('find_communities')}</p>
            )}
          </div>
          <NavFooter />
        </nav>
      </div>
    </>
  );
};

export default ModernNav;
