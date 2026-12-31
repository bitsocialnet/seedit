import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Comment, useBlock, useEditedComment, useSaveComment } from '@bitsocial/bitsocial-react-hooks';
import { useCommentMediaInfo } from '../../hooks/use-comment-media-info';
import usePostObscuring from '../../hooks/use-post-obscuring';
import usePrefetchIntent from '../../hooks/use-prefetch-intent';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getCommunityPostUrl } from '../../lib/utils/community-route-utils';
import { stripCommentPostOptionMarkers } from '../../lib/utils/fivechan-post-options';
import { type CommentMediaInfo, getCommentGalleryMediaInfos, getCoverMediaInfo } from '../../lib/utils/media-utils';
import { formatScore, getPostPagePath, getPostScore, getPostTitleText } from '../../lib/utils/post-utils';
import Markdown from '../markdown';
import { ModernFailedPublishNotice, ModernShareButton, ModernVoteButtons } from '../modern-actions';
import ModernCommentMenu from '../modern-comment-menu';
import { CollapseIcon, CommentIcon, ExpandIcon, ImageIcon, LinkIcon, PlayIcon, TextPostIcon } from '../modern-icons';
import { modernStyles } from '../modern-layout';
import { PostCrosspost, PostGallery, PostMedia, PostMeta, PostTags } from './modern-post-card';
import styles from './modern-post-card.module.css';

// Rows unmount once they scroll far out of view; a post opened in place is still open when its row comes back.
const expandedPosts = new Set<string>();

type PreviewKind = 'image' | 'video' | 'link' | 'text';

interface Preview {
  kind: PreviewKind;
  image?: string;
  /** A video without a still shows its first frame. */
  video?: string;
}

/** What the row's preview square shows: the post's own picture when it has one, otherwise an icon for its kind. */
const getPreview = (mediaInfo: CommentMediaInfo | undefined, link: string | undefined, hasText: boolean): Preview | undefined => {
  const type = mediaInfo?.type;
  if (mediaInfo && (type === 'image' || type === 'gif')) return { kind: 'image', image: mediaInfo.thumbnail || mediaInfo.url };
  if (mediaInfo && type === 'video') return { kind: 'video', image: mediaInfo.thumbnail, video: mediaInfo.thumbnail ? undefined : mediaInfo.url };
  if (mediaInfo && type === 'audio') return { kind: 'video' };
  if (link) return { kind: 'link', image: mediaInfo?.patternThumbnailUrl || mediaInfo?.thumbnail };
  if (hasText) return { kind: 'text' };
  return undefined;
};

const previewIcons = { image: ImageIcon, video: PlayIcon, link: LinkIcon, text: TextPostIcon };

interface CompactPreviewProps {
  preview: Preview;
  obscured: boolean;
}

const CompactPreview = ({ preview: { kind, image, video }, obscured }: CompactPreviewProps) => {
  // A still that fails to load gives way to the icon, instead of a broken image.
  const [failedSource, setFailedSource] = useState<string>();
  const Icon = previewIcons[kind];
  const showImage = Boolean(image && image !== failedSource);
  const showVideo = !showImage && Boolean(video && video !== failedSource);
  const stillClass = `${styles.compactPreviewImage} ${obscured ? styles.compactPreviewObscured : ''}`;

  return (
    <>
      {showImage ? (
        <img className={stillClass} src={image} alt='' loading='lazy' decoding='async' onError={() => setFailedSource(image)} />
      ) : showVideo ? (
        // only the metadata loads, which is enough for the first frame, as for the card view's video
        <video className={stillClass} src={`${video}#t=0.1`} preload='metadata' muted playsInline tabIndex={-1} onError={() => setFailedSource(video)} />
      ) : (
        <Icon size={22} />
      )}
      {/* a video's still gets a play mark, so it does not read as a picture */}
      {(showImage || showVideo) && kind === 'video' && (
        <span className={styles.compactPreviewBadge}>
          <PlayIcon size={12} />
        </span>
      )}
    </>
  );
};

