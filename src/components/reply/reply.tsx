import { Fragment, useEffect, useState, useRef } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Comment, useAuthorAddress, useBlock, useComment, useEditedComment, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { getProfileLinkState, getProfilePath, isInboxView, isPostContextView, isPostPageView } from '../../lib/utils/view-utils';
import { includeContextChild } from '../../lib/utils/cid-utils';
import { getDisplayAddress } from '../../lib/utils/address-utils';
import {
  getCommentCommunityAddress,
  isAuthorBannedForComment,
  isCommentLoadFailed,
  isCommentPublicationFailed,
  isPendingPublication,
  isUnconfirmedPublication,
} from '../../lib/utils/comment-utils';
import { getCommentPostOptions, stripCommentPostOptionMarkers } from '../../lib/utils/fivechan-post-options';
import { stripTripcodeProof } from '../../lib/utils/tripcode-utils';
import useCommentTripcode from '../../hooks/use-comment-tripcode';
import { useCommunityName } from '../../hooks/use-community-display-name';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import useOptionalAccountComment from '../../hooks/use-account-comment';
import { getHostname } from '../../lib/utils/url-utils';
import { countThreadReplies, formatScore, getReplyScore } from '../../lib/utils/post-utils';
import { flattenCommentsPages } from '@bitsocial/bitsocial-react-hooks/dist/lib/utils/index.js';
import { type CommentMediaInfo, type GalleryMediaInfo, getCommentGalleryMediaInfos, getHasThumbnail } from '../../lib/utils/media-utils';
import { getFormattedTimeAgo } from '../../lib/utils/time-utils';
import CommentTime from '../comment-time';
import { useCommentMediaInfo } from '../../hooks/use-comment-media-info';
import useDownvote from '../../hooks/use-downvote';
import useReplies from '../../hooks/use-replies';
import LoadMoreReplies from '../load-more-replies';
import { useIsNewComment } from '../../hooks/use-new-comment';
import useStateString from '../../hooks/use-state-string';
import useUpvote from '../../hooks/use-upvote';
import CommentEditForm from '../comment-edit-form';
import ErrorDisplay from '../error-display';
import LoadingEllipsis from '../loading-ellipsis/';
import Markdown from '../markdown';
import CommentTools from '../comment-tools';
import ExpandButton from '../expand-button';
import Expando from '../expando';
import Flair, { type FlairData } from '../flair';
import Label from '../label';
import Thumbnail from '../thumbnail';
import ReplyForm from '../reply-form';
import styles from './reply.module.css';
import lowerCase from 'lodash/lowerCase';
import { getCommunityPath, getCommunityPostPath } from '../../lib/utils/community-route-utils';

interface ReplyAuthorProps {
  address: string;
  authorRole: string;
  cid: string;
  deleted: boolean;
  displayName: string;
  flairs?: FlairData[];
  removed: boolean;
  shortAuthorAddress: string | undefined;
  submitterAddress: string;
  communityAddress: string;
  postCid: string;
  pinned: boolean;
  /** The verified 5chan tripcode (`!trip`), shown after the name as on 5chan. */
  trip?: string;
}

