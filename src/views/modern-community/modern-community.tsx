import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useBlock, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { useCommunityName } from '../../hooks/use-community-display-name';
import useCommunityFeedWithAccountPosts from '../../hooks/use-community-feed-with-account-posts';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import useDirectoryBlock from '../../hooks/use-directory-block';
import useFeedRoute from '../../hooks/use-feed-route';
import useIsCommunityOffline from '../../hooks/use-is-community-offline';
import { useIsNsfwCommunity } from '../../hooks/use-is-nsfw-community';
import useResolvedCommunityRoute from '../../hooks/use-resolved-community-route';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { getCommunityLoadError, isCommunityPublishing } from '../../lib/utils/community-load-utils';
import { getCommunityPath, getDirectoryCandidatesPath, isResolvableCommunityAddress } from '../../lib/utils/community-route-utils';
import { CommunityBanner } from '../../components/community-appearance';
import { useCommunityAppearance } from '../../hooks/use-community-appearance';
import useContentOptionsStore from '../../stores/use-content-options-store';
import useRecentCommunitiesStore from '../../stores/use-recent-communities-store';
import ErrorDisplay from '../../components/error-display';
import ModernCommunityAbout, { ModernJoinButton } from '../../components/modern-community-about';
import ModernCommunityAvatar from '../../components/modern-community-avatar';
import ModernFeed from '../../components/modern-feed';
import { MoreIcon, PlusIcon } from '../../components/modern-icons';
import { ModernColumns, modernStyles } from '../../components/modern-layout';
import Over18Warning from '../../components/over-18-warning';
import { getProfilePath } from '../../lib/utils/view-utils';
import styles from './modern-community.module.css';

interface CommunityMenuProps {
  /** The exact address blocking affects, also when the page is open under a directory's name. */
  address: string;
  blocked: boolean;
  onToggleBlocked: () => void;
  /** Set when the page is open under a directory's name, which can be blocked as a whole, or when a blocked directory blocked the community. */
  directoryCode?: string;
  directoryBlocked: boolean;
  onToggleDirectoryBlocked: () => void;
}

/**
 * The community's options, as reddit's community menu: blocking keeps its posts out of every feed. Under a directory's
 * name it can block the directory instead, which also blocks each community the directory recommends later.
 */
