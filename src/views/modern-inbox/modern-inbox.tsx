import { Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Virtuoso } from 'react-virtuoso';
import type { Notification as InboxNotification } from '@bitsocial/bitsocial-react-hooks';
import DirectMessages from '../../components/direct-messages';
import useDmTabs from '../../hooks/use-dm-tabs';
import useInbox, { type InboxTab } from '../../hooks/use-inbox';
import ErrorDisplay from '../../components/error-display';
import { InboxActions, NotificationActions } from '../../components/inbox-actions';
import { ModernColumns, modernStyles } from '../../components/modern-layout';
import ModernReplyCard from '../../components/modern-reply-card';
import { ModernUserFeedStatus, ModernUserTabs } from '../../components/modern-user-profile';
import { getNotificationKey, isModerationNotification } from '../../lib/utils/notification-utils';
import ModerationNotification from './moderation-notification';
import styles from './modern-inbox.module.css';

const TABS: { tab: InboxTab; path: string; labelKey: string }[] = [
  { tab: 'all', path: '/inbox', labelKey: 'all' },
  { tab: 'unread', path: '/inbox/unread', labelKey: 'unread' },
  { tab: 'commentreplies', path: '/inbox/commentreplies', labelKey: 'comment_replies' },
  { tab: 'postreplies', path: '/inbox/postreplies', labelKey: 'post_replies' },
];

const Notification = ({ notification }: { notification: InboxNotification }) => {
  const { t } = useTranslation();
  if (isModerationNotification(notification)) return <ModerationNotification notification={notification} />;
  // A reply straight under the post answers the account's post; any deeper one answers its comment.
  const label = notification.parentCid === notification.postCid ? t('post_reply') : t('comment_reply');
  return <ModernReplyCard reply={notification} label={label} unread={!notification.markedAsRead} />;
};

/** Replies to the account's posts and comments, and the mods' decisions on them. */
const ModernInbox = () => {
  const { t } = useTranslation();
  const inbox = useInbox();
  const dm = useDmTabs(inbox.pathname);
  const { account, tab, notifications, comments, error, shouldShowError } = inbox;

  const inboxTitle = `${t('inbox').charAt(0).toUpperCase()}${t('inbox').slice(1)}`;
  useEffect(() => {
    document.title = `${inboxTitle} - Seedit`;
  }, [inboxTitle]);

  const tabs = TABS.map(({ tab: name, path, labelKey }) => ({ path, label: t(labelKey), isActive: !dm.selected && name === tab })).concat(dm.tabs);

  return (
    <ModernColumns>
      <header className={styles.header}>
        <h1 className={styles.heading}>{inboxTitle}</h1>
        {!dm.selected && account && notifications.length > 0 && <InboxActions inbox={inbox} buttonClassName={modernStyles.secondaryButton} modern />}
      </header>
      <ModernUserTabs tabs={tabs} label={inboxTitle} wrap={dm.tabs.length > 0} />
      {dm.selected && DirectMessages ? (
        <Suspense fallback={<ModernUserFeedStatus text={t('loading')} />}>
          <DirectMessages tab={dm.selected} modern retryClassName={modernStyles.secondaryButton} />
        </Suspense>
      ) : (
        <>
          {shouldShowError && (
            <div className={styles.error}>
              <ErrorDisplay error={error} />
            </div>
          )}
          {comments.length === 0 ? (
            <ModernUserFeedStatus text={t('nothing_found')} />
          ) : (
            <Virtuoso
              increaseViewportBy={{ bottom: 1200, top: 600 }}
              data={comments}
              computeItemKey={(index, notification) => (notification && getNotificationKey(notification)) || index}
              itemContent={(_index, notification) => (
                <div className={styles.notification}>
                  <Notification notification={notification} />
                  <NotificationActions inbox={inbox} notification={notification} modern />
                </div>
              )}
              useWindowScroll={true}
            />
          )}
        </>
      )}
    </ModernColumns>
  );
};

export default ModernInbox;