const ReplyAuthor = ({
  address,
  authorRole,
  cid,
  deleted,
  displayName,
  flairs,
  pinned,
  removed,
  shortAuthorAddress,
  submitterAddress,
  communityAddress,
  postCid,
  trip,
}: ReplyAuthorProps) => {
  const { t } = useTranslation();
  // TODO: implement comment.highlightRole once implemented in API
  const isAuthorAdmin = authorRole === 'admin';
  const isAuthorOwner = authorRole === 'owner';
  const isAuthorModerator = authorRole === 'moderator';
  const authorRoleInitial = (isAuthorOwner && 'O') || (isAuthorAdmin && 'A') || (isAuthorModerator && 'M') || '';
  const moderatorClass = `${isAuthorOwner ? styles.owner : isAuthorAdmin ? styles.admin : isAuthorModerator ? styles.moderator : ''}`;

  const shortDisplayName = displayName?.length > 20 ? displayName?.slice(0, 20) + '...' : displayName;
  const isAuthorSubmitter = address === submitterAddress;

  return (
    <>
      {removed || deleted ? (
        <span className={styles.removedUsername}>[{removed ? t('removed') : deleted ? t('deleted') : ''}]</span>
      ) : (
        <>
          {(displayName || trip) && (
            <Link
              to={getProfilePath(address)}
              state={getProfileLinkState(cid)}
              className={`${styles.author} ${pinned && moderatorClass} ${!moderatorClass && isAuthorSubmitter ? styles.submitter : ''}`}
            >
              {shortDisplayName}
              {trip && (
                <>
                  {displayName && ' '}
                  <span className={styles.trip}>{trip}</span>
                </>
              )}{' '}
            </Link>
          )}
          <Link
            to={getProfilePath(address)}
            state={getProfileLinkState(cid)}
            className={`${styles.author} ${pinned && moderatorClass} ${!moderatorClass && isAuthorSubmitter ? styles.submitter : ''}`}
          >
            {displayName || trip ? `u/${getDisplayAddress(shortAuthorAddress || '')}` : getDisplayAddress(shortAuthorAddress || '')}
          </Link>
          {flairs?.map((flair, index) => (
            <Fragment key={index}>
              {' '}
              <Flair flair={flair} author />
            </Fragment>
          ))}
          {/* TODO: implement comment.highlightRole once implemented in API */}
          {(authorRole || isAuthorSubmitter) && pinned && (
            <span className={styles.moderatorBrackets}>
              {' '}
              [
              {isAuthorSubmitter && (
                <Link to={getCommunityPostPath(communityAddress, postCid)} className={styles.submitter} title={t('submitter')}>
                  S
                </Link>
              )}
              {isAuthorSubmitter && authorRole && ','}
              {authorRole && (
                <span className={moderatorClass} title={authorRole}>
                  {authorRoleInitial}
                </span>
              )}
              ]
            </span>
          )}
          {isAuthorSubmitter && !pinned && (
            <span className={styles.moderatorBrackets}>
              {' '}
              [
              <Link to={getCommunityPostPath(communityAddress, postCid)} className={styles.submitter} title={t('submitter')}>
                S
              </Link>
              ]
            </span>
          )}
        </>
      )}
    </>
  );
};

interface ReplyMediaProps {
  commentMediaInfo: CommentMediaInfo | undefined;
  content: string;
  expanded: boolean;
  galleryMediaInfos: GalleryMediaInfo[];
  hasThumbnail: boolean;
  link: string;
  linkHeight: number;
  linkWidth: number;
  nsfw: boolean;
  spoiler: boolean;
  toggleExpanded: () => void;
}

const ReplyMedia = ({
  commentMediaInfo,
  content,
  expanded,
  galleryMediaInfos,
  hasThumbnail,
  link,
  linkHeight,
  linkWidth,
  nsfw,
  spoiler,
  toggleExpanded,
}: ReplyMediaProps) => {
  const { type } = commentMediaInfo || {};
  // audio has no thumbnail to click, so it opens from the expand button
  const hasGalleryAudio = galleryMediaInfos.some((mediaInfo) => mediaInfo.type === 'audio');
  return (
    <>
      {hasThumbnail && (
        <Thumbnail
          commentMediaInfo={commentMediaInfo}
          expanded={expanded}
          isLink={!hasThumbnail && link}
          isReply={true}
          isSpoiler={spoiler}
          isNsfw={nsfw}
          isText={!hasThumbnail && content?.trim().length > 0}
          link={link}
          linkHeight={linkHeight}
          linkWidth={linkWidth}
          toggleExpanded={toggleExpanded}
        />
      )}
      {/* each gallery picture or video gets its own thumbnail, after the link's */}
      {galleryMediaInfos.map(
        (mediaInfo, index) =>
          getHasThumbnail(mediaInfo, mediaInfo.url) && (
            <Thumbnail
              // keyed by position: a gallery may repeat a URL, and its items never reorder
              key={index}
              commentMediaInfo={mediaInfo}
              expanded={expanded}
              isGalleryItem={true}
              isLink={false}
              isReply={true}
              isSpoiler={spoiler}
              isNsfw={nsfw}
              isText={false}
              link={mediaInfo.url}
              linkHeight={mediaInfo.height}
              linkWidth={mediaInfo.width}
              toggleExpanded={toggleExpanded}
            />
          ),
      )}
      {(type === 'iframe' || type === 'audio' || hasGalleryAudio) && (
        <ExpandButton
          commentMediaInfo={commentMediaInfo}
          content={content}
          expanded={expanded}
          hasGallery={galleryMediaInfos.length > 0}
          hasThumbnail={hasThumbnail}
          link={link}
          toggleExpanded={toggleExpanded}
        />
      )}
      {link && (type === 'iframe' || type === 'webpage' || type === 'audio') && (
        <>
          <a href={link} target='_blank' rel='noopener noreferrer'>
            ({getHostname(link) || link})
          </a>
          <br />
          <br />
        </>
      )}
      {expanded && (link || galleryMediaInfos.length > 0) && (
        <Expando
          commentMediaInfo={commentMediaInfo}
          content={content}
          expanded={expanded}
          galleryMediaInfos={galleryMediaInfos}
          link={link}
          showContent={false}
          toggleExpanded={toggleExpanded}
          isReply={true}
        />
      )}
    </>
  );
};

