import type { Comment } from '@bitsocial/bitsocial-react-hooks';

/** Hooks align updates with loaded rows. A reset or a dismissal can replace a row before its updates arrive. */
export const refreshLoadedComments = (loaded: Comment[], updates: Comment[]): Comment[] => {
  if (!updates?.length) return loaded;
  let refreshed: Comment[] | undefined;
  for (let index = 0; index < loaded.length; index++) {
    const current = loaded[index];
    const update = updates[index];
    if (!current.cid || current.cid !== update?.cid || (update.updatedAt ?? 0) <= (current.updatedAt ?? 0)) continue;
    refreshed ??= loaded.slice();
    refreshed[index] = update;
  }
  return refreshed ?? loaded;
};

// Helper to safely extract the community address from a Comment object.
export const getCommentCommunityAddress = (comment?: unknown): string | undefined => {
  if (!comment || typeof comment !== 'object') {
    return undefined;
  }

  const record = comment as { communityAddress?: unknown };

  if (typeof record.communityAddress === 'string' && record.communityAddress) {
    return record.communityAddress;
  }

  return undefined;
};

/**
 * useComment reports `failed` both for the account's own comment whose publication failed and for any comment whose
 * load failed. Only the account's own comment carries its account `index`, and bitsocial-react-hooks never marks that
 * one `failed` because of a failed load, so `failed` with an index is a failed publication and without one a failed load.
 */
export const isCommentPublicationFailed = (comment?: { state?: string; index?: number }): boolean => comment?.state === 'failed' && typeof comment.index === 'number';

// An expired local row also has state "failed". Only a recorded publishing failure establishes rejection.
export const isUnconfirmedPublication = (comment?: { state?: string; publishingState?: string; index?: number }): boolean =>
  comment?.state === 'unconfirmed' || (isCommentPublicationFailed(comment) && comment?.publishingState !== 'failed');

type DraftIdentity = { accountId?: string; publishAttemptId?: string };

// A slow write can finish between taps, even across a remount. WebKit counts each tap as a
// single click, so protect the save location through settlement and the next 500 ms.
const saveLocations = new Set<DraftIdentity & { x: number; y: number }>();
export const onDraftAction =
  ({ accountId, publishAttemptId }: DraftIdentity, action: () => Promise<void>, kind?: 'save') =>
  async ({ detail, clientX, clientY }: { detail: number; clientX: number; clientY: number }) => {
    if (detail > 1) return;
    if (!detail || !publishAttemptId) return action(); // Keyboard activation has detail 0.
    for (const save of saveLocations) {
      if (save.accountId === accountId && save.publishAttemptId === publishAttemptId && Math.hypot(clientX - save.x, clientY - save.y) <= 24) return;
    }
    if (kind !== 'save') return action();

    const location = { accountId, publishAttemptId, x: clientX, y: clientY };
    saveLocations.add(location);
    try {
      await action();
    } finally {
      setTimeout(() => saveLocations.delete(location), 500);
    }
  };

// The account view reports a pending local cancellation save as pending, even though the exchange stopped.
export const isPendingPublication = (comment?: { state?: string; publishingState?: string }) =>
  comment?.publishingState !== 'cancellation-pending' && comment?.state !== 'failed' && comment?.state !== 'unconfirmed' && comment?.state !== 'succeeded';

/**
 * Whether a moderator banned the author for this comment. pkc-js 0.0.158+ sets authorBanExpiresAt only on the comment a
 * ban was published on, and keeps it after the ban ends; author.community.banExpiresAt is the author-wide ban and is on
 * every comment of a banned author, so it can't tell which comment the ban was for.
 */
export const isAuthorBannedForComment = (comment?: { authorBanExpiresAt?: unknown }): boolean =>
  typeof comment?.authorBanExpiresAt === 'number' && comment.authorBanExpiresAt > 0;

/** A comment whose load failed, as opposed to the account's own comment whose publication failed. */
export const isCommentLoadFailed = (comment?: { state?: string; index?: number }): boolean => comment?.state === 'failed' && typeof comment.index !== 'number';
