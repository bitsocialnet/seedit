import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { UseAccountResult } from '@bitsocial/bitsocial-react-hooks';
import CommunityKarma from '../community-karma';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import { getFormattedTimeDuration } from '../../lib/utils/time-utils';
import { getProfileUrl } from '../../lib/utils/view-utils';
import Markdown from '../markdown';
import { ModernShareButton } from '../modern-actions';
import ModernCommunityAvatar from '../modern-community-avatar';
import { ModernRailSection, modernStyles } from '../modern-layout';
import styles from './modern-user-profile.module.css';

interface ModernProfileStatsProps {
  karma: number;
  karmaByCommunity?: UseAccountResult['karmaByCommunity'];
  contributions: number;
  /** The oldest known sign of the account, in seconds. */
  accountAgeTimestamp: number | undefined;
}

/** The profile's numbers that Seedit can know: karma, posts and replies, and how old the account is at least. */
export const ModernProfileStats = ({ karma, karmaByCommunity, contributions, accountAgeTimestamp }: ModernProfileStatsProps) => {
  const { t } = useTranslation();
  const stats = [
    { label: t('karma'), value: karma.toLocaleString('en') },
    { label: t('contributions'), value: contributions.toLocaleString('en') },
    { label: t('account_age'), value: getFormattedTimeDuration(accountAgeTimestamp) },
  ];
  return (
    <>
      <dl className={styles.statsGrid}>
        {stats.map(({ label, value }) => (
          // The value shows above its label, as on Reddit.
          <div key={label} className={styles.stat}>
            <dt className={styles.statLabel}>
              <span className={modernStyles.sentenceCase}>{label}</span>
            </dt>
            <dd className={styles.statValue}>{value}</dd>
          </div>
        ))}
      </dl>
      <CommunityKarma scores={karmaByCommunity} />
    </>
  );
};

/** Copies the profile's link. */
export const ModernProfileShareButton = ({ address }: { address: string | undefined }) => (
  <ModernShareButton className={styles.shareButton} iconSize={16} url={address ? getProfileUrl(address) : undefined} />
);

interface ModernProfileCardProps extends ModernProfileStatsProps {
  address: string | undefined;
  displayName: string | undefined;
  description?: string;
  bannerUrl?: string;
  /** Buttons for this profile, such as block. */
  actions?: ReactNode;
}

/** The rail's card about the profile, as on Reddit: its banner, name, share button, about text and numbers. */
export const ModernProfileCard = ({ address, displayName, description, bannerUrl, actions, ...stats }: ModernProfileCardProps) => {
  const [failedBannerUrl, setFailedBannerUrl] = useState<string>();
  return (
    <section className={styles.card}>
      <div className={styles.cardBanner} aria-hidden='true'>
        {bannerUrl && failedBannerUrl !== bannerUrl && <img src={bannerUrl} alt='' loading='lazy' onError={() => setFailedBannerUrl(bannerUrl)} />}
      </div>
      <div className={styles.cardBody}>
        {displayName && <h2 className={styles.cardName}>{displayName}</h2>}
        <ModernProfileShareButton address={address} />
        {description && (
          <div className={styles.cardDescription}>
            <Markdown content={description} />
          </div>
        )}
        <ModernProfileStats {...stats} />
        {actions && <div className={styles.cardActions}>{actions}</div>}
      </div>
    </section>
  );
};

/** On the account's own profile, where to change it: the profile community's settings, on the community host. */
export const ModernProfileSettings = ({ profileAddress, avatarUrl }: { profileAddress: string; avatarUrl?: string }) => {
  const { t } = useTranslation();
  return (
    <ModernRailSection title={<span className={modernStyles.sentenceCase}>{t('settings')}</span>}>
      <div className={styles.settingsRow}>
        <ModernCommunityAvatar address={profileAddress} avatarUrl={avatarUrl} size='medium' />
        <div className={styles.settingsText}>
          <span className={`${styles.settingsTitle} ${modernStyles.sentenceCase}`}>{t('profile')}</span>
          <span className={`${styles.settingsDetail} ${modernStyles.sentenceCase}`}>{t('customize_your_profile')}</span>
        </div>
        <Link to={`${getCommunityPath(profileAddress)}/settings`} className={styles.settingsButton} aria-label={`${t('update')} ${t('profile')}`}>
          <span className={modernStyles.sentenceCase}>{t('update')}</span>
        </Link>
      </div>
    </ModernRailSection>
  );
};
