import { useState } from 'react';
import { autoUpdate, flip, FloatingFocusManager, offset, shift, useClick, useDismiss, useFloating, useId, useInteractions, useRole } from '@floating-ui/react';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import useCommentApproval from '../../../hooks/use-comment-approval';
import styles from './mod-menu.module.css';

/** Approve and reject buttons for a comment held for approval, shown to the community's moderators. */
const ApprovalMenu = ({ comment }: { comment: Comment }) => {
  const { t } = useTranslation();
  const { approved, rejection, setRejection, reason, setReason, approve, reject } = useCommentApproval(comment);
  const [isRejectMenuOpen, setIsRejectMenuOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    placement: 'bottom-start',
    open: isRejectMenuOpen,
    onOpenChange: setIsRejectMenuOpen,
    middleware: [offset(2), flip({ fallbackAxisSideDirection: 'end' }), shift()],
    whileElementsMounted: autoUpdate,
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([useClick(context), useDismiss(context), useRole(context)]);
  const headingId = useId();

  if (approved !== undefined) return <li className={styles.decision}>{approved ? t('approved') : t('rejected')}</li>;

  return (
    <>
      <li className={styles.button}>
        <button type='button' className={styles.textButton} onClick={() => void approve()}>
          {t('approve')}
        </button>
      </li>
      <li className={styles.button}>
        <button type='button' className={styles.textButton} ref={refs.setReference} {...getReferenceProps()}>
          {t('reject')}
        </button>
      </li>
      {isRejectMenuOpen && (
        <FloatingFocusManager context={context} modal={false}>
          <div className={styles.modal} ref={refs.setFloating} style={floatingStyles} aria-labelledby={headingId} {...getFloatingProps()}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setIsRejectMenuOpen(false);
                void reject();
              }}
            >
              <fieldset className={styles.fieldset}>
                <legend id={headingId} className={styles.legend}>
                  {t('reject')}
                </legend>
                <div className={styles.menuItem}>
                  <label>
                    <input type='radio' name='rejection' checked={rejection === 'notify'} onChange={() => setRejection('notify')} />
                    {t('reject_tell_author')}
                  </label>
                </div>
                <div className={`${styles.menuItem} ${styles.menuReason} ${styles.indented}`}>
                  <label>
                    {t('reason')} <span className={styles.optional}>({t('optional')})</span>
                    <input type='text' value={reason} disabled={rejection === 'spam'} onChange={(event) => setReason(event.target.value)} size={14} />
                  </label>
                </div>
                <div className={styles.menuItem}>
                  <label>
                    <input type='radio' name='rejection' checked={rejection === 'spam'} onChange={() => setRejection('spam')} />
                    <span className={styles.purged}>{t('reject_as_spam')}</span>
                  </label>
                </div>
              </fieldset>
              <div className={styles.bottom}>
                <button type='submit'>{t('reject')}</button>
              </div>
            </form>
          </div>
        </FloatingFocusManager>
      )}
    </>
  );
};

export default ApprovalMenu;
