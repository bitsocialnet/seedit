import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { Notification } from '@bitsocial/bitsocial-react-hooks';
import { getShortDisplayAddress } from '../../../lib/utils/address-utils';
import { getCommunityPath, getCommunityPostPath } from '../../../lib/utils/community-route-utils';
import { getModerationNotificationMessageKeys, getModerationNotificationPreview } from '../../../lib/utils/notification-utils';
import { formatLocalizedUTCTimestamp, getFormattedTimeAgo } from '../../../lib/utils/time-utils';
import styles from './moderation-notification.module.css';

// an old.reddit-style inbox message telling the author the mods approved, disapproved or removed their comment
const ModerationNotification = ({ notification }: { notification: Notification }) => {
  const { t, i18n } = useTranslation();
  const { cid, communityAddress, markedAsRead, reason, timestamp } = notification;
  const [subjectKey, messageKey] = getModerationNotificationMessageKeys(notification);
  const commentPreview = getModerationNotificationPreview(notification, 300);

  return (
    <div className={styles.moderationNotification}>
      <div className={styles.subjectLine}>
        <span className={styles.subject}>{t(subjectKey)}</span>
        {commentPreview && communityAddress && cid && (
          <Link to={getCommunityPostPath(communityAddress, cid)} className={styles.commentLink}>
            {commentPreview}
          </Link>
        )}
      </div>
      <div className={`${styles.entry} ${markedAsRead ? '' : styles.unread}`}>
        <div className={`${styles.info} ${markedAsRead ? styles.infoRead : styles.infoUnread}`}>
          {t('from')}{' '}
          {communityAddress && (
            <Link to={getCommunityPath(communityAddress)} className={styles.community}>
              s/{getShortDisplayAddress(communityAddress)}
            </Link>
          )}{' '}
          {t('sent')} <span title={formatLocalizedUTCTimestamp(timestamp, i18n.language)}>{getFormattedTimeAgo(timestamp)}</span>
        </div>
        <div className={styles.message}>
          <p>{t(messageKey)}</p>
          {reason && (
            <p>
              {t('reason')}: {reason}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default ModerationNotification;
