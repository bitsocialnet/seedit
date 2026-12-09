import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Comment, useAccount, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import useCommentApproval from '../../hooks/use-comment-approval';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { isModeratorRole } from '../../lib/utils/post-utils';
import { modernStyles } from '../modern-layout';
import styles from './modern-comment-menu.module.css';

type Approval = ReturnType<typeof useCommentApproval>;

/** Rejecting a comment: telling its author, with an optional reason, or deleting it as spam without a word. */
const RejectDialog = ({ cid, approval, onClose }: { cid: string; approval: Approval; onClose: () => void }) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { rejection, setRejection, reason, setReason, reject } = approval;

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={`reject-${cid}`} onClose={onClose}>
      <form
        method='dialog'
        className={styles.dialogForm}
        onSubmit={(event) => {
          event.preventDefault();
          void reject();
          dialogRef.current?.close();
        }}
      >
        <h2 id={`reject-${cid}`} className={`${styles.dialogTitle} ${modernStyles.sentenceCase}`}>
          {t('reject')}
        </h2>
        <label className={styles.check}>
          <input type='radio' name='rejection' checked={rejection === 'notify'} onChange={() => setRejection('notify')} />
          <span className={modernStyles.sentenceCase}>{t('reject_tell_author')}</span>
        </label>
        <label className={`${styles.field} ${styles.indentedField}`}>
          <span className={modernStyles.sentenceCase}>
            {t('reason')} <span className={styles.muted}>({t('optional')})</span>
          </span>
          <input type='text' className={styles.input} value={reason} disabled={rejection === 'spam'} onChange={(event) => setReason(event.target.value)} />
        </label>
        <label className={styles.check}>
          <input type='radio' name='rejection' checked={rejection === 'spam'} onChange={() => setRejection('spam')} />
          <span className={`${modernStyles.sentenceCase} ${styles.danger}`}>{t('reject_as_spam')}</span>
        </label>
        <div className={styles.dialogActions}>
          <button type='button' className={modernStyles.secondaryButton} onClick={() => dialogRef.current?.close()}>
            <span className={modernStyles.sentenceCase}>{t('cancel')}</span>
          </button>
          <button type='submit' className={modernStyles.primaryButton}>
            <span className={modernStyles.sentenceCase}>{t('reject')}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
};

const ApprovalControls = ({ comment, cid }: { comment: Comment; cid: string }) => {
  const { t } = useTranslation();
  const approval = useCommentApproval(comment);
  const [isRejecting, setIsRejecting] = useState(false);

  return (
    // the card's pending approval badge says why these controls are here, so the group names it only for assistive technology
    <div className={styles.approvalBar} role='group' aria-label={t('pending_approval')}>
      {approval.approved === undefined ? (
        <>
          <button type='button' className={`${modernStyles.primaryButton} ${styles.approvalButton}`} onClick={() => void approval.approve()}>
            <span className={modernStyles.sentenceCase}>{t('approve')}</span>
          </button>
          <button type='button' className={`${modernStyles.secondaryButton} ${styles.approvalButton}`} onClick={() => setIsRejecting(true)}>
            <span className={modernStyles.sentenceCase}>{t('reject')}</span>
          </button>
        </>
      ) : (
        <span className={`${styles.approvalDecision} ${modernStyles.sentenceCase}`} role='status'>
          {approval.approved ? t('approved') : t('rejected')}
        </span>
      )}
      {isRejecting && <RejectDialog cid={cid} approval={approval} onClose={() => setIsRejecting(false)} />}
    </div>
  );
};

/** Approve and reject for a post or reply held for approval, shown to its community's moderators. */
const ModeratorApprovalBar = ({ comment, cid }: { comment: Comment; cid: string }) => {
  const communityAddress = getCommentCommunityAddress(comment);
  const accountAddress: string | undefined = useAccount()?.author?.address;
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress), onlyIfCached: true } : undefined);
  return isModeratorRole(community?.roles?.[accountAddress ?? '']?.role) ? <ApprovalControls comment={comment} cid={cid} /> : null;
};

// Only a comment held for approval mounts the moderator's controls, so other comments do not load what they use.
const ModernApprovalBar = ({ comment }: { comment: Comment }) =>
  comment.pendingApproval === true && comment.cid ? <ModeratorApprovalBar comment={comment} cid={comment.cid} /> : null;

export default ModernApprovalBar;
