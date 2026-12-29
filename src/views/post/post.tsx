import { useEffect, useState, useRef, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Comment, useComment, useIsAccountComment } from '@bitsocial/bitsocial-react-hooks';
import useReplyContext from '../../hooks/use-reply-context';
import { getCommentCommunityAddress, isCommentLoadFailed, isCommentPublicationFailed, isUnconfirmedPublication } from '../../lib/utils/comment-utils';
import { countThreadReplies, THREAD_REPLY_SORTS, type ThreadReplySort } from '../../lib/utils/post-utils';
import { getCommunityPostPath } from '../../lib/utils/community-route-utils';
import usePostPage from '../../hooks/use-post-page';
import useSortedReplies from '../../hooks/use-sorted-replies';
import LoadMoreReplies from '../../components/load-more-replies';
import CommentHighlights from '../../components/comment-highlights';
import ThreadReplies from '../../components/thread-replies';
import useStateString from '../../hooks/use-state-string';
import ErrorDisplay from '../../components/error-display';
import LoadingEllipsis from '../../components/loading-ellipsis';
import Over18Warning from '../../components/over-18-warning';
import PostComponent from '../../components/post';
import Reply from '../../components/reply';
import ReplyForm from '../../components/reply-form';
import Sidebar from '../../components/sidebar';
import styles from './post.module.css';
import lowerCase from 'lodash/lowerCase';

type SortDropdownProps = {
  sortBy: ThreadReplySort;
  onSortChange: (sort: ThreadReplySort) => void;
};

