import { memo, useEffect, useMemo } from 'react';
import { Virtuoso } from 'react-virtuoso';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import { useModQueueFeed } from '../../hooks/use-mod-feed';
import { useFeedStateString } from '../../hooks/use-state-string';
import LoadingEllipsis from '../../components/loading-ellipsis';
import Post from '../../components/post';
import Reply from '../../components/reply';
import Sidebar from '../../components/sidebar';
import layoutStyles from '../../components/feed-layout';
import styles from './mod-queue.module.css';

interface QueueFooterContext {
  communityAddresses: string[];
  feedLength: number;
  hasMore: boolean;
}

const QueueFooter = ({ context: { communityAddresses, feedLength, hasMore } }: { context: QueueFooterContext }) => {
  const { t } = useTranslation();
  const feedStateString = useFeedStateString(hasMore ? communityAddresses : undefined);
  let content = null;
  if (communityAddresses.length === 0) content = <span className={styles.notModerator}>{t('not_moderator')}</span>;
  else if (hasMore) content = <LoadingEllipsis string={feedStateString || t('loading_feed')} />;
  else if (feedLength === 0) content = t('mod_queue_empty');
  return <div className={styles.footer}>{content}</div>;
};
// Keep the component type stable so feed updates preserve the footer.
const feedComponents = { Footer: QueueFooter };
const ModQueueSidebar = memo(Sidebar);

// The queue holds replies as well as posts; a reply shows with its post's title, as in a profile.
const renderItem = (index: number, comment: Comment) =>
  comment?.parentCid ? <Reply index={index} isSingleReply={true} reply={comment} /> : <Post index={index} post={comment} />;

/** Posts and replies held for approval in every community the account moderates, for its moderators to approve or reject. */
const ModQueue = () => {
  const { t } = useTranslation();
  const { feed, hasMore, loadMore, communityAddresses } = useModQueueFeed();

  const documentTitle = `seedit: ${t('pending_approval')}`;
  useEffect(() => {
    document.title = documentTitle.toLowerCase();
  }, [documentTitle]);

  const footerContext = useMemo(() => ({ communityAddresses, feedLength: feed.length, hasMore }), [communityAddresses, feed.length, hasMore]);

  return (
    <div>
      <div className={layoutStyles.content}>
        <div className={layoutStyles.sidebar}>
          <ModQueueSidebar />
        </div>
        <div className={layoutStyles.feed}>
          <Virtuoso<Comment, QueueFooterContext>
            increaseViewportBy={{ bottom: 1200, top: 600 }}
            totalCount={feed.length}
            data={feed}
            computeItemKey={(index, comment) => comment?.cid || index}
            itemContent={renderItem}
            useWindowScroll={true}
            components={feedComponents}
            context={footerContext}
            endReached={loadMore}
          />
        </div>
      </div>
    </div>
  );
};

export default ModQueue;
