import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Comment, useAuthorAddress, useBlock, useCommunity, useEditedComment } from '@bitsocial/bitsocial-react-hooks';
import { useCommentMediaInfo } from '../../hooks/use-comment-media-info';
import { useCommunityLink } from '../../hooks/use-community-display-name';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import usePostObscuring from '../../hooks/use-post-obscuring';
import usePrefetchIntent from '../../hooks/use-prefetch-intent';
import useStartCrosspost from '../../hooks/use-start-crosspost';
import { getDisplayAddress } from '../../lib/utils/address-utils';
import { getCommentCommunityAddress, isPendingPublication, isUnconfirmedPublication } from '../../lib/utils/comment-utils';
import { getYoutubeEmbedSrc, isYoutubeUrl } from '../../lib/utils/embed-utils';
import { getCommunityPostUrl } from '../../lib/utils/community-route-utils';
import { getProfileLinkState, getProfilePath } from '../../lib/utils/view-utils';
import { stripCommentPostOptionMarkers } from '../../lib/utils/fivechan-post-options';
import { type CommentMediaInfo, getCommentGalleryMediaInfos } from '../../lib/utils/media-utils';
import { getPlainTextPreview } from '../../lib/utils/plain-text-preview';
import { formatScore, getPostPagePath, getPostScore, getPostTitleText } from '../../lib/utils/post-utils';
import { getFormattedTimeAgo, getShortTimeAgo } from '../../lib/utils/time-utils';
import CommentTime from '../comment-time';
import { getPostFlairs, PostFlairs } from '../flair';
import { stripTripcodeProof } from '../../lib/utils/tripcode-utils';
import { getHostname } from '../../lib/utils/url-utils';
import CrosspostPreview from '../crosspost-preview';
import { ModernFailedPublishNotice, ModernShareButton, ModernVoteButtons } from '../modern-actions';
import ModernAuthorAvatar from '../modern-author-avatar';
import { AuthorFlairs } from '../flair';
import ModernCommentMenu, { ModernApprovalBar } from '../modern-comment-menu';
import { ModernJoinButton } from '../modern-community-about';
import ModernCommunityAvatar from '../modern-community-avatar';
import { CloseIcon, CommentIcon, CrosspostIcon, ExternalLinkIcon, PinIcon } from '../modern-icons';
import { modernStyles } from '../modern-layout';
import styles from './modern-post-card.module.css';

interface PostMetaProps {
  post: Comment;
  editState?: string;
  showCommunity: boolean;
  /** Post pages show when the author last edited the post. */
  showEdited?: boolean;
  /** Feed posts show one line, the community and the time, as reddit's do, with the author only where the feed is one
   * community's. Elsewhere, on the post page, the community's avatar sits beside two lines, the community and the time
   * over the author, as on reddit's post page. */
  inFeed?: boolean;
}

