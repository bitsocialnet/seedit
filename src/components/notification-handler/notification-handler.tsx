import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { type Notification, useAccount, useNotifications } from '@bitsocial/bitsocial-react-hooks';
import localForageLru from '@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js';
import useContentOptionsStore from '../../stores/use-content-options-store';
import { showLocalNotification } from '../../lib/push';
import { getCommunityPostPath } from '../../lib/utils/community-route-utils';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { stripCommentPostOptionMarkers } from '../../lib/utils/fivechan-post-options';
import { getModerationNotificationPreview, getNotificationKey, isModerationNotification } from '../../lib/utils/notification-utils';

// Create LRU storage instance for tracking sent notifications
const sentNotificationsDb = localForageLru.createInstance({ name: 'seeditSentNotifications', size: 1000 });

// Keyed by reply cid, so replies published in the same second don't suppress each other. A moderation
// notification also needs its timestamp: the hooks keep one per type for the account's comment, so a
// second removal after a restore replaces the first under the same type and cid.
const getSentNotificationKey = (notification: Notification) =>
  isModerationNotification(notification) ? `${getNotificationKey(notification)}:${notification.timestamp}` : notification.cid;

const getSentNotificationStatus = async (cid: string): Promise<boolean> => {
  const sent = await sentNotificationsDb.getItem(cid);
  return sent === true;
};

const setSentNotificationStatus = async (cid: string): Promise<void> => {
  await sentNotificationsDb.setItem(cid, true);
};

const moderationNotificationTitles: Record<string, string> = {
  commentApproved: 'was approved by the moderators',
  commentDisapproved: 'was not approved by the moderators',
  commentRemoved: 'was removed by the moderators',
};

const getModerationNotificationPayload = (notification: Notification) => {
  const preview = getModerationNotificationPreview(notification, 100);
  const reason = notification.type !== 'commentApproved' && notification.reason ? ` (reason: ${notification.reason})` : '';
  return {
    id: notification.timestamp,
    icon: '/icon.png',
    title: `Your ${notification.parentCid ? 'comment' : 'post'} ${moderationNotificationTitles[notification.type]}`,
    body: `s/${getShortDisplayAddress(notification.communityAddress)}${preview ? `: ${preview}` : ''}${reason}`,
    url: `/#${getCommunityPostPath(notification.communityAddress, notification.cid)}`,
  };
};

/**
 * This component handles listening for new notifications from the useNotifications hook
 * and triggering the platform-specific local notification display.
 * It doesn't render anything itself, but runs its logic via useEffect.
 */
const NotificationHandler = () => {
  const { enableLocalNotifications } = useContentOptionsStore();
  const accountId = useAccount()?.id;
  const { notifications } = useNotifications();

  const location = useLocation();
  // Every notification observed for the active account, notified or not, so enabling notifications,
  // leaving the inbox or switching accounts never replays the notifications already stored for the account.
  const seenRepliesRef = useRef<{ accountId: string; cids: Set<string | undefined> } | undefined>(undefined);

  useEffect(() => {
    // useNotifications returns [] until the account is loaded
    if (!accountId) {
      return;
    }

    // The first list for an account is its stored reply history: it becomes the baseline, nothing is notified.
    const seenReplies = seenRepliesRef.current;
    if (!seenReplies || seenReplies.accountId !== accountId) {
      seenRepliesRef.current = { accountId, cids: new Set(notifications.map(getSentNotificationKey)) };
      return;
    }

    const newNotifications = notifications.filter((notification) => !seenReplies.cids.has(getSentNotificationKey(notification)));
    newNotifications.forEach((notification) => seenReplies.cids.add(getSentNotificationKey(notification)));

    if (!enableLocalNotifications || location.pathname.startsWith('/inbox')) {
      return;
    }

    newNotifications.forEach(async (notification) => {
      const sentNotificationKey = getSentNotificationKey(notification);
      if (!sentNotificationKey) {
        return;
      }
      const alreadySent = await getSentNotificationStatus(sentNotificationKey);
      if (alreadySent) {
        return;
      }

      if (isModerationNotification(notification)) {
        showLocalNotification(getModerationNotificationPayload(notification));
        await setSentNotificationStatus(sentNotificationKey);
        return;
      }

      const content = stripCommentPostOptionMarkers(notification.content, notification, notification.communityAddress);
      const payload = {
        id: notification.timestamp,
        icon: '/icon.png',
        title: `You received a reply`,
        body: `u/${getDisplayAddress(notification.author.shortAddress)} replied to your post in s/${getDisplayAddress(notification.shortCommunityAddress)}${
          content
            ? `: ${content.length > 100 ? content.slice(0, 100).trim() + '...' : content.trim()}`
            : notification.link
              ? `: ${notification.link.length > 100 ? notification.link.slice(0, 100).trim() + '...' : notification.link.trim()}`
              : ''
        }`,
        url: `/#${getCommunityPostPath(notification.communityAddress, notification.cid)}`,
      };

      showLocalNotification(payload);

      // Mark this notification as sent in persistent storage
      await setSentNotificationStatus(sentNotificationKey);
    });

    // Rerun when the account, notifications, setting, or location changes
  }, [accountId, notifications, enableLocalNotifications, location.pathname]);

  return null; // This component doesn't render anything
};

export default NotificationHandler;
