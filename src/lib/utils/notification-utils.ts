import type { Notification } from '@bitsocial/bitsocial-react-hooks';

// mods approved, disapproved or removed one of the account's comments, which is in notification.comment
export const isModerationNotification = (notification?: Notification) =>
  notification?.type === 'commentApproved' || notification?.type === 'commentDisapproved' || notification?.type === 'commentRemoved';

// a moderation notification has the cid of the account's own comment, which a reply notification can also have
export const getNotificationKey = (notification: Notification): string | undefined =>
  isModerationNotification(notification) ? `${notification.type}:${notification.cid}` : notification.cid;

// literal keys so translation audits find them
const moderationNotificationMessageKeys = {
  post: {
    commentApproved: ['post_approved', 'post_approved_message'],
    commentDisapproved: ['post_not_approved', 'post_not_approved_message'],
    commentRemoved: ['post_removed', 'post_removed_message'],
  },
  comment: {
    commentApproved: ['comment_approved', 'comment_approved_message'],
    commentDisapproved: ['comment_not_approved', 'comment_not_approved_message'],
    commentRemoved: ['comment_removed', 'comment_removed_message'],
  },
} as const;

/** The translation keys of a moderation notification's subject and message. */
export const getModerationNotificationMessageKeys = (notification: Notification) => {
  const kind = notification.parentCid ? 'comment' : 'post';
  const type = notification.type as keyof (typeof moderationNotificationMessageKeys)['post'];
  return moderationNotificationMessageKeys[kind][type] || moderationNotificationMessageKeys[kind].commentRemoved;
};

/** The start of the account's moderated comment, to tell which one it is. */
export const getModerationNotificationPreview = (notification: Notification, maxLength: number) => {
  const text: string = (notification.comment?.title || notification.comment?.content || notification.comment?.link || '').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength).trim()}...` : text;
};
