import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { type Comment, useAccount, useBlock, useCommunity, useSaveComment } from '@bitsocial/bitsocial-react-hooks';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@ui-sdk/react/menu';
import useStartCrosspost from '../../hooks/use-start-crosspost';
import useCommentEdit from '../../hooks/use-comment-edit';
import useCommentModeration, { type ModerationFlag } from '../../hooks/use-comment-moderation';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import useDeleteComment from '../../hooks/use-delete-comment';
import useDirectoryBlock from '../../hooks/use-directory-block';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { isModeratorRole } from '../../lib/utils/post-utils';
import { DmEntry } from '../dm-controls';
import { MoreIcon } from '../modern-icons';
import { modernStyles } from '../modern-layout';
import styles from './modern-comment-menu.module.css';

interface ModerationDialogProps {
  cid: string;
  /** Moderators cannot ban each other. */
  isCommentAuthorMod: boolean;
  /** When the dialog opened, in seconds; a ban that ended before then does not start checked. */
  openedAt: number;
  onClose: () => void;
}

interface BanDaysInputProps {
  days: number;
  label: string;
  onChange: (days: number) => void;
}

/**
 * The ban's length in days. What is typed stays in the field while it is cleared or not yet a whole number of days,
 * and only a whole number reaches the ban, so clearing the field to type another length does not put 1 back first.
 */
export const BanDaysInput = ({ days, label, onChange }: BanDaysInputProps) => {
  // the typed text shows while the ban has the length it last produced
  const [typed, setTyped] = useState<{ days: number; text: string }>();
  const text = typed?.days === days ? typed.text : String(days);

  return (
    <input
      className={styles.banDays}
      type='number'
      min={1}
      max={100}
      value={text}
      aria-label={label}
      onChange={(event) => {
        // NaN while the field is empty or not a number
        const typedDays = event.target.valueAsNumber;
        const nextDays = Number.isInteger(typedDays) && typedDays >= 1 ? typedDays : days;
        setTyped({ days: nextDays, text: event.target.value });
        if (nextDays !== days) onChange(nextDays);
      }}
      // a field left empty shows the length the ban kept
      onBlur={() => setTyped(undefined)}
    />
  );
};

/** A moderator's flags, ban, and reason for one comment, in a modal dialog. */
const ModerationDialog = ({ cid, isCommentAuthorMod, openedAt, onClose }: ModerationDialogProps) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { post, moderation, isBanned, banDays, setFlag, setBanned, setBanDays, setReason, save } = useCommentModeration(cid, openedAt);
  const isReply = Boolean(post?.parentCid);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const flags: { flag: ModerationFlag; label: string }[] = [
    { flag: 'removed', label: t('removed') },
    { flag: 'purged', label: t('purged') },
    ...(isReply ? [] : [{ flag: 'locked' as const, label: t('locked') }]),
    { flag: 'spoiler', label: t('spoiler') },
    { flag: 'nsfw', label: t('nsfw') },
    { flag: 'pinned', label: isReply ? t('stickied_comment') : t('announcement') },
  ];

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={`moderation-${cid}`} onClose={onClose}>
      <form
        method='dialog'
        className={styles.dialogForm}
        onSubmit={async (event) => {
          event.preventDefault();
          if (await save()) dialogRef.current?.close();
        }}
      >
        <h2 id={`moderation-${cid}`} className={`${styles.dialogTitle} ${modernStyles.sentenceCase}`}>
          {t('moderation')}
        </h2>
        {flags.map(({ flag, label }) => (
          <label key={flag} className={styles.check}>
            <input type='checkbox' checked={Boolean(moderation[flag])} onChange={(event) => setFlag(flag, event.target.checked)} />
            <span className={`${modernStyles.sentenceCase} ${flag === 'purged' ? styles.danger : ''}`}>{label}</span>
          </label>
        ))}
        {!isCommentAuthorMod && (
          <label className={styles.check}>
            <input type='checkbox' checked={isBanned} onChange={(event) => setBanned(event.target.checked)} />
            <span>
              <Trans
                i18nKey='ban_user_for'
                shouldUnescape={true}
                components={{
                  1: (
                    <BanDaysInput
                      key='ban-days'
                      days={banDays}
                      // The day count sits inside the sentence, so it is named by the sentence without its slot.
                      label={t('ban_user_for')
                        .replace(/<1><\/1>/, '')
                        .replace(/\s+/g, ' ')}
                      onChange={setBanDays}
                    />
                  ),
                }}
              />
            </span>
          </label>
        )}
        <label className={styles.field}>
          <span className={modernStyles.sentenceCase}>
            {t('reason')} <span className={styles.muted}>({t('optional')})</span>
          </span>
          <input type='text' className={styles.input} defaultValue={post?.reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        <div className={styles.dialogActions}>
          <button type='button' className={modernStyles.secondaryButton} onClick={() => dialogRef.current?.close()}>
            <span className={modernStyles.sentenceCase}>{t('cancel')}</span>
          </button>
          <button type='submit' className={modernStyles.primaryButton}>
            <span className={modernStyles.sentenceCase}>{t('save')}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
};

