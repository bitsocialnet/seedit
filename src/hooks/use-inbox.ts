import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useAccount, useNotifications } from '@bitsocial/bitsocial-react-hooks';
import { isModerationNotification } from '../lib/utils/notification-utils';
import { isInboxCommentRepliesView, isInboxPostRepliesView, isInboxUnreadView } from '../lib/utils/view-utils';

export type InboxTab = 'all' | 'unread' | 'commentreplies' | 'postreplies';

/** The account's notifications for the routed /inbox tab; both interfaces' inboxes read it. The reply tabs leave out
 * moderation notifications, which also have a parentCid and postCid: the account's own moderated comment's. */
const useInbox = () => {
  const { pathname } = useLocation();
  const account = useAccount();
  const { error, notifications, markAsRead, markAsUnread, deleteNotification, deleteAllNotifications } = useNotifications();
  const tab: InboxTab = isInboxCommentRepliesView(pathname)
    ? 'commentreplies'
    : isInboxPostRepliesView(pathname)
      ? 'postreplies'
      : isInboxUnreadView(pathname)
        ? 'unread'
        : 'all';

  const comments = useMemo(() => {
    if (!notifications) return [];
    if (tab === 'commentreplies') return notifications.filter((comment) => !isModerationNotification(comment) && comment.parentCid !== comment.postCid);
    if (tab === 'postreplies') return notifications.filter((comment) => !isModerationNotification(comment) && comment.parentCid === comment.postCid);
    if (tab === 'unread') return notifications.filter((comment) => !comment.markedAsRead);
    return notifications;
  }, [notifications, tab]);

  return {
    pathname,
    account,
    tab,
    notifications,
    comments,
    unreadNotificationCount: account?.unreadNotificationCount as number | undefined,
    markAsRead,
    markAsUnread,
    deleteNotification,
    deleteAllNotifications,
    error,
    shouldShowError: Boolean(error?.message),
  };
};

export default useInbox;
