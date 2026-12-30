import { Fragment, Suspense, useEffect, useMemo, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { StateSnapshot, Virtuoso, VirtuosoHandle } from 'react-virtuoso';
import styles from './inbox.module.css';
import Reply from '../../components/reply';
import { InboxActions, NotificationActions } from '../../components/inbox-actions';
import { getNotificationKey, isModerationNotification } from '../../lib/utils/notification-utils';
import ModerationNotification from './moderation-notification';
import DirectMessages from '../../components/direct-messages';
import useDmTabs from '../../hooks/use-dm-tabs';
import useInbox from '../../hooks/use-inbox';
import { isInboxCommentRepliesView, isInboxPostRepliesView, isInboxUnreadView } from '../../lib/utils/view-utils';
import { useTranslation } from 'react-i18next';
import upperFirst from 'lodash/upperFirst';
import ErrorDisplay from '../../components/error-display';

const lastVirtuosoStates: { [key: string]: StateSnapshot } = {};

const InboxTabs = ({ selected, tabs }: ReturnType<typeof useDmTabs>) => {
  const { t } = useTranslation();
  const location = useLocation();
  const isInInboxCommentRepliesView = isInboxCommentRepliesView(location.pathname);
  const isInInboxPostRepliesView = isInboxPostRepliesView(location.pathname);
  const isInInboxUnreadView = isInboxUnreadView(location.pathname);
  const isInAllView = !selected && !isInInboxCommentRepliesView && !isInInboxPostRepliesView && !isInInboxUnreadView;

  return (
    <div className={styles.inboxTabs} data-has-private={tabs.length ? true : undefined}>
      <Link to='/inbox' className={isInAllView ? styles.selected : styles.choice}>
        {t('all')}
      </Link>
      <span className={styles.separator}>|</span>
      <Link to='/inbox/unread' className={isInInboxUnreadView ? styles.selected : styles.choice}>
        {t('unread')}
      </Link>
      <span className={styles.separator}>|</span>
      <Link to='/inbox/commentreplies' className={isInInboxCommentRepliesView ? styles.selected : styles.choice}>
        {t('comment_replies')}
      </Link>
      <span className={styles.separator}>|</span>
      <Link to='/inbox/postreplies' className={isInInboxPostRepliesView ? styles.selected : styles.choice}>
        {t('post_replies')}
      </Link>
      {tabs.map(({ path, label, isActive }) => (
        <Fragment key={path}>
          <span className={styles.separator}>|</span>
          <Link to={path} className={isActive ? styles.selected : styles.choice} aria-current={isActive ? 'page' : undefined}>
            {label}
          </Link>
        </Fragment>
      ))}
    </div>
  );
};

const PublicInbox = ({ inbox }: { inbox: ReturnType<typeof useInbox> }) => {
  const { t } = useTranslation();
  const { account, tab, notifications, comments, error, shouldShowError: shouldShowErrorToUser } = inbox;
  const isInInboxCommentRepliesView = tab === 'commentreplies';
  const isInInboxPostRepliesView = tab === 'postreplies';
  const isInInboxUnreadView = tab === 'unread';

  // save last virtuoso state on each scroll, keyed by the account and tab it belongs to
  const virtuosoRef = useRef<VirtuosoHandle | null>(null);
  const virtuosoStateKey = `${account?.author?.address}/${tab}`;
  const lastVirtuosoState = lastVirtuosoStates?.[virtuosoStateKey];
  useEffect(() => {
    const setLastVirtuosoState = () =>
      virtuosoRef.current?.getState((snapshot) => {
        // TODO: not sure if checking for empty snapshot.ranges works for all scenarios
        if (snapshot?.ranges?.length) {
          lastVirtuosoStates[virtuosoStateKey] = snapshot;
        }
      });
    window.addEventListener('scroll', setLastVirtuosoState);
    // clean listener on unmount
    return () => window.removeEventListener('scroll', setLastVirtuosoState);
  }, [virtuosoStateKey]);

  const documentTitle = useMemo(() => {
    let title = upperFirst(t('inbox'));
    if (isInInboxUnreadView) {
      title += ` - ${upperFirst(t('unread'))}`;
    } else if (isInInboxCommentRepliesView) {
      title += ` - ${upperFirst(t('comment_replies'))}`;
    } else if (isInInboxPostRepliesView) {
      title += ` - ${upperFirst(t('post_replies'))}`;
    }
    return `${title} - Seedit`;
  }, [isInInboxCommentRepliesView, isInInboxPostRepliesView, isInInboxUnreadView, t]);

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <>
      <div className={styles.markAllAsReadButton}>
        {account && notifications.length ? (
          <InboxActions inbox={inbox} buttonClassName={styles.markAsReadButton} />
        ) : (
          <div className={styles.noNotifications}>{t('nothing_found')}</div>
        )}
      </div>
      {shouldShowErrorToUser && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <Virtuoso
        increaseViewportBy={{ bottom: 1200, top: 600 }}
        data={comments}
        computeItemKey={(index, notification) => (notification && getNotificationKey(notification)) || index}
        itemContent={(index, notification) => (
          <div className={styles.notification}>
            {isModerationNotification(notification) ? (
              <ModerationNotification notification={notification} />
            ) : (
              <Reply index={index} isSingleReply={true} reply={notification} isNotification={true} />
            )}
            <NotificationActions inbox={inbox} notification={notification} />
          </div>
        )}
        useWindowScroll={true}
        ref={virtuosoRef}
        restoreStateFrom={lastVirtuosoState}
        initialScrollTop={lastVirtuosoState?.scrollTop}
      />
    </>
  );
};

const Inbox = () => {
  const { t } = useTranslation();
  const inbox = useInbox();
  const dm = useDmTabs(inbox.pathname);
  return (
    <div className={styles.content}>
      <InboxTabs {...dm} />
      {dm.selected && DirectMessages ? (
        <Suspense fallback={<p role='status'>{t('loading')}</p>}>
          <DirectMessages tab={dm.selected} modern={false} />
        </Suspense>
      ) : (
        <PublicInbox inbox={inbox} />
      )}
    </div>
  );
};

export default Inbox;