const CommunityMenu = ({ address, blocked, onToggleBlocked, directoryCode, directoryBlocked, onToggleDirectoryBlocked }: CommunityMenuProps) => {
  const { t } = useTranslation();
  return (
    <Menu modal={false}>
      <MenuTrigger className={`${modernStyles.secondaryButton} ${styles.menuButton}`} aria-label={t('options')}>
        <MoreIcon size={18} />
      </MenuTrigger>
      <MenuContent className={modernStyles.menu} aria-label={t('options')} align='end' sideOffset={6} collisionPadding={8}>
        {/* While its directory is blocked the community stays blocked, so only the directory can be unblocked. */}
        {!directoryBlocked && (
          <MenuItem className={modernStyles.menuItem} render={<button type='button' />} onSelect={onToggleBlocked}>
            <span className={modernStyles.menuItemText} title={address}>
              <span className={modernStyles.sentenceCase}>{blocked ? t('unblock') : t('block')}</span> s/{getShortDisplayAddress(address)}
            </span>
          </MenuItem>
        )}
        {directoryCode && (
          <MenuItem className={`${modernStyles.menuItem} ${styles.directoryMenuItem}`} render={<button type='button' />} onSelect={onToggleDirectoryBlocked}>
            <span className={`${modernStyles.menuItemText} ${styles.menuItemLines}`}>
              <span className={modernStyles.sentenceCase}>{directoryBlocked ? t('unblock_directory', { directoryCode }) : t('block_directory', { directoryCode })}</span>
              {!directoryBlocked && <span className={styles.menuItemHint}>{t('block_directory_help')}</span>}
            </span>
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
};

const ModernCommunity = () => {
  const { t } = useTranslation();
  const rawCommunityIdentifier = useParams().communityAddress || '';
  const {
    communityAddress: resolvedCommunityAddress,
    directoryCode,
    directoryList,
    directoryRevision,
    error: directoryListError,
    isResolving,
  } = useResolvedCommunityRoute(rawCommunityIdentifier);
  const communityAddress = resolvedCommunityAddress || '';
  const canLoadCommunity = isResolvableCommunityAddress(communityAddress);
  const community = useCommunity(canLoadCommunity ? { community: getCommunityIdentifier(communityAddress) } : undefined);
  const { shortAddress, title } = community || {};
  const { isOffline, isOnlineStatusLoading, offlineTitle } = useIsCommunityOffline(community || {});
  const publishing = isCommunityPublishing(community);

  const communityAddresses = useMemo(() => (canLoadCommunity ? [communityAddress] : []), [canLoadCommunity, communityAddress]);
  const { feed, hasMore, loadMore, reset, hasNewPosts, sortType, timeFilterName, sessionKey, redirectPath } = useFeedRoute(communityAddresses);
  const combinedFeed = useCommunityFeedWithAccountPosts(communityAddress, feed, reset);
  const { blocked: communityBlocked, block, unblock } = useBlock({ address: communityAddress });
  const unblockCommunity = () => {
    unblock();
    reset();
  };
  // Opened by its address, a community a blocked directory blocked names that directory: only unblocking it lasts.
  const directoryBlock = useDirectoryBlock(directoryCode, resolvedCommunityAddress);
  // Counted as blocked already while a community that just took over a blocked directory waits to be blocked too.
  const blocked = communityBlocked || directoryBlock.blocked;
  const reportBlockError = (error: unknown) => {
    console.error(error);
    alert(error instanceof Error ? error.message : String(error));
  };
  const blockDirectory = () => void directoryBlock.block().catch(reportBlockError);
  const unblockDirectory = () => void directoryBlock.unblock().then(reset, reportBlockError);

  const hideNsfwCommunities = useContentOptionsStore((state) => state.hideNsfwCommunities);
  const nsfw = useIsNsfwCommunity(communityAddress);
  const isHiddenNsfwCommunity = nsfw && hideNsfwCommunities;
  const appearance = useCommunityAppearance(canLoadCommunity && !blocked ? community?.suggested : undefined, nsfw);

  // The navigation lists the communities visited last. One the user's setting hides as NSFW stays off the list, including
  // one only found to be NSFW once it loaded, after it was listed.
  const visitCommunity = useRecentCommunitiesStore((state) => state.visitCommunity);
  const forgetCommunity = useRecentCommunitiesStore((state) => state.forgetCommunity);
  useEffect(() => {
    if (!canLoadCommunity) return;
    if (isHiddenNsfwCommunity) forgetCommunity(communityAddress);
    else visitCommunity(communityAddress);
  }, [canLoadCommunity, communityAddress, forgetCommunity, isHiddenNsfwCommunity, visitCommunity]);

  // a directory's winner is named by its directory; the address stays in the subtitle's tooltip and the about card
  const communityName = useCommunityName()(communityAddress);
  const displayAddress = communityName || getDisplayAddress(shortAddress || rawCommunityIdentifier);
  useEffect(() => {
    document.title = directoryList?.title || title || displayAddress;
  }, [directoryList?.title, title, displayAddress]);

  // A directory published after this build has no bundled list, so a failed list request leaves it without a community.
  const loadError = getCommunityLoadError(community);
  const visibleError = directoryCode && !resolvedCommunityAddress ? directoryListError : loadError?.message && feed.length === 0 ? loadError : null;

  if (redirectPath) return <Navigate to={redirectPath} replace />;
  // A profile (BSIP-14 author community) is shown as the author's profile, not as a community.
  if (community?.suggested?.uiType === 'author') return <Navigate to={getProfilePath(communityAddress)} replace />;
  if (isHiddenNsfwCommunity) return <Over18Warning modern />;

  return (
    <>
      <div className={styles.top}>
        <div className={styles.banner} aria-hidden='true'>
          <CommunityBanner appearance={appearance} />
        </div>
        <header className={styles.header}>
          <ModernCommunityAvatar address={communityAddress || rawCommunityIdentifier} avatarUrl={community?.suggested?.avatarUrl} size='xlarge' />
          <div className={styles.identity}>
            <h1 className={appearance?.title ? `${styles.title} ${styles.customTitle}` : styles.title} style={appearance?.title}>
              {title || `s/${displayAddress}`}
            </h1>
            <p className={styles.subtitle}>
              <span title={communityAddress}>s/{displayAddress}</span>
              {canLoadCommunity && (publishing || isOnlineStatusLoading) && <span role='status'>{t(publishing ? 'publishing_community' : 'loading')}…</span>}
              {!publishing && isOffline && (
                <span className={styles.offline} title={offlineTitle || undefined}>
                  {t('offline')}
                </span>
              )}
              {/* As 5chan's directory boards do: under a directory's name, communities compete for it. */}
              {directoryCode && (
                <Link to={getDirectoryCandidatesPath(directoryCode)} className={styles.voteLink}>
                  {t('directory_vote_for_favorite', { directoryCode })}
                </Link>
              )}
            </p>
          </div>
          {canLoadCommunity && (
            <div className={styles.headerActions}>
              {/* The rail shows the same about card from 1200px. */}
              <Link to={`${getCommunityPath(communityAddress)}/about`} className={`${modernStyles.secondaryButton} ${styles.aboutLink}`}>
                <span className={modernStyles.sentenceCase}>{t('about')}</span>
              </Link>
              <Link to={`${getCommunityPath(communityAddress)}/submit`} className={modernStyles.secondaryButton}>
                <PlusIcon size={18} />
                <span className={styles.createLabel}>{t('create')}</span>
              </Link>
              <ModernJoinButton address={communityAddress} directoryCode={directoryCode} directoryRevision={directoryRevision} />
              <CommunityMenu
                address={communityAddress}
                blocked={Boolean(communityBlocked)}
                onToggleBlocked={communityBlocked ? unblockCommunity : block}
                directoryCode={directoryBlock.directoryCode}
                directoryBlocked={directoryBlock.blocked}
                onToggleDirectoryBlocked={directoryBlock.blocked ? unblockDirectory : blockDirectory}
              />
            </div>
          )}
        </header>
      </div>
      <ModernColumns rail={canLoadCommunity && <ModernCommunityAbout community={community} communityAddress={communityAddress} />}>
        {visibleError && (
          <div className={styles.error}>
            <ErrorDisplay error={visibleError} />
          </div>
        )}
        {directoryBlock.blocked ? (
          <div className={styles.blocked}>
            <p>{t('you_blocked_directory', { directoryCode: directoryBlock.directoryCode })}</p>
            <button type='button' className={modernStyles.secondaryButton} onClick={unblockDirectory}>
              <span className={modernStyles.sentenceCase}>{t('unblock_directory', { directoryCode: directoryBlock.directoryCode })}</span>
            </button>
          </div>
        ) : blocked ? (
          <div className={styles.blocked}>
            <p>{t('you_blocked_community')}</p>
            <button type='button' className={modernStyles.secondaryButton} onClick={unblockCommunity}>
              <span className={modernStyles.sentenceCase}>{t('unblock_community')}</span>
            </button>
          </div>
        ) : (
          <ModernFeed
            basePath={rawCommunityIdentifier ? `/s/${encodeURIComponent(rawCommunityIdentifier)}` : '/s'}
            communityAddresses={communityAddresses}
            feed={combinedFeed}
            // Until a directory route resolves to its community there is nothing to request yet, which is still loading;
            // a directory list that failed or has no community ends that.
            hasMore={hasMore || isResolving}
            loadMore={loadMore}
            reset={reset}
            hasNewPosts={hasNewPosts}
            sessionKey={sessionKey}
            showCommunity={false}
            sortType={sortType}
            timeFilterName={timeFilterName}
          />
        )}
      </ModernColumns>
    </>
  );
};

export default ModernCommunity;