/** Edits the account's own comment in place: content, reason, and spoiler and NSFW flags. */
export const ModernEditForm = ({ cid, onClose }: { cid: string; onClose: () => void }) => {
  const { t } = useTranslation();
  const { options, update, save, canSave } = useCommentEdit(cid);
  return (
    <form
      className={styles.editForm}
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        save();
        onClose();
      }}
    >
      <textarea
        className={styles.textarea}
        aria-label={t('edit')}
        aria-invalid={!canSave}
        value={options.content ?? ''}
        autoFocus
        onChange={(event) => update({ content: event.target.value })}
      />
      {!canSave && <div role='status'>{t('empty_comment_alert')}</div>}
      <div className={styles.editOptions}>
        <label className={styles.field}>
          <span className={modernStyles.sentenceCase}>{t('edit_reason')}</span>
          <input type='text' className={styles.input} value={options.reason ?? ''} onChange={(event) => update({ reason: event.target.value })} />
        </label>
        <label className={styles.check}>
          <input type='checkbox' checked={Boolean(options.spoiler)} onChange={(event) => update({ spoiler: event.target.checked })} />
          <span className={modernStyles.sentenceCase}>{t('spoiler')}</span>
        </label>
        <label className={styles.check}>
          <input type='checkbox' checked={Boolean(options.nsfw)} onChange={(event) => update({ nsfw: event.target.checked })} />
          <span>{t('nsfw')}</span>
        </label>
      </div>
      <div className={styles.dialogActions}>
        <button type='button' className={modernStyles.secondaryButton} onClick={onClose}>
          <span className={modernStyles.sentenceCase}>{t('cancel')}</span>
        </button>
        <button type='submit' className={modernStyles.primaryButton} disabled={!canSave}>
          <span className={modernStyles.sentenceCase}>{t('save')}</span>
        </button>
      </div>
    </form>
  );
};

interface ModernCommentMenuProps {
  comment: Comment;
  /** Opens the edit form; without it, the menu offers no edit, as in a feed. */
  onEdit?: () => void;
  className: string;
  iconSize?: number;
  /** The post has an x that hides it, as reddit's cards on feeds that mix communities do, so the menu leaves hide out. */
  hasHideButton?: boolean;
  /** The post's action bar has a crosspost button, so the menu leaves crosspost out. */
  hasCrosspostButton?: boolean;
}

// useDeleteComment subscribes to live updates, so only mount it for the author's own actions.
const AuthorMenuItems = ({ cid, onEdit }: { cid: string; onEdit?: () => void }) => {
  const { t } = useTranslation();
  const { deleted, toggleDeleted } = useDeleteComment(cid);

  return (
    <>
      {onEdit && !deleted && (
        <MenuItem className={modernStyles.menuItem} render={<button type='button' />} onSelect={onEdit}>
          <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase}`}>{t('edit')}</span>
        </MenuItem>
      )}
      <MenuItem
        className={modernStyles.menuItem}
        render={<button type='button' />}
        onSelect={() => {
          if (window.confirm(t('are_you_sure'))) toggleDeleted();
        }}
      >
        <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase} ${deleted ? '' : styles.danger}`}>{deleted ? t('undelete') : t('delete')}</span>
      </MenuItem>
    </>
  );
};