const SortDropdown = ({ sortBy, onSortChange }: SortDropdownProps) => {
  const { t } = useTranslation();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [openDropdown, setOpenDropdown] = useState(false);

  const handleGlobalClick = useCallback((e: MouseEvent) => {
    if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
      setOpenDropdown(false);
    }
  }, []);

  useEffect(() => {
    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, [handleGlobalClick]);

  return (
    <div className={styles.spacer}>
      <span className={styles.dropdownTitle}>{t('reply_sorted_by')}: </span>
      <div
        ref={dropdownRef}
        className={styles.dropdown}
        onClick={(e) => {
          e.stopPropagation();
          setOpenDropdown(!openDropdown);
        }}
      >
        <span className={styles.selected}>{t(sortBy)}</span>
        {openDropdown && (
          <div className={styles.dropdownItems}>
            {THREAD_REPLY_SORTS.map((item) => (
              <div
                className={styles.dropdownItem}
                key={item}
                onClick={() => {
                  setOpenDropdown(false);
                  onSortChange(item);
                }}
              >
                {t(item)}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// The page shows the error of its own comment; the post above a single comment or its context is a load of its own.
const PostLoadFailure = ({ post }: { post: Comment }) => {
  const { t } = useTranslation();
  if (!isCommentLoadFailed(post)) return null;
  return <div className={styles.postLoadFailure}>{post.error?.message ? <ErrorDisplay error={post.error} /> : t('failed')}</div>;
};

// shown to the author while the community holds their post or comment in its moderation queue; moderators can open it too
const PendingApprovalInfobar = ({ comment }: { comment: Comment }) => {
  const { t } = useTranslation();
  const isOwnComment = useIsAccountComment({ comment });
  if (comment?.pendingApproval !== true || !isOwnComment) return null;
  return (
    <div className={`${styles.lockedInfobar} ${styles.pendingApprovalInfobar}`}>
      <div className={styles.lockedInfobarText}>{t(comment.parentCid ? 'comment_pending_approval_info' : 'post_pending_approval_info')}</div>
    </div>
  );
};

const Post = ({ post }: { post: Comment }) => {
  const { t } = useTranslation();

  const { cid, deleted, depth, locked, removed, postCid, state, timestamp } = post || {};
  const communityAddress = getCommentCommunityAddress(post);

  const [sortBy, setSortBy] = useState<ThreadReplySort>('best');
  const isSingleComment = post?.parentCid ? true : false;
  const { replies, loadMore } = useSortedReplies(isSingleComment ? undefined : post, sortBy);
  const replyCount = post?.replyCount === undefined ? undefined : Math.max(post.replyCount, countThreadReplies(replies));

  const commentCount = replyCount === 0 ? t('no_comments') : replyCount === 1 ? t('one_comment') : t('all_comments', { count: replyCount });
  const stateString = useStateString(post);
  const unconfirmed = isUnconfirmedPublication(post);

  const lockedState = deleted ? t('deleted') : locked ? t('locked') : removed ? t('removed') : '';

  const postComment = useComment({ commentCid: postCid });

  const progress = (
    <span className={styles.loadingString}>
      {stateString ? (
        <span className={cid ? styles.stateString : `${styles.stateString} ${styles.pendingState}`} role={cid ? undefined : 'status'}>
          <LoadingEllipsis string={stateString} />
        </span>
      ) : (
        // the page shows the error of a failed post in this line's place
        state === 'failed' && !unconfirmed && !post?.error?.message && t('failed')
      )}
    </span>
  );

  return (
    <>
      {(deleted || locked || removed) && (
        <div className={styles.lockedInfobar}>
          <div className={styles.lockedInfobarText}>{t('post_locked_info', { state: lowerCase(lockedState) })}</div>
        </div>
      )}
      <PendingApprovalInfobar comment={post} />
      {isSingleComment ? (
        <>
          <PostComponent post={postComment} />
          <PostLoadFailure post={postComment} />
        </>
      ) : (
        <PostComponent post={post} />
      )}
      {!cid && progress}
      {timestamp && (
        <div className={styles.replyArea}>
          {!isSingleComment && (
            <div className={styles.repliesTitle}>
              <span className={styles.title}>
                {replyCount !== undefined
                  ? commentCount
                  : unconfirmed || (!cid && (state === 'succeeded' || post.publishingState === 'cancellation-pending'))
                    ? t('comments')
                    : isCommentPublicationFailed(post)
                      ? t('post_has_failed')
                      : state === 'failed'
                        ? // the post's update failed to load, so its comments can't be downloaded
                          t('failed')
                        : cid
                          ? `${t('downloading_comments')}...`
                          : `${t('post_is_pending')}...`}
              </span>
            </div>
          )}
          {!isSingleComment && (
            <div className={styles.menuArea}>
              <SortDropdown sortBy={sortBy} onSortChange={setSortBy} />
              <div className={styles.spacer} />
              {communityAddress && cid && <ReplyForm cid={cid} communityAddress={communityAddress} postCid={postCid} />}
            </div>
          )}
          {isSingleComment && (
            <div className={styles.singleCommentInfobar}>
              <div className={styles.singleCommentInfobarText}>{t('single_comment_notice')}</div>
              <div className={styles.singleCommentInfobarLink}>
                <Link to={communityAddress && postCid ? getCommunityPostPath(communityAddress, postCid) : '/'}>{t('single_comment_link')}</Link> →
              </div>
            </div>
          )}
          <CommentHighlights cid={!isSingleComment && replyCount !== undefined && !unconfirmed && !post.pendingApproval && state !== 'failed' ? cid : undefined}>
            <div className={styles.replies}>
              {replies.length === 0 && replyCount !== undefined && !isSingleComment && <div className={styles.noReplies}>{t('nothing_found')}</div>}
              {isSingleComment ? (
                <Reply key={`singleComment-${cid}`} reply={post} depth={0} isSingleComment={true} />
              ) : (
                <ThreadReplies key={cid} replies={replies}>
                  {(reply) => <Reply reply={reply} depth={depth} />}
                </ThreadReplies>
              )}
              {!isSingleComment && loadMore && <LoadMoreReplies loadMore={loadMore} />}
            </div>
          </CommentHighlights>
        </div>
      )}
      {cid && progress}
    </>
  );
};

const PostWithContext = ({ post, depth }: { post: Comment; depth: number }) => {
  const { t } = useTranslation();
  const params = useParams();
  const { deleted, locked, postCid, removed, state } = post || {};
  const communityAddress = getCommentCommunityAddress(post);
  const postComment = useComment({ commentCid: postCid });
  const { root, path } = useReplyContext(post, postComment, depth);
  const stateString = useStateString(post);

  return (
    <>
      {(deleted || locked || removed) && (
        <div className={styles.lockedInfobar}>
          <div className={styles.lockedInfobarText}>{t('post_locked_info', { state: deleted ? t('deleted') : locked ? t('locked') : removed ? t('removed') : '' })}</div>
        </div>
      )}
      <PendingApprovalInfobar comment={post} />
      <PostComponent post={postComment} />
      <PostLoadFailure post={postComment} />
      <div className={styles.replyArea}>
        <div className={styles.menuArea}>
          {stateString ? (
            <div className={styles.stateString}>
              <LoadingEllipsis string={stateString} />
            </div>
          ) : (
            state === 'failed' && !post?.error?.message && t('failed')
          )}
        </div>
        <div className={styles.singleCommentInfobar}>
          <div className={styles.singleCommentInfobarText}>{t('single_comment_notice')}</div>
          <div className={styles.singleCommentInfobarLink}>
            <Link to={communityAddress && postCid ? getCommunityPostPath(communityAddress, postCid) : '/'}>{t('single_comment_link')}</Link> →
          </div>
        </div>
        <div className={styles.replies}>
          <Reply key={`contextComment-${root.cid}`} reply={root} depth={0} cidOfReplyWithContext={params.commentCid} contextPath={path} />
        </div>
      </div>
    </>
  );
};

const PostPage = () => {
  const { t } = useTranslation();
  const { post, community, directoryCode, isInPendingPostView, replyContextDepth, isNsfwGated, shouldShowError } = usePostPage('old');

  return isNsfwGated ? (
    <Over18Warning />
  ) : (
    <div className={styles.content}>
      <div className={styles.sidebar}>
        {directoryCode && !isInPendingPostView ? (
          <LoadingEllipsis string={t('loading')} />
        ) : (
          <Sidebar community={community} comment={post} settings={community?.settings} />
        )}
      </div>
      {replyContextDepth > 0 ? <PostWithContext post={post} depth={replyContextDepth} /> : <Post post={post} />}
      {shouldShowError && (
        <div className={styles.error}>
          <ErrorDisplay error={post.error} />
        </div>
      )}
    </div>
  );
};

export default PostPage;
