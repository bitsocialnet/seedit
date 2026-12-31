import { type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Menu, MenuContent, MenuGroupLabel, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@ui-sdk/react/menu';
import { Virtuoso, type StateSnapshot, type VirtuosoHandle } from 'react-virtuoso';
import { type Comment, useAccount, useCommunities } from '@bitsocial/bitsocial-react-hooks';
import { useCommunityIdentifiers } from '../../hooks/use-community-identifier';
import { useFeedStateString } from '../../hooks/use-state-string';
import { setSessionTimeFilterPreference, topTimeFilterNames } from '../../hooks/use-time-filter';
import { sortTypes } from '../../constants/sort-types';
import { getFeedLoadFailure } from '../../lib/utils/community-load-utils';
import { getTopTimeFilterPath } from '../../lib/utils/time-filter-utils';
import useModernFeedViewStore, { type ModernFeedView } from '../../stores/use-modern-feed-view-store';
import DevelopmentFeedResetButton from '../development-feed-reset-button';
import NewPostsButton from '../new-posts-button';
import { shouldShowEmptyFeed } from '../feed-footer';
import { CardViewIcon, CheckIcon, ChevronDownIcon, CompactViewIcon } from '../modern-icons';
import { modernStyles } from '../modern-layout';
import ModernPostCard, { ModernCompactPost } from '../modern-post-card';
import FeedSkeleton from './feed-skeleton';
import styles from './modern-feed.module.css';

const timeFilterLabelKeys: Record<string, string> = {
  '1h': 'past_hour',
  '24h': 'past_24_hours',
  '1w': 'past_week',
  '1m': 'past_month',
  '1y': 'past_year',
  all: 'all_time',
};

/** `yarn bones:build` (the boneyard CLI) sets this while it captures skeleton bones from the page. */
const isCapturingBones = () => (window as { __BONEYARD_BUILD?: boolean }).__BONEYARD_BUILD === true;

// Scroll positions per feed, so going back to a feed returns to the same post.
const lastVirtuosoStates: Record<string, StateSnapshot> = {};

const feedViews: { view: ModernFeedView; labelKey: string; Icon: typeof CardViewIcon }[] = [
  { view: 'card', labelKey: 'card', Icon: CardViewIcon },
  { view: 'compact', labelKey: 'compact', Icon: CompactViewIcon },
];

/** Picks how every modern feed shows its posts: large cards, or compact rows. */
const FeedViewMenu = () => {
  const { t } = useTranslation();
  const feedView = useModernFeedViewStore((state) => state.feedView);
  const setFeedView = useModernFeedViewStore((state) => state.setFeedView);
  const CurrentIcon = feedView === 'compact' ? CompactViewIcon : CardViewIcon;

  return (
    <Menu modal={false}>
      <MenuTrigger className={styles.viewTrigger} aria-label={t('view')}>
        <CurrentIcon size={18} />
        <ChevronDownIcon size={14} />
      </MenuTrigger>
      <MenuContent className={`${modernStyles.menu} ${styles.viewMenu}`} align='end' sideOffset={6} collisionPadding={8}>
        <MenuRadioGroup value={feedView} onValueChange={(value) => setFeedView(value as ModernFeedView)}>
          <MenuGroupLabel className={`${styles.viewMenuLabel} ${modernStyles.sentenceCase}`}>{t('view')}</MenuGroupLabel>
          {feedViews.map(({ view, labelKey, Icon }) => (
            <MenuRadioItem key={view} value={view} className={modernStyles.menuItem} closeOnSelect>
              <Icon size={18} />
              <span className={`${modernStyles.menuItemText} ${modernStyles.sentenceCase}`}>{t(labelKey)}</span>
              <MenuItemIndicator className={styles.viewMenuCheck}>
                <CheckIcon size={18} />
              </MenuItemIndicator>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};

/** A page next to a feed's sorts, such as the s/mod queue of posts held for approval. */
export interface ModernFeedTab {
  to: string;
  label: string;
  isActive: boolean;
}

interface SortBarProps {
  basePath: string;
  /** The selected sort; none is selected on a page of `extraTab`. */
  sortType: string;
  timeFilterName: string | undefined;
  sessionKey: string | null;
  extraTab?: ModernFeedTab;
  /** False on a page that does not offer the card and compact views. */
  showViewMenu?: boolean;
}

export const ModernSortBar = ({ basePath, sortType, timeFilterName, sessionKey, extraTab, showViewMenu = true }: SortBarProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ timeFilterName?: string }>();
  const selectedTimeFilter = timeFilterName && topTimeFilterNames.includes(timeFilterName) ? timeFilterName : 'all';
  const prefix = basePath === '/' ? '' : basePath;

  return (
    <div className={styles.sortBar}>
      <nav className={styles.sortTabs} aria-label={t('sorted_by')}>
        {sortTypes.map((type) => (
          <Link
            key={type}
            to={`${prefix}/${type}`}
            className={`${styles.sortTab} ${sortType === type ? styles.sortTabActive : ''}`}
            aria-current={sortType === type ? 'page' : undefined}
          >
            {t(type)}
          </Link>
        ))}
        {extraTab && (
          <Link
            to={extraTab.to}
            className={`${styles.sortTab} ${styles.extraTab} ${extraTab.isActive ? styles.sortTabActive : ''}`}
            aria-current={extraTab.isActive ? 'page' : undefined}
          >
            <span className={modernStyles.sentenceCase}>{extraTab.label}</span>
          </Link>
        )}
      </nav>
      <div className={styles.sortBarEnd}>
        {sortType === 'top' && (
          <select
            className={styles.timeFilter}
            value={selectedTimeFilter}
            aria-label={t('links_from')}
            onChange={(event) => {
              setSessionTimeFilterPreference(sessionKey, event.target.value);
              navigate(getTopTimeFilterPath(location.pathname, params.timeFilterName, event.target.value, location.search));
            }}
          >
            {topTimeFilterNames.map((name) => (
              <option key={name} value={name}>
                {t(timeFilterLabelKeys[name])}
              </option>
            ))}
          </select>
        )}
        {showViewMenu && <FeedViewMenu />}
      </div>
    </div>
  );
};

interface FeedFooterContext {
  communityAddresses: string[];
  feedLength: number;
  feedView: ModernFeedView;
  hasMore: boolean;
}

const Footer = ({ context: { communityAddresses, feedLength, feedView, hasMore } }: { context: FeedFooterContext }) => {
  const { t } = useTranslation();
  const feedCommunityIdentifiers = useCommunityIdentifiers(feedLength === 0 ? communityAddresses : undefined);
  const { communities, communityLoadStatuses } = useCommunities({ communities: feedCommunityIdentifiers });
  const blockedAddresses = useAccount()?.blockedAddresses;
  const feedStateString = useFeedStateString(feedLength === 0 || hasMore ? communityAddresses : undefined);
  // an empty feed whose communities failed to load says so, and why, instead of loading forever
  const feedLoadFailure = feedLength === 0 ? getFeedLoadFailure(feedCommunityIdentifiers, communityLoadStatuses, blockedAddresses) : undefined;
  const isEmpty =
    !hasMore &&
    shouldShowEmptyFeed({ requestedCommunityCount: feedCommunityIdentifiers.length, communities, feedLength, isLoadingCommunityData: Boolean(feedStateString) });

  if (isEmpty)
    return (
      <div className={styles.footer}>
        <span className={styles.footerText}>{t('no_posts')}</span>
      </div>
    );
  if (!hasMore && feedLength > 0) return <div className={styles.footerEnd} aria-hidden='true' />;

  // The first posts are on their way: placeholder cards stand where they will appear, and the loading state is
  // announced to assistive technology. `yarn bones:build` captures the placeholders whatever the feed holds.
  if ((feedLength === 0 && feedLoadFailure?.state !== 'failed') || isCapturingBones()) {
    return (
      <div className={styles.loadingFeed}>
        <p className={modernStyles.visuallyHidden} role='status'>
          {feedStateString || t('loading_feed')}
        </p>
        {feedLoadFailure?.errors.map((error) => (
          <p key={error.message} className={styles.footerError}>
            {error.message}
          </p>
        ))}
        {isCapturingBones() ? (
          <>
            <FeedSkeleton view='card' />
            <FeedSkeleton view='compact' />
          </>
        ) : (
          <FeedSkeleton view={feedView} />
        )}
      </div>
    );
  }

  return (
    <div className={styles.footer} role='status'>
      {feedLoadFailure?.errors.map((error) => (
        <span key={error.message} className={styles.footerError}>
          {error.message}
        </span>
      ))}
      {feedLoadFailure?.state === 'failed' ? (
        <span className={styles.footerText}>{t('failed')}</span>
      ) : (
        <>
          <span className={styles.spinner} aria-hidden='true' />
          <span className={styles.footerText}>{feedStateString || t('looking_for_more_posts')}</span>
        </>
      )}
    </div>
  );
};
const feedComponents = { Footer };

/** What a feed without a community of its own shows, such as s/mod or a domain, above its sort bar. */
export const ModernFeedHeader = ({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) => (
  <header className={styles.header}>
    <h1 className={styles.heading}>{title}</h1>
    {description && <p className={styles.headerDescription}>{description}</p>}
    {children}
  </header>
);

interface ModernFeedProps {
  /** The route the sort tabs append to, such as `/` or `/s/all`. */
  basePath: string;
  communityAddresses: string[];
  feed: Comment[];
  hasMore: boolean;
  loadMore: () => void;
  reset: () => void;
  hasNewPosts?: boolean;
  sessionKey: string | null;
  showCommunity?: boolean;
  sortType: string;
  timeFilterName: string | undefined;
  extraTab?: ModernFeedTab;
}

const ModernFeed = ({
  basePath,
  communityAddresses,
  extraTab,
  feed,
  hasMore,
  loadMore,
  reset,
  hasNewPosts,
  sessionKey,
  showCommunity = true,
  sortType,
  timeFilterName,
}: ModernFeedProps) => {
  const virtuosoRef = useRef<VirtuosoHandle | null>(null);
  const feedView = useModernFeedViewStore((state) => state.feedView);
  // a scroll position measured with cards does not fit rows, so each view keeps its own
  const stateKey = `${basePath}|${sortType}|${timeFilterName || ''}|${feedView}`;

  useEffect(() => {
    const saveState = () => {
      virtuosoRef.current?.getState((snapshot) => {
        if (snapshot?.ranges?.length) lastVirtuosoStates[stateKey] = snapshot;
      });
    };
    window.addEventListener('scroll', saveState);
    return () => window.removeEventListener('scroll', saveState);
  }, [stateKey]);
  const lastVirtuosoState = lastVirtuosoStates[stateKey];

  const footerContext = useMemo(() => ({ communityAddresses, feedLength: feed.length, feedView, hasMore }), [communityAddresses, feed.length, feedView, hasMore]);
  const renderPost = useCallback(
    (_index: number, post: Comment) =>
      feedView === 'compact' ? <ModernCompactPost post={post} showCommunity={showCommunity} /> : <ModernPostCard post={post} showCommunity={showCommunity} />,
    [feedView, showCommunity],
  );

  return (
    // the layout widens the column for compact rows (see .columns in modern-layout.module.css)
    <div className={styles.feed} data-feed-view={feedView}>
      <ModernSortBar basePath={basePath} sortType={sortType} timeFilterName={timeFilterName} sessionKey={sessionKey} extraTab={extraTab} />
      <DevelopmentFeedResetButton onReset={reset} />
      {hasNewPosts && <NewPostsButton onReset={reset} modern />}
      <Virtuoso<Comment, FeedFooterContext>
        increaseViewportBy={{ bottom: 1200, top: 600 }}
        totalCount={feed.length}
        data={feed}
        computeItemKey={(index, post) => post?.cid || index}
        itemContent={renderPost}
        useWindowScroll={true}
        components={feedComponents}
        context={footerContext}
        endReached={loadMore}
        ref={virtuosoRef}
        restoreStateFrom={lastVirtuosoState}
        initialScrollTop={lastVirtuosoState?.scrollTop}
      />
    </div>
  );
};

export default ModernFeed;