type ParentLinkProps = {
  address?: string;
  cid?: string;
  commentCid?: string;
  /** Indexer-served copy of the parent post, shown while (or if never) the live fetch answers. */
  fallbackParent?: Comment;
  flairs?: FlairData[];
  markedAsRead?: boolean;
  parentCid?: string;
  postCid?: string;
  shortAddress?: string;
  communityAddress?: string;
  timestamp?: number;
};

const ParentLink = ({ postCid, fallbackParent }: ParentLinkProps) => {
  const fetchedParent = useComment({ commentCid: postCid });
  // an archived thread can be gone from the live network, so an indexer-served copy fills in until the fetch answers
  const parentComment = fetchedParent?.timestamp ? fetchedParent : (fallbackParent ?? fetchedParent);
  const { author, cid, title } = parentComment || {};
  const communityAddress = getCommentCommunityAddress(parentComment);
  const content = stripCommentPostOptionMarkers(parentComment?.content, parentComment, communityAddress);
  const { t } = useTranslation();
  const getCommunityName = useCommunityName();
  const postTitle = (title?.length > 300 ? title?.slice(0, 300) + '...' : title) || (content?.length > 300 ? content?.slice(0, 300) + '...' : content);

  return (
    <div className={styles.parent}>
      <Link to={communityAddress && cid ? getCommunityPostPath(communityAddress, cid) : ''} className={styles.parentLink}>
        {postTitle}{' '}
      </Link>
      {t('post_by')}{' '}
      <Link to={author?.address ? getProfilePath(author.address) : ''} state={getProfileLinkState(cid)} className={styles.parentAuthor}>
        u/{getDisplayAddress(author?.shortAddress || '')}{' '}
      </Link>
      {t('via')}{' '}
      <Link to={communityAddress ? getCommunityPath(communityAddress) : ''} className={styles.parentCommunity}>
        s/{getCommunityName(communityAddress)}
      </Link>
    </div>
  );
};

const InboxParentLink = ({ commentCid }: ParentLinkProps) => {
  const { t } = useTranslation();
  const inboxComment = useComment({ commentCid, onlyIfCached: true });
  const { postCid, parentCid } = inboxComment || {};
  const parent = useComment({ commentCid: inboxComment?.postCid, onlyIfCached: true });
  const { cid, title } = parent || {};
  const communityAddress = getCommentCommunityAddress(parent);
  const content = stripCommentPostOptionMarkers(parent?.content, parent, communityAddress);
  const postTitle = (title?.length > 300 ? title?.slice(0, 300) + '...' : title) || (content?.length > 300 ? content?.slice(0, 300) + '...' : content);

  const isInboxCommentReply = postCid !== parentCid;
  const isInboxPostReply = postCid === parentCid;

  return (
    <div className={styles.inboxParentLinkWrapper}>
      <span className={styles.inboxParentLinkSubject}>{isInboxCommentReply ? t('comment_reply') : isInboxPostReply ? t('post_reply') : ''}</span>
      <Link to={communityAddress && cid ? getCommunityPostPath(communityAddress, cid) : ''} className={styles.inboxParentLink}>
        {postTitle}
      </Link>
    </div>
  );
};