export const PostMeta = ({ post, editState, showCommunity, showEdited, inFeed }: PostMetaProps) => {
  const { t, i18n } = useTranslation();
  const { author, cid, edit, pendingApproval, pinned, state, timestamp } = post;
  const communityAddress = getCommentCommunityAddress(post);
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress), onlyIfCached: true } : undefined);
  const { name: communityName, path: communityPath } = useCommunityLink(communityAddress);
  const { authorAddress: verifiedAuthorAddress, shortAuthorAddress } = useAuthorAddress({ comment: post });
  const displayName = stripTripcodeProof(author?.displayName)?.trim();
  const prefetchCommunity = usePrefetchIntent({ communityAddress });
  const linkedCommunityAddress = showCommunity ? communityAddress : undefined;
  const authorProfileAddress = !(inFeed && showCommunity) && author?.address ? verifiedAuthorAddress : undefined;
  const communityAvatar = linkedCommunityAddress && (
    <ModernCommunityAvatar address={linkedCommunityAddress} avatarUrl={community?.suggested?.avatarUrl} size={inFeed ? 'small' : 'medium'} />
  );

  const communityLink = linkedCommunityAddress && (
    <Link to={communityPath} className={`${styles.raised} ${styles.community}`} title={linkedCommunityAddress} {...prefetchCommunity}>
      {inFeed && communityAvatar}
      <span className={styles.communityName}>s/{communityName}</span>
    </Link>
  );
  const authorLink = authorProfileAddress && (
    <Link
      to={cid ? getProfilePath(authorProfileAddress) : `/profile/${post.index}`}
      state={getProfileLinkState(cid)}
      className={`${styles.raised} ${styles.author}`}
      title={author?.address}
    >
      {inFeed && !post.removed && !post.deleted && <ModernAuthorAvatar comment={post} />}
      <span>
        {displayName ? `${displayName} ` : ''}u/{getDisplayAddress(shortAuthorAddress || author?.shortAddress || '')}
        {!post.removed && !post.deleted && author?.flairs && (
          <>
            {' '}
            <AuthorFlairs flairs={author.flairs} />
          </>
        )}
      </span>
    </Link>
  );
  const time = (
    <CommentTime timestamp={timestamp} language={i18n.language}>
      {getShortTimeAgo(timestamp, i18n.language, inFeed ? 'short' : 'narrow')}
    </CommentTime>
  );
  const dot = (
    <span className={styles.dot} aria-hidden='true' data-skeleton-skip>
      ·
    </span>
  );
  const details = (
    <>
      {showEdited && edit?.timestamp && <span className={styles.edited}>{t('last_edited', { timestamp: getFormattedTimeAgo(edit.timestamp) })}</span>}
      {editState === 'failed' && (
        <span className={`${styles.raised} ${styles.failed}`} title={t('failed_edit_info')}>
          {t('failed_edit')}
        </span>
      )}
      {editState === 'pending' && (
        <span className={`${styles.raised} ${styles.badge}`} title={t('pending_edit_info')}>
          {t('pending_edit')}
        </span>
      )}
      {pinned && (
        <span className={styles.pinned}>
          <PinIcon size={14} /> {t('announcement')}
        </span>
      )}
      {state === 'failed' && !isUnconfirmedPublication(post) && <span className={styles.failed}>{t('failed')}</span>}
      {!cid && isPendingPublication(post) && <span className={styles.badge}>{t('pending')}</span>}
      {pendingApproval === true && (
        <span className={styles.badge}>
          <span className={modernStyles.sentenceCase}>{t('pending_approval')}</span>
        </span>
      )}
    </>
  );

  if (!inFeed) {
    return (
      <div className={styles.pageMeta}>
        {linkedCommunityAddress && (
          // The community's name beside it is the same link, for keyboards and screen readers.
          <Link to={communityPath} className={styles.raised} tabIndex={-1} aria-hidden='true' {...prefetchCommunity}>
            {communityAvatar}
          </Link>
        )}
        <div className={styles.pageMetaLines}>
          <div className={styles.meta}>
            {communityLink}
            {communityLink && dot}
            {time}
            {details}
          </div>
          {authorLink && <div className={styles.pageMetaAuthor}>{authorLink}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.meta}>
      {communityLink}
      {authorLink}
      {dot}
      {time}
      {details}
    </div>
  );
};

interface PostHeaderProps extends PostMetaProps {
  /** Hides the post from a feed that mixes communities; disabled until it is published. */
  onHide?: () => void;
  /** Opens the edit form on the post page; feed cards offer no edit. */
  onEdit?: () => void;
}

/**
 * The post's details with its controls at the top right, as on reddit. On feeds that mix communities those are join,
 * for a community the account has not joined, options and an x that hides the post; inside a community and on the post
 * page only options, which holds hide there.
 */
export const PostHeader = ({ onHide, onEdit, ...metaProps }: PostHeaderProps) => {
  const { t } = useTranslation();
  const { post, showCommunity, inFeed } = metaProps;
  const communityAddress = getCommentCommunityAddress(post);
  const isMixedFeed = Boolean(inFeed && showCommunity);

  return (
    <div className={styles.header}>
      <PostMeta {...metaProps} />
      <div className={`${styles.controls} ${styles.raised}`}>
        {isMixedFeed && communityAddress && <ModernJoinButton address={communityAddress} joinOnly className={styles.joinButton} />}
        {/* PostActions has the crosspost button. */}
        <ModernCommentMenu comment={post} onEdit={onEdit} hasHideButton={isMixedFeed} hasCrosspostButton className={styles.controlButton} />
        {isMixedFeed && onHide && (
          <button type='button' className={styles.controlButton} aria-label={t('hide')} disabled={!post.cid} onClick={onHide}>
            <CloseIcon size={18} />
          </button>
        )}
      </div>
    </div>
  );
};

