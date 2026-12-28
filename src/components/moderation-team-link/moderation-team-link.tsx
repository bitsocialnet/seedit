import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import { MODERATOR_PREVIEW_SIZE } from './moderation-team';

const ModerationTeamLink = ({ address, count, className }: { address: string; count: number; className?: string }) => {
  const { t } = useTranslation();
  const hidden = count - MODERATOR_PREVIEW_SIZE;
  return (
    <Link className={className} to={`${getCommunityPath(address)}/about/moderators`}>
      {hidden > 0 ? t('more_moderators', { count: hidden }) : t('about_moderation_team')}
    </Link>
  );
};

export default ModerationTeamLink;