const InboxParentComment = ({ parentCid }: { parentCid: string | undefined }) => {
  const { t } = useTranslation();
  const parentComment = useComment({ commentCid: parentCid });
  const { content, number, quotedCids } = parentComment || {};
  const communityAddress = getCommentCommunityAddress(parentComment);
  return (
    <>
      <Expando
        content={content}
        expanded={true}
        number={number}
        postOptions={getCommentPostOptions(parentComment, communityAddress)}
        quotedCids={quotedCids}
        showContent={true}
      />
      <Link className={styles.viewParentComment} to={communityAddress && parentCid ? getCommunityPostPath(communityAddress, parentCid) : ''}>
        {t('view_parent_comment')}
      </Link>
    </>
  );
};

const InboxShowParentButton = ({ parentCid }: { parentCid: string | undefined }) => {
  const { t } = useTranslation();
  const [showParent, setShowParent] = useState(false);

  return showParent ? (
    <InboxParentComment parentCid={parentCid} />
  ) : (
    <div className={styles.inboxParentInfoButton} onClick={() => setShowParent(true)}>
      {t('show_parent')}
    </div>
  );
};

const InboxParentInfo = ({ address, cid, flairs, markedAsRead, parentCid, postCid, shortAddress, communityAddress, timestamp }: ParentLinkProps) => {
  const { t } = useTranslation();
  const shortCommunityAddress = useCommunityName()(communityAddress);

  return (
    <>
      <div className={`${styles.inboxParentInfo} ${markedAsRead ? styles.inboxParentRead : styles.inboxParentUnread}`}>
        {t('from')}{' '}
        <Link to={getProfilePath(address || '')} state={getProfileLinkState(cid)} className={styles.inboxParentAuthor}>
          u/{getDisplayAddress(shortAddress || '')}{' '}
        </Link>
        {flairs?.map((flair, index) => (
          <Fragment key={index}>
            <Flair flair={flair} author />{' '}
          </Fragment>
        ))}
        {t('via')}{' '}
        <Link to={communityAddress ? getCommunityPath(communityAddress) : ''} className={styles.parentCommunity}>
          s/{shortCommunityAddress}{' '}
        </Link>
        {t('sent')} {timestamp && getFormattedTimeAgo(timestamp)}
      </div>
      {parentCid !== postCid && <InboxShowParentButton parentCid={parentCid} />}
    </>
  );
};

interface ReplyProps {
  contextPath?: ReadonlyMap<string, Comment>;
  cidOfReplyWithContext?: string;
  depth?: number;
  index?: number;
  isNotification?: boolean;
  isSingleComment?: boolean;
  isSingleReply?: boolean;
  /** Indexer-served copy of the reply's post, for the context line when the live post is unreachable. */
  parentComment?: Comment;
  /** 5chan number of the parent reply this reply is nested under, so a 5chan quote of that parent can be dropped. */
  parentNumber?: number;
  reply: Comment | undefined;
}