/** What a hidden post leaves in its place, with a way to show it again. */
export const PostHiddenNotice = ({ onUndo }: { onUndo: () => void }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.hiddenRow}>
      <span>{t('post_hidden')}</span>
      <button type='button' className={styles.textButton} onClick={onUndo}>
        {t('undo')}
      </button>
    </div>
  );
};

interface PostTagsProps {
  post: Comment;
  nsfw: boolean;
}

export const PostTags = ({ post, nsfw }: PostTagsProps) => {
  const { t } = useTranslation();
  const flairs = getPostFlairs(post);
  if (!flairs.length && !nsfw && !post.spoiler) return null;

  return (
    <div className={styles.tags}>
      {nsfw && <span className={`${styles.badge} ${styles.nsfwBadge}`}>{t('nsfw')}</span>}
      {post.spoiler && <span className={styles.badge}>{t('spoiler')}</span>}
      <PostFlairs flairs={flairs} className={styles.flair} />
    </div>
  );
};

const getYoutubeEmbedSrcFromLink = (link: string): string => {
  try {
    const parsedUrl = new URL(link);
    return isYoutubeUrl(parsedUrl) ? getYoutubeEmbedSrc(parsedUrl) : '';
  } catch {
    return '';
  }
};

const LinkThumbnail = ({ src }: { src?: string }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <ExternalLinkIcon size={18} />;
  return <img className={styles.linkThumbnail} src={src} alt='' loading='lazy' onError={() => setFailed(true)} />;
};

interface PostMediaProps {
  mediaInfo: CommentMediaInfo | undefined;
  link: string | undefined;
  linkWidth?: number;
  linkHeight?: number;
  obscuredLabel?: string;
  onReveal: () => void;
  /** Comments show media smaller than posts do. */
  compact?: boolean;
  /** The author's description of a gallery picture. */
  alt?: string;
}

export const PostMedia = ({ mediaInfo, link, linkWidth, linkHeight, obscuredLabel, onReveal, compact, alt = '' }: PostMediaProps) => {
  // Media that fails to load falls back to its link, instead of leaving an empty frame.
  const [failedUrl, setFailedUrl] = useState<string>();
  const type = mediaInfo?.url && mediaInfo.url === failedUrl ? 'failed' : mediaInfo?.type;
  const handleError = () => setFailedUrl(mediaInfo?.url);
  // Known dimensions reserve the media's space, so rows above do not move while it loads.
  const aspectRatio = linkWidth && linkHeight ? `${linkWidth} / ${linkHeight}` : undefined;
  // As on Reddit, a YouTube link plays in place; other embeddable sites stay link previews.
  const youtubeEmbedSrc = mediaInfo && type === 'iframe' ? getYoutubeEmbedSrcFromLink(mediaInfo.url) : '';
  let media: React.ReactNode;

  if (youtubeEmbedSrc) {
    media = (
      <iframe
        className={styles.embed}
        src={youtubeEmbedSrc}
        title={link || youtubeEmbedSrc}
        loading='lazy'
        referrerPolicy='origin'
        allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
        allowFullScreen
      />
    );
  } else if (mediaInfo && (type === 'image' || type === 'gif')) {
    media = <img className={styles.mediaElement} src={mediaInfo.url} alt={alt} loading='lazy' decoding='async' style={{ aspectRatio }} onError={handleError} />;
  } else if (mediaInfo && type === 'video') {
    media = <video className={styles.mediaElement} src={mediaInfo.url} controls preload='metadata' playsInline style={{ aspectRatio }} onError={handleError} />;
  } else if (mediaInfo && type === 'audio') {
    if (!obscuredLabel) return <audio className={styles.audio} src={mediaInfo.url} controls preload='none' onError={handleError} />;
    // Covered audio cannot be played, and has no frame to put the reveal button over, so the button stands in for it.
    return (
      <button type='button' className={styles.textButton} onClick={onReveal}>
        {obscuredLabel}
      </button>
    );
  } else if (link) {
    const thumbnail = mediaInfo?.patternThumbnailUrl || mediaInfo?.thumbnail;
    const hostname = getHostname(link);
    return (
      <a className={`${styles.linkPreview} ${compact ? styles.compact : ''}`} href={link} target='_blank' rel='noopener noreferrer'>
        <span className={styles.linkPreviewText}>
          <span className={styles.linkHost}>{hostname}</span>
          <span className={styles.linkUrl}>{link}</span>
        </span>
        <LinkThumbnail key={thumbnail} src={obscuredLabel ? undefined : thumbnail} />
      </a>
    );
  } else {
    return null;
  }

  return (
    <div className={`${styles.media} ${compact ? styles.compact : ''} ${youtubeEmbedSrc ? styles.embedMedia : ''}`}>
      {/* inert keeps hidden video controls out of the tab order until the media is revealed. */}
      <div className={obscuredLabel ? styles.obscured : undefined} inert={obscuredLabel ? true : undefined}>
        {media}
      </div>
      {obscuredLabel && (
        <button type='button' className={styles.revealButton} onClick={onReveal}>
          <span className={modernStyles.sentenceCase}>{obscuredLabel}</span>
        </button>
      )}
    </div>
  );
};

