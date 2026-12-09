import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Notification, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { useCommunityName } from '../../../hooks/use-community-display-name';
import { getCommunityIdentifier } from '../../../hooks/use-community-identifier';
import { getCommunityPath, getCommunityPostPath } from '../../../lib/utils/community-route-utils';
import { getModerationNotificationMessageKeys, getModerationNotificationPreview } from '../../../lib/utils/notification-utils';
import { formatLocalizedUTCTimestamp, getFormattedTimeAgo } from '../../../lib/utils/time-utils';
import ModernCommunityAvatar from '../../../components/modern-community-avatar';
import styles from './moderation-notification.module.css';

/** Tells the author the mods approved, disapproved or removed one of their posts or comments. */
const ModerationNotification = ({ notification }: { notification: Notification }) => {
  const { t, i18n } = useTranslation();
  const { cid, communityAddress, markedAsRead, reason, timestamp } = notification;
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress), onlyIfCached: true } : undefined);
  const communityName = useCommunityName()(communityAddress);
  const [subjectKey, messageKey] = getModerationNotificationMessageKeys(notification);
  const commentPreview = getModerationNotificationPreview(notification, 300);

  return (
    <article className={`${styles.card} ${markedAsRead ? '' : styles.unread}`}>
      <div className={styles.meta}>
        {communityAddress && (
          <Link to={getCommunityPath(communityAddress)} className={styles.community} title={communityAddress}>
            <ModernCommunityAvatar address={communityAddress} avatarUrl={community?.suggested?.avatarUrl} />
            <span className={styles.communityName}>s/{communityName}</span>
          </Link>
        )}
        <span className={styles.dot} aria-hidden='true'>
          ·
        </span>
        <time dateTime={timestamp ? new Date(timestamp * 1000).toISOString() : undefined} title={formatLocalizedUTCTimestamp(timestamp, i18n.language)}>
          {getFormattedTimeAgo(timestamp)}
        </time>
      </div>
      <p className={styles.subject}>
        <span className={styles.label}>{t(subjectKey)}</span>
        {commentPreview &&
          (communityAddress && cid ? (
            <Link to={getCommunityPostPath(communityAddress, cid)} className={styles.commentTitle}>
              {commentPreview}
            </Link>
          ) : (
            <span className={styles.commentTitle}>{commentPreview}</span>
          ))}
      </p>
      <div className={styles.message}>
        <p>{t(messageKey)}</p>
        {reason && (
          <p>
            <span className={styles.sentenceCase}>{t('reason')}</span>: {reason}
          </p>
        )}
      </div>
    </article>
  );
};

export default ModerationNotification;
