import { Crosspost, useCommunity, useCrosspost } from '@bitsocial/bitsocial-react-hooks';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import { getPublishedProfileRecord, isAuthorCopy } from '../../lib/utils/author-profile-utils';
import usePostObscuring from '../../hooks/use-post-obscuring';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getCommentPostOptions, stripCommentPostOptionMarkers } from '../../lib/utils/fivechan-post-options';
import { stripTripcodeProof } from '../../lib/utils/tripcode-utils';
import { getCommunityPath, getCommunityPostPath } from '../../lib/utils/community-route-utils';
import { getProfileLinkState, getProfilePath } from '../../lib/utils/view-utils';
import { getCommentMediaInfo } from '../../lib/utils/media-utils';
import { formatScore, getPostScore } from '../../lib/utils/post-utils';
import { formatLocalizedUTCTimestamp, getFormattedTimeAgo } from '../../lib/utils/time-utils';
import Markdown from '../markdown';
import Embed from '../embed';
import { modernStyles } from '../modern-layout';
import styles from './crosspost-preview.module.css';

interface CrosspostPreviewProps {
  crosspost: Crosspost;
  /** The community containing the copy, never the origin it references. */
  destination?: string;
  /** Styles it for the modern interface, which renders it inside the modern shell. */
  modern?: boolean;
  /** Modern only: the post that shares it was revealed, or covers it already, so a spoilered or NSFW source needs no
   * cover of its own. */
  revealed?: boolean;
}

