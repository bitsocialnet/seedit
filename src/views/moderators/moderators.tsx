import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type Community, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import useResolvedCommunityRoute from '../../hooks/use-resolved-community-route';
import useScrollToTop from '../../hooks/use-scroll-to-top';
import useUiModeStore from '../../stores/use-ui-mode-store';
import { getCommunityLoadError } from '../../lib/utils/community-load-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import { getProfilePath } from '../../lib/utils/view-utils';
import ErrorDisplay from '../../components/error-display';
import { getModerationTeam } from '../../components/moderation-team-link';
import { ModernColumns } from '../../components/modern-layout';
import { modernStaticPageStyles as modernStyles } from '../../components/modern-static-page';
import styles from './moderators.module.css';

const TeamStatus = ({ community, missing, hasTeam }: { community?: Community; missing: boolean; hasTeam: boolean }) => {
  const { t } = useTranslation();
  if (missing || community?.firstLoadFailed || community?.state === 'failed') return <p role='alert'>{t('failed')}</p>;
  if (hasTeam) return null;
  const loaded = community?.roles || community?.updatedAt || community?.createdAt || community?.state === 'succeeded';
  return <p role='status'>{loaded ? t('nothing_found') : t('loading')}</p>;
};

const Moderators = () => {
  const modern = useUiModeStore((state) => state.uiMode === 'modern');
  const { t } = useTranslation();
  useScrollToTop();
  const { communityAddress, isResolving, error: routeError } = useResolvedCommunityRoute();
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress) } : undefined);
  const title = community?.title || communityAddress;
  const heading = t('about_moderation_team');
  useEffect(() => {
    document.title = [heading, title, 'Seedit'].filter(Boolean).join(' - ');
  }, [heading, title]);

  const team = getModerationTeam(community?.roles);
  const error = routeError || getCommunityLoadError(community);
  const content = (
    <section className={modern ? modernStyles.page : styles.classic}>
      <h1 className={modern ? modernStyles.heading : styles.heading}>{heading}</h1>
      {communityAddress && <Link to={getCommunityPath(communityAddress)}>{title}</Link>}
      {error ? <ErrorDisplay error={error} /> : <TeamStatus community={community} missing={!communityAddress && !isResolving} hasTeam={team.length > 0} />}
      {team.length > 0 && (
        <ul className={styles.team}>
          {team.map(([address, { role }]) => (
            <li key={address}>
              <Link to={getProfilePath(address)}>u/{address}</Link>
              <span>{t(role)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return modern ? <ModernColumns>{content}</ModernColumns> : content;
};

export default Moderators;
