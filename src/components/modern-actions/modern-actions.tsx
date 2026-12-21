import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import useDownvote from '../../hooks/use-downvote';
import useFailedCommentActions from '../../hooks/use-failed-comment-actions';
import useUpvote from '../../hooks/use-upvote';
import { copyToClipboard } from '../../lib/utils/clipboard-utils';
import { onDraftAction } from '../../lib/utils/comment-utils';
import { getThreadPermissions } from '../../lib/utils/post-utils';
import { DownvoteIcon, ShareIcon, UpvoteIcon } from '../modern-icons';
import { modernStyles } from '../modern-layout';
import styles from './modern-actions.module.css';

interface ModernVoteButtonsProps {
  comment: Comment;
  score: string;
  /** Posts use a filled pill; comments use the quieter plain control. */
  variant?: 'pill' | 'plain';
  /** The thread takes no votes, such as a reply under a locked post. */
  disabled?: boolean;
}

export const ModernVoteButtons = ({ comment, score, variant = 'pill', disabled: isThreadClosed }: ModernVoteButtonsProps) => {
  const { t } = useTranslation();
  const [upvoted, upvote] = useUpvote(comment);
  const [downvoted, downvote] = useDownvote(comment);
  // A comment takes votes once it is published, and not after it is removed, deleted, locked or archived, which a feed
  // card's post carries itself; a reply learns its thread's state from the caller.
  const disabled = !getThreadPermissions(comment, false).canVote || Boolean(isThreadClosed);

  return (
    <div className={`${styles.votes} ${styles[variant]} ${upvoted ? styles.upvoted : ''} ${downvoted ? styles.downvoted : ''}`}>
      <button
        type='button'
        className={`${styles.voteButton} ${styles.upvoteButton}`}
        aria-label={t('upvote')}
        aria-pressed={upvoted}
        disabled={disabled}
        onClick={() => upvote()}
      >
        <UpvoteIcon size={variant === 'plain' ? 16 : 18} />
      </button>
      <span className={styles.score}>{score}</span>
      <button
        type='button'
        className={`${styles.voteButton} ${styles.downvoteButton}`}
        aria-label={t('downvote')}
        aria-pressed={downvoted}
        disabled={disabled}
        onClick={() => downvote()}
      >
        <DownvoteIcon size={variant === 'plain' ? 16 : 18} />
      </button>
    </div>
  );
};

interface ModernShareButtonProps {
  className: string;
  iconSize?: number;
  /** The link to copy; the button is disabled until there is one. */
  url: string | undefined;
}

/** Copies a link and confirms it in place. */
export const ModernShareButton = ({ className, iconSize = 18, url }: ModernShareButtonProps) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timeout);
  }, [copied]);

  const share = async () => {
    if (!url) return;
    try {
      await copyToClipboard(url);
      setCopied(true);
    } catch (error) {
      console.error(error);
    }
  };

  return (
    <button type='button' className={className} onClick={share} disabled={!url}>
      <ShareIcon size={iconSize} />
      <span className={styles.label} aria-live='polite'>
        {copied ? t('link_copied') : t('share')}
      </span>
    </button>
  );
};

const FailedPublishNotice = ({ comment }: { comment: Comment }) => {
  const { t } = useTranslation();
  const { canAbandon, canRetry, notice, isBusy, abandon, retry, saveAgain } = useFailedCommentActions(comment);
  const errorId = useId();
  if (!canAbandon && !notice && !saveAgain) return null;

  return (
    <div className={styles.failedNotice}>
      <p className={styles.failedNoticeText}>
        {(notice || !saveAgain) && <span className={modernStyles.sentenceCase}>{t(notice ?? 'failed_publish_notice')}</span>}
        {saveAgain && (
          <span id={errorId} role='alert'>
            {' '}
            {t('cancelled_draft_save_error')}
          </span>
        )}
      </p>
      {(canAbandon || saveAgain) && (
        <div className={styles.failedNoticeActions}>
          {saveAgain && (
            <button type='button' className={styles.failedNoticeButton} aria-describedby={errorId} disabled={isBusy} onClick={onDraftAction(comment, saveAgain, 'save')}>
              {t('try_saving_again')}
            </button>
          )}
          {canRetry && (
            <button type='button' className={styles.failedNoticeButton} disabled={isBusy} onClick={onDraftAction(comment, retry)}>
              <span className={modernStyles.sentenceCase}>{t('retry_publish')}</span>
            </button>
          )}
          {canAbandon && (
            <button type='button' className={styles.failedNoticeButton} disabled={isBusy} onClick={onDraftAction(comment, abandon)}>
              <span className={modernStyles.sentenceCase}>{t('abandon_publish')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

/** Under a comment or post that failed to publish, which only its author sees: says so, and retries or abandons it. */
export const ModernFailedPublishNotice = ({ comment }: { comment: Comment }) =>
  comment.state === 'failed' || comment.state === 'unconfirmed' || comment.publishingState === 'cancellation-pending' ? (
    <FailedPublishNotice key={comment.publishAttemptId} comment={comment} />
  ) : null;