interface PostGalleryProps {
  /** The comment's gallery field, as published. */
  gallery: unknown;
  obscuredLabel?: string;
  onReveal: () => void;
  /** Comments show media smaller than posts do. */
  compact?: boolean;
  /** A post page shows every item at full size, one under the other, instead of in a row to scroll through. */
  stacked?: boolean;
}

/** A comment's gallery items (BSIP-2), shown after its link's media. */
export const PostGallery = ({ gallery, obscuredLabel, onReveal, compact, stacked }: PostGalleryProps) => {
  const { t } = useTranslation();
  const mediaInfos = getCommentGalleryMediaInfos(gallery);
  if (mediaInfos.length === 0) return null;

  const items = mediaInfos.map((mediaInfo, index) => (
    <PostMedia
      // keyed by position: a gallery may repeat a URL, and its items never reorder
      key={index}
      mediaInfo={mediaInfo}
      // an item that fails to load falls back to a link to its file
      link={mediaInfo.url}
      linkWidth={mediaInfo.width}
      linkHeight={mediaInfo.height}
      obscuredLabel={obscuredLabel}
      onReveal={onReveal}
      compact={compact}
      alt={mediaInfo.alt}
    />
  ));
  if (stacked || mediaInfos.length === 1) return <>{items}</>;

  return (
    // focusable, so the row also scrolls from the keyboard
    <div className={`${styles.gallery} ${compact ? styles.compact : ''}`} role='group' aria-label={t('media')} tabIndex={0}>
      {items}
    </div>
  );
};

interface PostCrosspostProps {
  /** The post's crosspost field: the post it shares. */
  crosspost: Comment['crosspost'];
  destination?: string;
  obscuredLabel?: string;
  /** The reader revealed the post, so the post it shares shows uncovered too. */
  revealed?: boolean;
  onReveal: () => void;
}

/** The post a crosspost shares, covered like the post's own media while it is spoilered or NSFW. A spoilered or NSFW
 * source keeps a cover of its own when the post has none. */
export const PostCrosspost = ({ crosspost, destination, obscuredLabel, revealed = false, onReveal }: PostCrosspostProps) => {
  if (!crosspost) return null;
  return (
    <div className={styles.crosspost}>
      <div className={obscuredLabel ? styles.obscured : undefined} inert={obscuredLabel ? true : undefined}>
        {/* While the post's own cover is up it hides the source too, so the source needs no second one. */}
        <CrosspostPreview crosspost={crosspost} destination={destination} modern revealed={revealed || Boolean(obscuredLabel)} />
      </div>
      {obscuredLabel && (
        <button type='button' className={styles.revealButton} onClick={onReveal}>
          <span className={modernStyles.sentenceCase}>{obscuredLabel}</span>
        </button>
      )}
    </div>
  );
};

interface PostActionsProps {
  post: Comment;
  /** On a post page the comment button goes to the reply form instead of opening the post. */
  onComment?: () => void;
  /** False when the community takes no votes on the post, such as a locked one. */
  canVote?: boolean;
}