interface CompactExpandoProps {
  id: string;
  kind: PreviewKind;
  bodyText: string;
  mediaInfo: CommentMediaInfo | undefined;
  link: string | undefined;
  linkWidth?: number;
  linkHeight?: number;
  gallery: unknown;
  crosspost: Comment['crosspost'];
  obscuredLabel: string | undefined;
  revealed: boolean;
  onReveal: () => void;
}

/** What the expand button opens under the row: the post's text, then its media or link, then its gallery and the post it crossposts. */
const CompactExpando = ({ id, kind, bodyText, mediaInfo, link, linkWidth, linkHeight, gallery, crosspost, obscuredLabel, revealed, onReveal }: CompactExpandoProps) => (
  <div id={id} className={`${styles.compactExpando} ${styles.raised}`}>
    {bodyText && (
      // covered text stays out of reach, as covered media does
      <div className={`${styles.compactText} ${obscuredLabel ? styles.previewObscured : ''}`} inert={obscuredLabel ? true : undefined}>
        <Markdown content={bodyText} previewImageLinks />
      </div>
    )}
    {/* Covered text has its own reveal button, whatever the row previews: a link shows none, and media that fails to
        load falls back to a link without one. */}
    {bodyText && obscuredLabel && (
      <button type='button' className={styles.textButton} onClick={onReveal}>
        {obscuredLabel}
      </button>
    )}
    {kind !== 'text' && <PostMedia mediaInfo={mediaInfo} link={link} linkWidth={linkWidth} linkHeight={linkHeight} obscuredLabel={obscuredLabel} onReveal={onReveal} />}
    {/* whatever the row previews, the gallery opens with it */}
    <PostGallery gallery={gallery} obscuredLabel={obscuredLabel} onReveal={onReveal} />
    <PostCrosspost crosspost={crosspost} obscuredLabel={obscuredLabel} revealed={revealed} onReveal={onReveal} />
  </div>
);

interface ModernCompactPostProps {
  post: Comment;
  /** Community feeds already show the community, so their rows lead with the author instead. */
  showCommunity?: boolean;
}

/**
 * A post as a compact row, laid out as reddit.com's compact view: a preview, the community and time, the title, and a
 * row of actions. The expand button opens the post's media, link or text in place, under the row, as old.reddit's
 * expando did, so reading down a feed does not need a trip to each post. Reddit's repost, award and "show fewer"
 * actions and its join buttons are left out; save and hide are here, and the rest is in the options menu.
 */
