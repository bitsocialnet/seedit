import { useTranslation } from 'react-i18next';
import type { Notification } from '@bitsocial/bitsocial-react-hooks';
import type useInbox from '../../hooks/use-inbox';
import styles from './inbox-actions.module.css';

type Inbox = ReturnType<typeof useInbox>;

export const InboxActions = ({ inbox, buttonClassName, modern }: { inbox: Inbox; buttonClassName: string; modern?: boolean }) => {
  const { t } = useTranslation();
  const dismissAll = () => {
    if (window.confirm(t('dismiss_all_notifications_confirm'))) void inbox.deleteAllNotifications();
  };
  return (
    <div className={modern ? styles.modernBulk : undefined}>
      <button type='button' className={buttonClassName} onClick={() => inbox.markAsRead()} disabled={!inbox.unreadNotificationCount}>
        <span>{t('mark_all_read')}</span>
      </button>
      <button type='button' className={buttonClassName} onClick={dismissAll}>
        <span>{t('dismiss_all_notifications')}</span>
      </button>
    </div>
  );
};

export const NotificationActions = ({ inbox, notification, modern }: { inbox: Inbox; notification: Notification; modern?: boolean }) => {
  const { t } = useTranslation();
  if (!notification.cid) return null;
  // Two moderation events and a reply may share a CID. Pass the original type and timestamp too.
  const toggle = () => (notification.markedAsRead ? inbox.markAsUnread(notification) : inbox.markAsRead(notification));
  return (
    <div className={modern ? styles.modern : styles.classic}>
      <button type='button' onClick={toggle}>
        {notification.markedAsRead ? t('mark_unread') : t('mark_read')}
      </button>
      <button type='button' onClick={() => inbox.deleteNotification(notification)}>
        {t('dismiss_notification')}
      </button>
    </div>
  );
};