// Votes and the copied state change often, so they re-render only the action bar.
export const PostActions = ({ post, onComment, canVote = true }: PostActionsProps) => {
  const { t } = useTranslation();
  const { cid, downvoteCount, replyCount, state, upvoteCount } = post;
  const communityAddress = getCommentCommunityAddress(post);
  const startCrosspost = useStartCrosspost(post);
  const score = formatScore(getPostScore(upvoteCount, downvoteCount, state));
  const commentLabel = replyCount === 1 ? t('one_comment') : `${replyCount || 0} ${t('comments')}`;

  return (
    <div className={`${styles.actions} ${styles.raised}`}>
      <ModernVoteButtons comment={post} score={score} disabled={!canVote} />
      {onComment ? (
        <button type='button' className={styles.actionButton} aria-label={commentLabel} onClick={onComment}>
          <CommentIcon size={18} />
          <span aria-hidden='true'>{replyCount || 0}</span>
        </button>
      ) : (
        <Link to={getPostPagePath(post)} className={styles.actionButton} aria-label={commentLabel}>
          <CommentIcon size={18} />
          <span aria-hidden='true'>{replyCount || 0}</span>
        </Link>
      )}
      {/* between the comments and share, as on reddit */}
      <button
        type='button'
        className={`${styles.actionButton} ${styles.iconActionButton}`}
        aria-label={t('crosspost')}
        disabled={!startCrosspost}
        onClick={startCrosspost}
      >
        <CrosspostIcon size={18} />
      </button>
      <ModernShareButton className={styles.actionButton} url={cid && communityAddress ? getCommunityPostUrl(communityAddress, cid) : undefined} />
    </div>
  );
};

interface ModernPostCardProps {
  post: Comment;
  /** Community feeds already show the community, so their cards lead with the author instead. */
  showCommunity?: boolean;
}

const ModernPostCard = ({ post: feedPost, showCommunity = true }: ModernPostCardProps) => {
  const { t } = useTranslation();
  // A pending mod or author edit replaces what the feed has.
  const { editedComment, state: editState } = useEditedComment({ comment: feedPost });
  const post: Comment = editedComment || feedPost;
  const { cid, content, crosspost, deleted, gallery, link, linkHeight, linkWidth, removed, title } = post;

  const communityAddress = getCommentCommunityAddress(post);
  const { nsfw, obscuredLabel, revealed, reveal } = usePostObscuring(post);
  const mediaInfo = useCommentMediaInfo(post);
  const { blocked, block, unblock } = useBlock({ cid });
  const prefetchPost = usePrefetchIntent({ commentCid: cid, communityAddress });

  const contentText = removed || deleted ? '' : stripCommentPostOptionMarkers(content, post, communityAddress);
  // A post without a title already shows its text as the title.
  const previewText = title ? getPlainTextPreview(contentText) : '';

  if (blocked) return <PostHiddenNotice onUndo={unblock} />;

  return (
    <article className={styles.card}>
      <PostHeader post={post} editState={editState} showCommunity={showCommunity} inFeed onHide={block} />

      <h3 className={styles.title}>
        <Link to={getPostPagePath(post)} className={styles.titleLink} {...prefetchPost}>
          {!title && !contentText && crosspost ? t('crosspost') : getPostTitleText(title, contentText)}
        </Link>
      </h3>

      <PostTags post={post} nsfw={nsfw} />

      {removed || deleted ? (
        <p className={styles.preview}>[{(removed ? t('removed') : t('deleted')).toLowerCase()}]</p>
      ) : (
        <>
          {previewText && <p className={`${styles.preview} ${obscuredLabel ? styles.previewObscured : ''}`}>{previewText}</p>}
          <div className={styles.raised}>
            <PostMedia mediaInfo={mediaInfo} link={link} linkWidth={linkWidth} linkHeight={linkHeight} obscuredLabel={obscuredLabel} onReveal={reveal} />
            <PostGallery gallery={gallery} obscuredLabel={obscuredLabel} onReveal={reveal} />
            <PostCrosspost crosspost={crosspost} destination={communityAddress} obscuredLabel={obscuredLabel} revealed={revealed} onReveal={reveal} />
          </div>
        </>
      )}

      <ModernFailedPublishNotice comment={post} />
      <ModernApprovalBar comment={post} />
      <PostActions post={post} />
    </article>
  );
};

export default memo(ModernPostCard);