const ModernCompactPost = ({ post: feedPost, showCommunity = true }: ModernCompactPostProps) => {
  const { t } = useTranslation();
  const { editedComment, state: editState } = useEditedComment({ comment: feedPost });
  const post: Comment = editedComment || feedPost;
  const { cid, content, crosspost, deleted, downvoteCount, gallery, link, linkHeight, linkWidth, removed, replyCount, state, title, upvoteCount } = post;

  const communityAddress = getCommentCommunityAddress(post);
  const { nsfw, obscuredLabel, revealed, reveal } = usePostObscuring(post);
  const mediaInfo = useCommentMediaInfo(post);
  const { blocked, block, unblock } = useBlock({ cid });
  const { saved, saveComment, unsaveComment } = useSaveComment({ commentCid: cid });
  const prefetchPost = usePrefetchIntent({ commentCid: cid, communityAddress });
  const [isExpanded, setIsExpanded] = useState(() => Boolean(cid && expandedPosts.has(cid)));

  const isGone = Boolean(removed || deleted);
  // a link or media post can have no text at all
  const contentText: string = isGone ? '' : (stripCommentPostOptionMarkers(content as string | undefined, post, communityAddress) ?? '');
  // A post without a title already shows its text as the title, so there is no more text to open.
  const bodyText = title ? contentText.trim() : '';
  // A post whose link has no picture previews its first gallery picture or video. A gallery of audio alone has no
  // picture, so its first item stands in and the row still opens.
  const galleryMediaInfos = getCommentGalleryMediaInfos(gallery);
  const coverMediaInfo = getCoverMediaInfo(mediaInfo, galleryMediaInfos) ?? galleryMediaInfos[0];
  // a crosspost opens like a text post, showing the post it shares
  const preview = isGone ? undefined : getPreview(coverMediaInfo, link, Boolean(bodyText || crosspost));
  const expandoId = `compact-expando-${cid || post.index}`;
  const score = formatScore(getPostScore(upvoteCount, downvoteCount, state));
  const commentLabel = replyCount === 1 ? t('one_comment') : `${replyCount || 0} ${t('comments')}`;
  const postPath = getPostPagePath(post);

  const toggleExpanded = () => {
    const next = !isExpanded;
    if (cid) {
      if (next) expandedPosts.add(cid);
      else expandedPosts.delete(cid);
    }
    setIsExpanded(next);
  };

  if (blocked) {
    return (
      <div className={styles.hiddenRow}>
        <span>{t('post_hidden')}</span>
        <button type='button' className={styles.textButton} onClick={unblock}>
          {t('undo')}
        </button>
      </div>
    );
  }

  return (
    <article className={styles.compactRow}>
      {/* the preview opens the post, as the title does: a click on it reaches the title link's hit area */}
      <div className={styles.compactPreview} aria-hidden='true'>
        {preview ? <CompactPreview preview={preview} obscured={Boolean(obscuredLabel)} /> : <TextPostIcon size={22} />}
      </div>

      <div className={styles.compactBody}>
        <div className={styles.compactMeta}>
          <PostMeta post={post} editState={editState} showCommunity={showCommunity} inFeed />
          <PostTags post={post} nsfw={nsfw} />
        </div>
        <h3 className={styles.compactTitle}>
          <Link to={postPath} className={styles.titleLink} {...prefetchPost}>
            {getPostTitleText(title, contentText)}
          </Link>
        </h3>
        <div className={`${styles.compactActions} ${styles.raised}`}>
          {/* dimmed, as on reddit, when the post has nothing more to show */}
          <button
            type='button'
            className={styles.compactExpandButton}
            aria-label={isExpanded ? t('collapse_post') : t('expand_post')}
            aria-expanded={preview ? isExpanded : undefined}
            aria-controls={preview && isExpanded ? expandoId : undefined}
            disabled={!preview}
            onClick={toggleExpanded}
          >
            {isExpanded ? <CollapseIcon size={16} /> : <ExpandIcon size={16} />}
          </button>
          <ModernVoteButtons comment={post} score={score} />
          <Link to={postPath} className={`${styles.compactActionButton} ${styles.compactComments}`} aria-label={commentLabel}>
            {/* phones show the icon and the count; wider screens spell it out, as reddit does */}
            <CommentIcon size={16} />
            <span aria-hidden='true' className={styles.compactCount}>
              {replyCount || 0}
            </span>
            <span aria-hidden='true' className={styles.compactLabel}>
              {commentLabel}
            </span>
          </Link>
          <ModernShareButton
            className={`${styles.compactActionButton} ${styles.compactShare}`}
            iconSize={16}
            url={cid && communityAddress ? getCommunityPostUrl(communityAddress, cid) : undefined}
          />
          <button
            type='button'
            className={`${styles.compactActionButton} ${styles.compactWideOnly}`}
            disabled={!cid}
            onClick={() => void (saved ? unsaveComment() : saveComment())}
          >
            <span className={modernStyles.sentenceCase}>{saved ? t('unsave') : t('save')}</span>
          </button>
          <button type='button' className={`${styles.compactActionButton} ${styles.compactWideOnly}`} disabled={!cid} onClick={block}>
            <span className={modernStyles.sentenceCase}>{t('hide')}</span>
          </button>
          <ModernCommentMenu comment={post} className={`${styles.compactActionButton} ${styles.compactMenu}`} iconSize={16} />
        </div>
        <ModernFailedPublishNotice comment={post} />
      </div>

      {isExpanded && preview && (
        <CompactExpando
          id={expandoId}
          kind={preview.kind}
          bodyText={bodyText}
          mediaInfo={mediaInfo}
          link={link}
          linkWidth={linkWidth}
          linkHeight={linkHeight}
          gallery={gallery}
          crosspost={crosspost}
          obscuredLabel={obscuredLabel}
          revealed={revealed}
          onReveal={reveal}
        />
      )}
    </article>
  );
};

export default memo(ModernCompactPost);