const CrosspostPreview = ({ crosspost, destination, modern = false, revealed = false }: CrosspostPreviewProps) => {
  const { t, i18n } = useTranslation();
  const origin = useCrosspost({ crosspost });
  const community = useCommunity(destination ? { community: getCommunityIdentifier(destination), onlyIfCached: true } : undefined);
  const published = getPublishedProfileRecord(community);
  const ownCopy = published?.suggested?.uiType === 'author' && isAuthorCopy(crosspost, published.anchor?.publicKey ?? community?.publicKey ?? destination);
  const update = origin.raw?.commentUpdate;
  const deleted = origin.isCommunityVerified && Boolean(update ? update.edit?.deleted : origin.deleted);
  const removed = origin.isCommunityVerified && Boolean(update ? update.removed : origin.removed);
  // The original community cannot retract the author's signed copy or replace its text with a deletion marker.
  const source =
    ownCopy && (!origin.isCommunityVerified || removed || deleted) ? { ...origin, content: crosspost.comment.content, title: crosspost.comment.title } : origin;
  const { author, cid, content, downvoteCount, isCommunityVerified, link, nsfw, number, quotedCids, replyCount, spoiler, state, timestamp, title, upvoteCount } = source;
  const claim = ownCopy && !isCommunityVerified ? crosspost.comment.communityPublicKey || getCommentCommunityAddress(crosspost.comment) : undefined;
  const communityAddress = isCommunityVerified ? getCommentCommunityAddress(source) : undefined;
  const sourcePath = communityAddress && cid ? getCommunityPostPath(communityAddress, cid) : undefined;
  const authorAddress = author?.address;
  const authorLabel = stripTripcodeProof(author?.displayName) || getDisplayAddress(author?.shortAddress || getShortDisplayAddress(authorAddress) || authorAddress);
  const communityLabel = communityAddress ? getDisplayAddress(getShortDisplayAddress(communityAddress)) : undefined;
  const trimmedContent = content?.trim();
  const titleContent = stripCommentPostOptionMarkers(trimmedContent, source, communityAddress)?.trim();
  const excerpt = titleContent && titleContent.length > 280 ? `${titleContent.slice(0, 280).trim()}…` : titleContent;
  // The old interface never shows a spoilered or NSFW source's media. The modern one covers the source's media and
  // text by the rules for a post's own media, until it is revealed here or with the post that shares it.
  const { obscuredLabel, reveal } = usePostObscuring(source);
  const coverLabel = modern && !revealed ? obscuredLabel : undefined;
  // An untitled source's excerpt is its text, so a covered one goes by its address instead.
  const displayTitle = title?.trim() || (coverLabel ? undefined : excerpt) || getShortDisplayAddress(cid || crosspost.cid) || cid || crosspost.cid;
  const mediaInfo = getCommentMediaInfo(source);
  const [failedMediaUrl, setFailedMediaUrl] = useState<string>();
  const mediaFailed = failedMediaUrl === mediaInfo?.url;
  const sensitive = Boolean(nsfw || spoiler);
  const validReplyCount = Number.isFinite(replyCount) ? replyCount : 0;
  const postScore = getPostScore(upvoteCount, downvoteCount, state);
  const pointLabel = postScore === 1 ? t('point') : t('points');
  const commentLabel = validReplyCount === 1 ? t('post_comment') : t('post_comments');
  const postDate = formatLocalizedUTCTimestamp(timestamp, i18n.language);
  const authorPath = authorAddress ? getProfilePath(authorAddress) : undefined;

  let mediaPreview: ReactNode;
  if ((modern || !sensitive) && !mediaFailed && link && mediaInfo) {
    if (mediaInfo.type === 'image' || mediaInfo.type === 'gif') {
      mediaPreview = <img src={mediaInfo.url} alt='' onError={() => setFailedMediaUrl(mediaInfo.url)} />;
    } else if (mediaInfo.type === 'video') {
      mediaPreview = <video src={`${mediaInfo.url}#t=0.001`} controls preload='metadata' onError={() => setFailedMediaUrl(mediaInfo.url)} />;
    } else if (mediaInfo.type === 'audio') {
      mediaPreview = <audio src={mediaInfo.url} controls preload='metadata' onError={() => setFailedMediaUrl(mediaInfo.url)} />;
    } else if (mediaInfo.type === 'iframe') {
      mediaPreview = (
        <div className={styles.embedPreview}>
          <Embed url={mediaInfo.url} />
        </div>
      );
    }
  }

  return (
    <section className={`${styles.preview} ${modern ? styles.modern : ''}`} aria-label={t('crosspost')}>
      <div className={styles.header}>
        {sourcePath && <Link className={styles.contentLink} to={sourcePath} aria-label={displayTitle} />}
        <div className={styles.textContent}>
          <p className={styles.title}>
            {sourcePath ? (
              <Link className={styles.titleLink} to={sourcePath}>
                {displayTitle}
              </Link>
            ) : (
              displayTitle
            )}
          </p>
          <div className={styles.tagline}>
            {!isCommunityVerified ? (
              <strong>
                {t(ownCopy ? 'profile_kept' : 'origin_unconfirmed')}
                {typeof claim === 'string' && claim && <span title={claim}> (s/{getShortDisplayAddress(claim) || claim})</span>}
              </strong>
            ) : removed || deleted ? (
              <strong>{t(deleted ? 'deleted' : 'removed')}</strong>
            ) : (
              <>
                <span className={styles.score}>
                  {formatScore(postScore)} {pointLabel}
                </span>
                <span className={styles.dot}>•</span>
                {sourcePath ? (
                  <Link className={styles.comments} to={sourcePath}>
                    {validReplyCount} {commentLabel}
                  </Link>
                ) : (
                  <span className={styles.comments}>
                    {validReplyCount} {commentLabel}
                  </span>
                )}
              </>
            )}
            <span className={styles.dot}>•</span>
            {isCommunityVerified && t('submitted')} <span title={postDate}>{getFormattedTimeAgo(timestamp)}</span>
            {authorLabel && (
              <>
                {' '}
                {t('post_by')}{' '}
                {authorPath ? (
                  <Link className={styles.author} to={authorPath} state={getProfileLinkState(cid)}>
                    {authorLabel}
                  </Link>
                ) : (
                  <span className={styles.author}>{authorLabel}</span>
                )}
              </>
            )}
            {communityAddress && communityLabel && (
              <>
                {' '}
                {t('post_to')} <Link to={getCommunityPath(communityAddress)}>s/{communityLabel}</Link>
              </>
            )}
          </div>
        </div>
      </div>
      {(mediaPreview || trimmedContent) && (
        <div className={`${styles.previewContent} ${coverLabel ? styles.covered : ''}`}>
          {/* inert keeps covered media controls and links out of the tab order until it is revealed. */}
          <div className={coverLabel ? styles.obscured : undefined} inert={coverLabel ? true : undefined}>
            {mediaPreview && <div className={styles.mediaPreview}>{mediaPreview}</div>}
            {trimmedContent && (
              <>
                <hr className={styles.selfDivider} />
                <div className={styles.usertext}>
                  <Markdown
                    content={trimmedContent}
                    enableFivechanQuotes={typeof number === 'number'}
                    postOptions={getCommentPostOptions(source, communityAddress)}
                    quotedCids={quotedCids}
                  />
                </div>
              </>
            )}
          </div>
          {coverLabel && (
            <button type='button' className={styles.revealButton} onClick={reveal}>
              <span className={modernStyles.sentenceCase}>{coverLabel}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
};

export default CrosspostPreview;
