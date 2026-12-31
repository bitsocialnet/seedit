import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useBlock, useCommunity, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { Virtuoso, VirtuosoHandle, StateSnapshot } from 'react-virtuoso';
import { useTranslation } from 'react-i18next';
import styles from './community.module.css';
import layoutStyles from '../../components/feed-layout';
import { useFeedStateString } from '../../hooks/use-state-string';
import { ClassicCommunityBanner } from '../../components/community-appearance';
import { useCommunityAppearance } from '../../hooks/use-community-appearance';
import useContentOptionsStore from '../../stores/use-content-options-store';
import { useIsNsfwCommunity } from '../../hooks/use-is-nsfw-community';
import useIsCommunityOffline from '../../hooks/use-is-community-offline';
import useResolvedCommunityRoute from '../../hooks/use-resolved-community-route';
import { isResolvableCommunityAddress } from '../../lib/utils/community-route-utils';
import { useInfiniteFeedEnabled } from '../../hooks/use-feed-pagination';
import useFeedRoute from '../../hooks/use-feed-route';
import useCommunityFeedWithAccountPosts from '../../hooks/use-community-feed-with-account-posts';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import ErrorDisplay from '../../components/error-display';
import EmptyFeedMessage from '../../components/empty-feed-message';
import FeedPagination from '../../components/feed-pagination';
import NewPostsButton from '../../components/new-posts-button';
import DevelopmentFeedResetButton from '../../components/development-feed-reset-button';
import TopTimeFilter from '../../components/top-time-filter';
import LoadingEllipsis from '../../components/loading-ellipsis';
import Over18Warning from '../../components/over-18-warning';
import Post from '../../components/post';
import Sidebar from '../../components/sidebar';
import { getDisplayAddress } from '../../lib/utils/address-utils';
import { getCommunityLoadError, isCommunityPublishing } from '../../lib/utils/community-load-utils';
import { getProfilePath } from '../../lib/utils/view-utils';

const lastVirtuosoStates: { [key: string]: StateSnapshot } = {};

interface FooterProps {
  communityAddresses: string[];
  communityAddress: string;
  feedLength: number;
  paginationFeedLength: number;
  isOnline: boolean;
  hasCommunityLoaded: boolean;
  hasCommunityFailed: boolean;
  publishing: boolean;
  hasMore: boolean;
  reset: () => void;
  onLoadMore: () => void;
  requestKey: string;
}

const Footer = ({
  communityAddresses,
  communityAddress,
  feedLength,
  paginationFeedLength,
  isOnline,
  hasCommunityLoaded,
  hasCommunityFailed,
  publishing,
  hasMore,
  reset,
  onLoadMore,
  requestKey,
}: FooterProps) => {
  const { t } = useTranslation();
  let footerFirstLine;
  let footerSecondLine;
  const infiniteFeedEnabled = useInfiniteFeedEnabled();
  const { blocked, unblock, block } = useBlock({ address: communityAddress });
  const showProgress = paginationFeedLength === 0 || !isOnline || (hasMore && infiniteFeedEnabled);
  const feedStateString = useFeedStateString(!blocked && (feedLength === 0 || showProgress) ? communityAddresses : undefined);
  const loadingStateString = publishing ? t('publishing_community') : feedStateString || t('loading');

  const loadingString = (
    <>
      {/* a community whose first load failed is no longer loading; the error it reported shows above the feed */}
      <div className={layoutStyles.stateString}>{hasCommunityFailed ? t('failed') : <LoadingEllipsis string={loadingStateString} />}</div>
    </>
  );

  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const handleBlock = () => {
    if (blocked) {
      unblock();
    } else {
      block();
    }
    setShowBlockConfirm(false);
    reset();
  };

  if (blocked) {
    footerFirstLine = t('you_blocked_community');
    footerSecondLine = (
      <>
        {showBlockConfirm ? (
          <span className={styles.blockConfirm}>
            {t('are_you_sure')}{' '}
            <span className={styles.confirmButton} onClick={handleBlock}>
              {t('yes')}
            </span>
            {' / '}
            <span className={styles.cancelButton} onClick={() => setShowBlockConfirm(false)}>
              {t('no')}
            </span>
          </span>
        ) : (
          <span className={styles.blockSub} onClick={() => setShowBlockConfirm(true)}>
            {blocked ? t('unblock_community') : t('block_community')}
          </span>
        )}
      </>
    );
  } else if (feedLength === 0 && isOnline && hasCommunityLoaded && !feedStateString && !hasMore) {
    footerFirstLine = <EmptyFeedMessage />;
  } else if (showProgress) {
    footerFirstLine = loadingString;
  }

  return (
    <div className={layoutStyles.footer}>
      {footerFirstLine && (
        <>
          {footerFirstLine}
          <br />
          <br />
        </>
      )}
      {footerSecondLine}
      <FeedPagination key={requestKey} feedLength={paginationFeedLength} hasMore={hasMore} canLoadMore={isOnline} onLoadMore={onLoadMore} />
    </div>
  );
};

// Preserve footer state through feed updates, but scope confirmations to the exact community.
const CommunityFeedFooter = ({ context }: { context: FooterProps }) => <Footer key={context.communityAddress} {...context} />;
const feedComponents = { Footer: CommunityFeedFooter };
const renderPost = (index: number, post: Comment) => <Post key={post?.cid} index={index} post={post} />;
const CommunitySidebar = memo(Sidebar);

