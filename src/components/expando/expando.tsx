import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { CommentMediaInfo, GalleryMediaInfo } from '../../lib/utils/media-utils';
import type { PostOptionResultsInput } from '../../lib/utils/post-option-results';
import useContentOptionsStore from '../../stores/use-content-options-store';
import { useIsNsfwCommunity } from '../../hooks/use-is-nsfw-community';
import Markdown from '../markdown';
import Embed from '../embed';
import styles from './expando.module.css';
import lowerCase from 'lodash/lowerCase';

interface ExpandoProps {
  authorBanned?: boolean;
  authorEditReason?: string;
  commentMediaInfo?: CommentMediaInfo;
  content?: string;
  deleted?: boolean;
  expanded: boolean;
  /** The comment's gallery items, shown after its link's media. */
  galleryMediaInfos?: GalleryMediaInfo[];
  isReply?: boolean;
  link?: string;
  modEditReason?: string;
  nsfw?: boolean;
  number?: number;
  postOptions?: PostOptionResultsInput;
  previewImageLinks?: boolean;
  quotedCids?: string[];
  removed?: boolean;
  showContent: boolean;
  spoiler?: boolean;
  toggleExpanded?: () => void;
}

const NO_GALLERY_MEDIA: GalleryMediaInfo[] = [];
const getMediaKey = ({ type, url }: CommentMediaInfo) => `${type} ${url}`;

const expandedSize = ({ width, height, type }: CommentMediaInfo) => {
  if (!width || !height) return;
  const maxHeight = type === 'video' ? 50 : 80;
  return { maxWidth: `min(100%, ${width}px, ${(width / height) * maxHeight}vh)`, aspectRatio: `auto ${width} / ${height}` };
};

