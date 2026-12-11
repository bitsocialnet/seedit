import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useModQueueFeed } from '../../hooks/use-mod-feed';
import { MOD_QUEUE_PATH } from '../../lib/utils/view-utils';
import { ModernFeedHeader, ModernSortBar } from '../../components/modern-feed';
import { ModernColumns, modernStyles } from '../../components/modern-layout';
import { ModernUserFeed } from '../../components/modern-user-profile';
import styles from './modern-mod-queue.module.css';

/** Posts and replies held for approval in every community the account moderates, for its moderators to approve or reject. */
const ModernModQueue = () => {
  const { t } = useTranslation();
  const { feed, hasMore, loadMore, communityAddresses } = useModQueueFeed();

  const documentTitle = `seedit: ${t('pending_approval')}`;
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <ModernColumns>
      <ModernFeedHeader title='s/mod' description={t('communities_you_moderate')} />
      {communityAddresses.length === 0 ? (
        <div className={styles.empty}>
          <p>{t('not_moderator')}</p>
          <Link to='/communities' className={modernStyles.secondaryButton}>
            <span className={modernStyles.sentenceCase}>{t('communities')}</span>
          </Link>
        </div>
      ) : (
        <>
          {/* the queue is a page beside the s/mod sorts, which lead back to the feed; it has no sort or view of its own */}
          <ModernSortBar
            basePath='/s/mod'
            sortType=''
            timeFilterName={undefined}
            sessionKey={null}
            extraTab={{ to: MOD_QUEUE_PATH, label: t('pending_approval'), isActive: true }}
            showViewMenu={false}
          />
          {/* the queue holds replies as well as posts, so it lists them as a profile does, each reply under its post's title */}
          <ModernUserFeed comments={feed} hasMore={hasMore} loadMore={loadMore} loadingText={t('loading_feed')} emptyText={t('mod_queue_empty')} stateKey='mod-queue' />
        </>
      )}
    </ModernColumns>
  );
};

export default ModernModQueue;