/** Save, hide, block, and the author's and moderators' actions for a post or comment. */
const ModernCommentMenu = ({ comment, onEdit, className, iconSize = 18, hasHideButton, hasCrosspostButton }: ModernCommentMenuProps) => {
  const { t } = useTranslation();
  const { author, cid } = comment;
  const communityAddress = getCommentCommunityAddress(comment);
  const accountAddress: string | undefined = useAccount()?.author?.address;
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress), onlyIfCached: true } : undefined);
  const isAuthor = Boolean(author?.address && author.address === accountAddress);
  const isAccountMod = isModeratorRole(community?.roles?.[accountAddress ?? '']?.role);
  const isCommentAuthorMod = isModeratorRole(community?.roles?.[author?.address]?.role);

  const { saved, saveComment, unsaveComment } = useSaveComment({ commentCid: cid });
  const hidden = useBlock({ cid });
  const blockedAuthor = useBlock({ address: author?.address });
  const blockedCommunity = useBlock({ address: communityAddress });
  // A community a blocked directory blocked is unblocked with that directory, or the directory would block it again.
  const blockingDirectory = useDirectoryBlock(undefined, communityAddress);
  // only posts are crossposted, as in the old interface
  const startCrosspost = useStartCrosspost(comment.parentCid || hasCrosspostButton ? undefined : comment);
  // when the moderation form opened, so it starts from the comment's ban as it was then
  const [moderationOpenedAt, setModerationOpenedAt] = useState<number>();

  // A comment still publishing has no cid, so nothing can act on it yet.
  if (!cid) return null;

  return (
    <>
      <Menu modal={false}>
        <MenuTrigger className={className} aria-label={t('options')}>
          <MoreIcon size={iconSize} />
        </MenuTrigger>
        <MenuContent className={modernStyles.menu} aria-label={t('options')} align='end' sideOffset={6} collisionPadding={8}>
          <MenuItem className={modernStyles.menuItem} render={<button type='button' />} onSelect={() => void (saved ? unsaveComment() : saveComment())}>
            <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase}`}>{saved ? t('unsave') : t('save')}</span>
          </MenuItem>
          {!hasHideButton && (
            <MenuItem className={modernStyles.menuItem} render={<button type='button' />} onSelect={() => (hidden.blocked ? hidden.unblock() : hidden.block())}>
              <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase}`}>{hidden.blocked ? t('unhide') : t('hide')}</span>
            </MenuItem>
          )}
          {startCrosspost && (
            <MenuItem className={modernStyles.menuItem} render={<button type='button' />} onSelect={startCrosspost}>
              <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase}`}>{t('crosspost')}</span>
            </MenuItem>
          )}
          {DmEntry && !isAuthor && !blockedAuthor.blocked && !comment.parentCid && (
            <DmEntry post={comment}>
              {(start) => (
                <MenuItem className={modernStyles.menuItem} render={<button type='button' />} onSelect={start}>
                  <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase}`}>{t('dm_message')}</span>
                </MenuItem>
              )}
            </DmEntry>
          )}
          {!isAuthor && author?.address && (
            <MenuItem
              className={modernStyles.menuItem}
              render={<button type='button' />}
              onSelect={() => (blockedAuthor.blocked ? blockedAuthor.unblock() : blockedAuthor.block())}
            >
              <span className={modernStyles.menuItemText}>
                <span className={modernStyles.sentenceCase}>{blockedAuthor.blocked ? t('unblock') : t('block')}</span> u/{getDisplayAddress(author.shortAddress || '')}
              </span>
            </MenuItem>
          )}
          {communityAddress && blockingDirectory.blocked && (
            <MenuItem
              className={modernStyles.menuItem}
              render={<button type='button' />}
              onSelect={() =>
                void blockingDirectory.unblock().catch((error: unknown) => {
                  console.error(error);
                  alert(error instanceof Error ? error.message : String(error));
                })
              }
            >
              <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase}`}>
                {t('unblock_directory', { directoryCode: blockingDirectory.directoryCode })}
              </span>
            </MenuItem>
          )}
          {communityAddress && !blockingDirectory.blocked && (
            <MenuItem
              className={modernStyles.menuItem}
              render={<button type='button' />}
              onSelect={() => (blockedCommunity.blocked ? blockedCommunity.unblock() : blockedCommunity.block())}
            >
              <span className={modernStyles.menuItemText}>
                <span className={modernStyles.sentenceCase}>{blockedCommunity.blocked ? t('unblock') : t('block')}</span> s/{getShortDisplayAddress(communityAddress)}
              </span>
            </MenuItem>
          )}
          {(isAuthor || isAccountMod) && <MenuSeparator className={modernStyles.menuDivider} />}
          {isAuthor && <AuthorMenuItems cid={cid} onEdit={onEdit} />}
          {isAccountMod && (
            <MenuItem className={modernStyles.menuItem} render={<button type='button' />} onSelect={() => setModerationOpenedAt(Math.floor(Date.now() / 1000))}>
              <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase}`}>{t('moderation')}</span>
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
      {moderationOpenedAt !== undefined && (
        <ModerationDialog cid={cid} openedAt={moderationOpenedAt} isCommentAuthorMod={isCommentAuthorMod} onClose={() => setModerationOpenedAt(undefined)} />
      )}
    </>
  );
};

export default ModernCommentMenu;
