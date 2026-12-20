import { useEffect, useLayoutEffect, useRef } from 'react';
import { useMatch } from 'react-router-dom';
import { type Notification, useAccount, useNotifications } from '@bitsocial/bitsocial-react-hooks';
import localForageLru from '@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js';
import useContentOptionsStore from '../../stores/use-content-options-store';
import { prepareLocalNotification } from '../../lib/push';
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

const getReplyNotificationPayload = (notification: Notification) => {
  const content = stripCommentPostOptionMarkers(notification.content, notification, notification.communityAddress);
  return {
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
};

const notifyOnce = async (notification: Notification, key: string, signal: AbortSignal) => {
  const payload = isModerationNotification(notification) ? getModerationNotificationPayload(notification) : getReplyNotificationPayload(notification);
  const send = await prepareLocalNotification(payload);
  if (!send || signal.aborted) return;

  const deliver = async () => {
    if ((await sentNotificationsDb.getItem(key)) === true || signal.aborted) return;
    await send();
    // Even if we switch accounts after handoff, another tab still needs this marker.
    await sentNotificationsDb.setItem(key, true);
  };

  // Keep the status read, handoff and write together across same-origin tabs.
  if (navigator.locks) await navigator.locks.request(`seeditSentNotifications:${key}`, deliver);
  else await deliver();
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

  const inbox = useMatch('/inbox/*');
  const canNotify = enableLocalNotifications && !inbox;
  const delivery = useRef<AbortSignal | undefined>(undefined);

  // Invalidate pending work on exit, including a switch away and back. A new list
  // or a move between two eligible routes must leave earlier replies in flight.
  useLayoutEffect(() => {
    if (!accountId || !canNotify) return;
    const controller = new AbortController();
    delivery.current = controller.signal;
    return () => controller.abort();
  }, [accountId, canNotify]);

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

    const signal = delivery.current;
    for (const notification of notifications) {
      const key = getSentNotificationKey(notification);
      if (!key || seenReplies.cids.has(key)) continue;
      seenReplies.cids.add(key);
      if (canNotify && signal) {
        void notifyOnce(notification, key, signal).catch((error) => console.error('Error delivering local notification:', error));
      }
    }
  }, [accountId, notifications, canNotify]);

  return null; // This component doesn't render anything
};

export default NotificationHandler;