const Reply = ({
  cidOfReplyWithContext,
  contextPath,
  depth = 0,
  isSingleComment,
  isSingleReply,
  isNotification = false,
  parentComment,
  parentNumber,
  reply = {},
}: ReplyProps) => {
  // handle pending mod or author edit
  const { state: editState, editedComment } = useEditedComment({ comment: reply });
  if (editedComment) {
    reply = editedComment;
  }
  const {
    author,
    cid,
    content,
    deleted,
    downvoteCount,
    edit,
    flair,
    link,
    linkHeight,
    linkWidth,
    markedAsRead,
    number,
    pendingApproval,
    pinned,
    parentCid,
    postCid,
    quotedCids,
    reason,
    removed,
    spoiler,
    nsfw,
    state,
    timestamp,
    upvoteCount,
  } = reply || {};
  const isNew = useIsNewComment(reply);
  const communityAddress = getCommentCommunityAddress(reply);
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress), onlyIfCached: true } : undefined);

  const pendingReply = useOptionalAccountComment(reply?.index);
  const parentOfPendingReply = useComment({ commentCid: pendingReply?.parentCid, onlyIfCached: true });

  const location = useLocation();
  const params = useParams();
  const isInInboxView = isInboxView(location.pathname);
  const isInboxNotification = isInInboxView && isNotification;
  const isInPostContextView = isPostContextView(location.pathname, params, location.search);
  const isInPostPageView = isPostPageView(location.pathname, params);

  const authorRole = community?.roles?.[author?.address]?.role;
  const { shortAuthorAddress } = useAuthorAddress({ comment: reply });
  const trip = useCommentTripcode(reply);
  const contextChild = contextPath?.get(cid);
  const { replies: loadedReplies, loadMore } = useReplies(isSingleReply && !isInboxNotification ? undefined : reply, { accountOnly: isInInboxView });
  const replies = includeContextChild(loadedReplies, contextChild);

  const [expanded, setExpanded] = useState(false);
  const toggleExpanded = () => setExpanded(!expanded);

  const [isReplying, setIsReplying] = useState(false);
  const showReplyForm = () => setIsReplying(true);
  const hideReplyForm = () => setIsReplying(false);

  const [isEditing, setIsEditing] = useState(false);
  const showCommentEditForm = () => setIsEditing(true);
  const hideCommentEditForm = () => setIsEditing(false);

  const commentMediaInfo = useCommentMediaInfo(reply);
  const hasThumbnail = getHasThumbnail(commentMediaInfo, link);
  const galleryMediaInfos = getCommentGalleryMediaInfos(reply?.gallery);

  const { t, i18n } = useTranslation();
  const { language } = i18n;
  const score = getReplyScore(upvoteCount, downvoteCount);
  const formattedScore = formatScore(score);
  const scoreString = score === 1 ? t('reply_score_singular') : t('reply_score_plural', { score: formattedScore });
  const stateString = useStateString(reply);
  const loadingString = stateString && (
    <span className={styles.stateString}>
      <LoadingEllipsis string={stateString} />
    </span>
  );

  const [upvoted, upvote] = useUpvote(reply);
  const [downvoted, downvote] = useDownvote(reply);

  const childrenCount = countThreadReplies(replies, flattenCommentsPages(reply.replies));
  const childrenString = childrenCount === 1 ? t('child', { childrenCount }) : t('children', { childrenCount });

  const { blocked, unblock } = useBlock({ cid });
  const shouldAutoCollapse = Boolean(blocked || (isInPostPageView && (deleted || removed) && childrenCount === 0));
  const [collapsed, setCollapsed] = useState(shouldAutoCollapse);
  // re-check whenever an input changes, so blocking an expanded removed reply still collapses it
  const autoCollapseInputs = [blocked, isInPostPageView, deleted, removed, childrenCount];
  const [prevAutoCollapseInputs, setPrevAutoCollapseInputs] = useState(autoCollapseInputs);
  if (autoCollapseInputs.some((value, index) => !Object.is(value, prevAutoCollapseInputs[index]))) {
    setPrevAutoCollapseInputs(autoCollapseInputs);
    if (shouldAutoCollapse) setCollapsed(true);
  }
  const handleCollapseButton = () => {
    if (blocked) {
      unblock();
    }
    setCollapsed(!collapsed);
  };

  // only the account's own reply, which carries its index, can be pending or fail to publish; a reply that is loading or
  // failed to load gets neither label and keeps its links
  const publicationFailed = isCommentPublicationFailed(reply);
  const publicationPending = cid === undefined && typeof reply?.index === 'number' && isPendingPublication(reply);
  // a reply that failed to load says why it is empty, unless it is the post page's own comment, whose error the page shows
  const showLoadFailure = isCommentLoadFailed(reply) && !isSingleComment;
  const stateLabel = (
    <span className={styles.stateLabel}>
      {publicationFailed && !isUnconfirmedPublication(reply) && <Label color='red' text={t('failed')} />}
      {publicationPending && <Label color='yellow' text={t('pending')} />}
      {pendingApproval === true && <Label color='yellow' text={t('pending_approval')} />}
      {editState === 'failed' && <Label color='red' text={t('failed_edit')} title={t('failed_edit_info')} />}
      {editState === 'pending' && <Label color='yellow' text={t('pending_edit')} title={t('pending_edit_info')} />}
      {spoiler && <Label color='black' text={t('spoiler')} />}
      {nsfw && <Label color='red' text={t('nsfw')} />}
    </span>
  );

  const post = useComment({ commentCid: postCid, onlyIfCached: true });

  // Thread views render a reply right under its parent, which makes a 5chan quote of that parent redundant. Single-reply
  // views (inbox, profile, author) and a single nested comment show no parent above, so their quotes stay as context.
  const isRenderedUnderParent = !isSingleReply && (!isSingleComment || parentCid === postCid);
  const renderedParentNumber = isRenderedUnderParent ? (parentCid === postCid ? post?.number : parentNumber) : undefined;

  // auto scroll to context reply
  const replyContextContentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (cidOfReplyWithContext === cid && isInPostContextView) {
      const scrollTimeout = setTimeout(() => {
        const replyElement = replyContextContentRef.current;
        if (replyElement) {
          replyElement.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }
      }, 100);

      return () => clearTimeout(scrollTimeout);
    }
  }, [cidOfReplyWithContext, cid, isInPostContextView]);

  return (
    <div className={styles.reply} id={cidOfReplyWithContext === cid ? `reply-${cid}` : undefined}>
      {isSingleReply && !isInInboxView && <ParentLink postCid={cid ? postCid : parentOfPendingReply?.postCid} fallbackParent={parentComment} />}
      {isInboxNotification && <InboxParentLink commentCid={cid} />}
      <div className={`${!isSingleReply ? styles.replyWrapper : styles.singleReplyWrapper} ${depth > 0 && styles.nested} ${depth > 9 ? styles.deepContext : ''}`}>
        {!collapsed && (
          <div className={`${styles.midcol} ${removed || deleted ? styles.hiddenMidcol : ''}`}>
            <div className={`${styles.arrow} ${upvoted ? styles.upvoted : styles.arrowUp}`} onClick={() => cid && upvote()} />
            <div className={`${styles.arrow} ${downvoted ? styles.downvoted : styles.arrowDown}`} onClick={() => cid && downvote()} />
          </div>
        )}
        <div className={`${isNotification && !markedAsRead ? styles.unreadNotification : ''}`}>
          <div className={`${styles.entry} ${collapsed && styles.collapsedEntry} ${isNew ? styles.newEntry : ''}`}>
            {!isInboxNotification && (
              <p className={styles.tagline}>
                <span className={styles.expand} onClick={handleCollapseButton}>
                  [{collapsed ? '+' : '–'}]
                </span>
                <ReplyAuthor
                  address={author?.address}
                  authorRole={authorRole}
                  cid={cid}
                  deleted={deleted}
                  displayName={stripTripcodeProof(author?.displayName)}
                  flairs={collapsed ? undefined : author?.flairs}
                  removed={removed}
                  shortAuthorAddress={shortAuthorAddress}
                  submitterAddress={post?.author?.address}
                  communityAddress={communityAddress || ''}
                  pinned={pinned}
                  postCid={postCid}
                  trip={trip}
                />
                <span className={styles.score}>{scoreString}</span> {isNew && <strong className={styles.newBadge}>{t('new')}</strong>}
                <span className={styles.time}>
                  <CommentTime timestamp={timestamp} language={language}>
                    {getFormattedTimeAgo(timestamp)}
                  </CommentTime>
                  {edit && <span className={styles.timeEdited}> {t('edited_timestamp', { timestamp: getFormattedTimeAgo(edit.timestamp) })}</span>}
                </span>
                {pinned && <span className={styles.pinned}> - {t('stickied_comment')}</span>}
                {collapsed && (
                  <>
                    <span className={styles.children}> ({childrenString})</span>
                    {stateLabel}
                    {state === 'pending' && loadingString}
                  </>
                )}
                {!collapsed && stateLabel}
                {!collapsed && flair && (
                  <>
                    {' '}
                    <Flair flair={flair} />
                  </>
                )}
                {state === 'pending' && !collapsed && loadingString}
              </p>
            )}
            {isInboxNotification && (
              <InboxParentInfo
                address={author?.address}
                cid={cid}
                flairs={author?.flairs}
                markedAsRead={markedAsRead}
                parentCid={parentCid}
                postCid={postCid}
                shortAddress={author?.shortAddress}
                communityAddress={communityAddress}
                timestamp={timestamp}
              />
            )}
            {!collapsed && (
              <div
                ref={replyContextContentRef}
                className={`${styles.usertext} ${cid && (commentMediaInfo || galleryMediaInfos.length > 0) && (isSingleComment || cidOfReplyWithContext === cid) ? styles.highlightMedia : ''}`}
              >
                {(commentMediaInfo || galleryMediaInfos.length > 0) && !(removed || deleted) && (
                  <ReplyMedia
                    commentMediaInfo={commentMediaInfo}
                    content={content}
                    expanded={expanded}
                    galleryMediaInfos={galleryMediaInfos}
                    hasThumbnail={hasThumbnail}
                    link={link}
                    linkHeight={linkHeight}
                    linkWidth={linkWidth}
                    nsfw={nsfw}
                    spoiler={spoiler}
                    toggleExpanded={toggleExpanded}
                  />
                )}
                {isEditing ? (
                  <CommentEditForm commentCid={cid} hideCommentEditForm={hideCommentEditForm} />
                ) : (
                  <div
                    className={`${styles.md} ${cid && (isSingleComment || cidOfReplyWithContext === cid) ? styles.highlightContent : ''} ${
                      removed || deleted ? styles.removedOrDeletedContent : ''
                    }`}
                  >
                    {content &&
                      (removed ? (
                        <span className={styles.removedContent}>[{t('removed')}]</span>
                      ) : deleted ? (
                        <span className={styles.deletedContent}>[{t('deleted')}]</span>
                      ) : (
                        <Markdown
                          content={content}
                          enableFivechanQuotes={typeof number === 'number'}
                          parentNumber={renderedParentNumber}
                          postOptions={getCommentPostOptions(reply, communityAddress)}
                          quotedCids={quotedCids}
                        />
                      ))}
                    {isAuthorBannedForComment(reply) && <p className={styles.modReason}>{t('user_banned_for_this_comment')}</p>}
                    {removed && reason && (
                      <div className={styles.modReason}>
                        <strong>{lowerCase(t('mod_edit_reason'))}</strong>
                        <Markdown content={reason} />
                      </div>
                    )}
                    {edit?.reason && !(removed || deleted) && (
                      <p>
                        {t('edit')}: {edit.reason}
                      </p>
                    )}
                    {showLoadFailure && (reply.error?.message ? <ErrorDisplay error={reply.error} /> : <p>{t('failed')}</p>)}
                  </div>
                )}
              </div>
            )}
          </div>
          {!collapsed && (
            <div className={isInInboxView && markedAsRead ? styles.addMargin : ''}>
              <CommentTools
                author={author}
                cid={cid}
                comment={reply}
                deleted={deleted}
                failed={publicationFailed}
                isReply={true}
                isSingleReply={isSingleReply}
                index={reply?.index}
                parentCid={parentCid}
                postCid={postCid}
                removed={removed}
                replyCount={isSingleReply ? (reply.replyCount ?? 0) : replies.length}
                communityAddress={communityAddress || ''}
                showCommentEditForm={showCommentEditForm}
                showReplyForm={showReplyForm}
                spoiler={spoiler}
              />
              {isReplying && <ReplyForm cid={cid} isReplyingToReply={true} hideReplyForm={hideReplyForm} communityAddress={communityAddress || ''} postCid={postCid} />}
              {(!isSingleReply || isInboxNotification) &&
                replies.map((reply, index) => {
                  return (
                    <Fragment key={reply.cid ?? `pending-reply-${index}`}>
                      {depth < 9 || (contextChild && reply.cid === contextChild.cid) ? (
                        <Reply
                          reply={reply}
                          depth={(depth || 0) + 1}
                          cidOfReplyWithContext={isInPostContextView ? params?.commentCid : undefined}
                          contextPath={contextChild && reply.cid === contextChild.cid ? contextPath : undefined}
                          parentNumber={number}
                        />
                      ) : (
                        <div className={styles.continueThisThread}>
                          <Link to={communityAddress && cid ? getCommunityPostPath(communityAddress, cid) : ''}>{t('continue_thread')}</Link>
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              {!isSingleReply && depth < 9 && loadMore && <LoadMoreReplies loadMore={loadMore} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Reply;