const CommunityView = () => {
  const params = useParams();

  const rawCommunityIdentifier = params?.communityAddress || '';
  const {
    communityAddress: resolvedCommunityAddress,
    directoryCode,
    directoryList,
    directoryRevision,
    error: directoryListError,
  } = useResolvedCommunityRoute(rawCommunityIdentifier);
  const communityAddress = resolvedCommunityAddress || '';
  const canLoadCommunity = !!communityAddress && isResolvableCommunityAddress(communityAddress);
  const community = useCommunity(canLoadCommunity ? { community: getCommunityIdentifier(communityAddress) } : undefined);
  const { error, shortAddress, state, title, updatedAt, settings } = community || {};
  const loadError = getCommunityLoadError(community);
  const { isOffline } = useIsCommunityOffline(community || {});
  const isOnline = !isOffline;
  const publishing = isCommunityPublishing(community);

  const communityAddresses = useMemo(() => (canLoadCommunity ? [communityAddress] : []), [canLoadCommunity, communityAddress]) as string[];
  const { feed, hasMore, loadMore, reset, hasNewPosts, requestKey, sortType, timeFilterName, sessionKey, redirectPath } = useFeedRoute(communityAddresses);
  const infiniteFeedEnabled = useInfiniteFeedEnabled();
  const combinedFeed = useCommunityFeedWithAccountPosts(communityAddress, feed, reset);

  const footerProps = useMemo<FooterProps>(
    () => ({
      communityAddresses,
      communityAddress,
      feedLength: combinedFeed.length,
      paginationFeedLength: feed.length,
      isOnline,
      hasCommunityLoaded: Boolean(updatedAt),
      hasCommunityFailed: state === 'failed',
      publishing,
      hasMore,
      reset,
      onLoadMore: loadMore,
      requestKey,
    }),
    [communityAddresses, communityAddress, combinedFeed.length, feed.length, isOnline, updatedAt, state, publishing, hasMore, reset, loadMore, requestKey],
  );

  // scrolling position state for virtuoso feed
  const virtuosoRef = useRef<VirtuosoHandle | null>(null);
  useEffect(() => {
    const setLastVirtuosoState = () => {
      virtuosoRef.current?.getState((snapshot: StateSnapshot) => {
        if (snapshot?.ranges?.length) {
          lastVirtuosoStates[communityAddress + sortType + timeFilterName] = snapshot;
        }
      });
    };
    window.addEventListener('scroll', setLastVirtuosoState);
    return () => window.removeEventListener('scroll', setLastVirtuosoState);
  }, [communityAddress, sortType, timeFilterName]);
  const lastVirtuosoState = lastVirtuosoStates?.[communityAddress + sortType + timeFilterName];

  // Show the warning when default-community metadata marks this community NSFW.
  const hideNsfwCommunities = useContentOptionsStore((state) => state.hideNsfwCommunities);
  const nsfw = useIsNsfwCommunity(communityAddress);
  const isHiddenNsfwCommunity = nsfw && hideNsfwCommunities;
  const appearance = useCommunityAppearance(canLoadCommunity ? community?.suggested : undefined, nsfw);

  const prevErrorMessageRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (error && error.message !== prevErrorMessageRef.current) {
      console.log(error);
      prevErrorMessageRef.current = error.message;
    }
  }, [error]);

  // page title
  useEffect(() => {
    document.title = directoryList?.title || title || getDisplayAddress(shortAddress || rawCommunityIdentifier || communityAddress);
  }, [title, shortAddress, rawCommunityIdentifier, communityAddress, directoryList?.title]);

  // Derive whether to show error directly from current feed state
  const shouldShowErrorToUser = Boolean(loadError?.message && feed.length === 0);
  // A directory published after this build has no bundled list, so a failed list request leaves it without a community.
  const unresolvedDirectoryError = directoryCode && !resolvedCommunityAddress ? directoryListError : null;

  if (redirectPath) {
    return <Navigate to={redirectPath} replace />;
  }
  // A profile (BSIP-14 author community) is shown as the author's profile, not as a community.
  if (community?.suggested?.uiType === 'author') {
    return <Navigate to={getProfilePath(communityAddress)} replace />;
  }

  return isHiddenNsfwCommunity ? (
    <Over18Warning />
  ) : (
    <div className={layoutStyles.content}>
      <div className={layoutStyles.sidebar}>
        <CommunitySidebar
          community={community}
          communityAddress={communityAddress}
          directoryCode={directoryCode}
          directoryRevision={directoryRevision}
          settings={settings}
          reset={reset}
        />
      </div>
      {(shouldShowErrorToUser || unresolvedDirectoryError) && (
        <div className={styles.error}>
          <ErrorDisplay error={unresolvedDirectoryError ?? loadError} />
        </div>
      )}
      <div className={layoutStyles.feed}>
        {appearance && (
          <ClassicCommunityBanner
            appearance={appearance}
            address={communityAddress}
            directoryCode={directoryCode}
            title={title || getDisplayAddress(shortAddress || communityAddress)}
          />
        )}
        <DevelopmentFeedResetButton onReset={reset} />
        {hasNewPosts && <NewPostsButton onReset={reset} />}
        {sortType === 'top' && <TopTimeFilter selectedTimeFilterName={timeFilterName || 'all'} sessionKey={sessionKey} />}
        <Virtuoso<Comment, FooterProps>
          increaseViewportBy={{ bottom: 1200, top: 600 }}
          totalCount={combinedFeed?.length || 0}
          data={combinedFeed}
          computeItemKey={(index, post) => post?.cid || index}
          itemContent={renderPost}
          useWindowScroll={true}
          components={feedComponents}
          context={footerProps}
          endReached={infiniteFeedEnabled ? loadMore : undefined}
          ref={virtuosoRef}
          restoreStateFrom={lastVirtuosoState}
          initialScrollTop={lastVirtuosoState?.scrollTop}
        />
      </div>
    </div>
  );
};

export default CommunityView;