const Expando = ({
  authorBanned,
  authorEditReason,
  commentMediaInfo,
  content,
  deleted,
  expanded,
  galleryMediaInfos = NO_GALLERY_MEDIA,
  isReply,
  link,
  modEditReason,
  nsfw,
  number,
  postOptions,
  previewImageLinks,
  quotedCids,
  removed,
  showContent,
  spoiler = false,
  toggleExpanded,
}: ExpandoProps) => {
  const { t } = useTranslation();
  const { blurNsfwThumbnails, setBlurNsfwThumbnails, autoplayVideosOnComments, muteVideosOnComments } = useContentOptionsStore();
  const [hideContent, setHideContent] = useState(!expanded || blurNsfwThumbnails);
  const [alwaysShowNsfw, setAlwaysShowNsfw] = useState(false);
  // One file may appear as both an image and a video. Only replace the kind that failed.
  const [failedMedia, setFailedMedia] = useState(() => new Set<string>());

  // cover nsfw/spoiler media again whenever the expando collapses
  const [prevExpanded, setPrevExpanded] = useState(expanded);
  if (expanded !== prevExpanded) {
    setPrevExpanded(expanded);
    if (!expanded) setHideContent(true);
  }

  const handleAlwaysShowNsfw = () => {
    setBlurNsfwThumbnails(false);
    setHideContent(false);
    setAlwaysShowNsfw(true);
  };

  const handleUndoAlwaysShowNsfw = () => {
    setBlurNsfwThumbnails(true);
    setHideContent(true);
    setAlwaysShowNsfw(false);
  };

  // A collapsed expando is only hidden, which does not stop its pictures loading, so gallery pictures wait until it
  // opens. Only the first video starts by itself, so a gallery of videos does not play them all at once.
  const getMediaComponent = (mediaInfo: GalleryMediaInfo, { isGalleryItem, autoPlay }: { isGalleryItem: boolean; autoPlay: boolean }) => {
    const failureKey = getMediaKey(mediaInfo);
    const onError = () => setFailedMedia((keys) => new Set(keys).add(failureKey));
    if (mediaInfo.type === 'image' || mediaInfo.type === 'gif') {
      return isGalleryItem && !expanded ? null : <img src={mediaInfo.url} alt={mediaInfo.alt ?? ''} style={expandedSize(mediaInfo)} onError={onError} />;
    } else if (mediaInfo.type === 'video' && expanded) {
      return (
        <video
          src={`${mediaInfo.url}#t=0.001`}
          controls
          autoPlay={autoPlay && autoplayVideosOnComments}
          muted={muteVideosOnComments}
          style={expandedSize(mediaInfo)}
          onError={onError}
        />
      );
    } else if (mediaInfo.type === 'audio' && expanded) {
      return <audio src={mediaInfo.url} controls onError={onError} />;
    } else if (mediaInfo.type === 'iframe' && expanded) {
      return <Embed url={mediaInfo.url} />;
    }
    return null;
  };

  // The link's media comes first, then the gallery items (BSIP-2).
  const mediaItems: { href: string; isGalleryItem: boolean; mediaInfo: GalleryMediaInfo }[] = [
    ...(link && commentMediaInfo && commentMediaInfo.type !== 'webpage' ? [{ href: link, isGalleryItem: false, mediaInfo: commentMediaInfo }] : []),
    ...galleryMediaInfos.map((mediaInfo) => ({ href: mediaInfo.url, isGalleryItem: true, mediaInfo })),
  ];
  const firstVideoIndex = mediaItems.findIndex(({ mediaInfo }) => mediaInfo.type === 'video');

  const pageCommunityAddress = useParams().communityAddress;
  const isNsfwCommunity = useIsNsfwCommunity(pageCommunityAddress || '');

  return (
    <div className={expanded ? styles.expando : styles.expandoHidden}>
      {!removed &&
        mediaItems.map(({ href, isGalleryItem, mediaInfo }, index) => (
          // keyed by position: a gallery may repeat a URL, and its items never reorder
          <div key={index} className={`${styles.mediaPreview} ${isReply ? styles.mediaPreviewReply : ''}`} onClick={() => setHideContent(false)}>
            {((nsfw && blurNsfwThumbnails && !isNsfwCommunity) || spoiler) && hideContent && !deleted && (
              <>
                <div className={styles.blurContent} />
                <span className={styles.unblurButton}>{nsfw && spoiler ? t('see_nsfw_spoiler') : spoiler ? t('view_spoiler') : nsfw ? t('see_nsfw') : ''}</span>
                {nsfw && (
                  <span className={styles.alwaysShowNsfwButton} onClick={handleAlwaysShowNsfw}>
                    {t('always_show_nsfw')}
                  </span>
                )}
              </>
            )}
            {failedMedia.has(getMediaKey(mediaInfo)) ? (
              // The file cannot be shown, so the item is a plain link to its file, which opens instead of collapsing.
              <a href={href} target='_blank' rel='noopener noreferrer'>
                {href}
              </a>
            ) : (
              <Link
                to={href}
                onClick={(e) => {
                  if (e.button === 0) {
                    e.preventDefault();
                    if (toggleExpanded) toggleExpanded();
                  }
                }}
              >
                {getMediaComponent(mediaInfo, { isGalleryItem, autoPlay: index === firstVideoIndex })}
              </Link>
            )}
          </div>
        ))}
      {alwaysShowNsfw && (
        <div className={styles.alwaysShowNsfwContainer}>
          <div className={styles.alwaysShowNsfwNotice}>
            <p>{t('always_show_nsfw_notice')}</p>
            <button onClick={handleUndoAlwaysShowNsfw}>{t('undo')}</button>
          </div>
        </div>
      )}
      {(content || authorBanned) && showContent && (
        <div className={styles.usertext}>
          <div className={styles.markdown}>
            {content && (
              <Markdown
                content={content}
                previewImageLinks={previewImageLinks && expanded}
                enableFivechanQuotes={typeof number === 'number'}
                postOptions={postOptions}
                quotedCids={quotedCids}
              />
            )}
            {authorBanned && <p className={styles.modReason}>{t('user_banned_for_this_post')}</p>}
            {removed && modEditReason && (
              <div className={styles.modReason}>
                <strong>{lowerCase(t('mod_edit_reason'))}</strong>
                <Markdown content={modEditReason} />
              </div>
            )}
            {authorEditReason && !(removed || deleted) && (
              <p>
                {t('edit')}: {authorEditReason}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Expando;
