import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Outlet, useLocation, useOutletContext } from 'react-router-dom';
import { StateSnapshot, Virtuoso, VirtuosoHandle } from 'react-virtuoso';
import { useAccount, useAccountVotes, useComment, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { DmEntry } from '../../components/dm-controls';
import useAuthorFeed, { type AuthorFeedTab } from '../../hooks/use-author-feed';
import type { AuthorProfileResolution } from '../../hooks/use-author-profile-address';
import useAuthorProfile, { type ProfileStatus } from '../../hooks/use-author-profile';
import { LocalProfileAction, ProfilePreferences } from '../../components/profile-preferences';
import LocalAccountNotice from '../../components/local-account-notice';
import useOwnProfileFeed from '../../hooks/use-own-profile-feed';
import { useForgeProfile } from '../../hooks/use-forge-hosting';
import useWindowWidth from '../../hooks/use-window-width';
import AuthorSidebar from '../../components/author-sidebar';
import LoadingEllipsis from '../../components/loading-ellipsis';
import Post from '../../components/post';
import Reply from '../../components/reply';
import styles from './profile.module.css';
import ErrorDisplay from '../../components/error-display';
import { getAccountHistoryOrder, getAccountHistoryPage } from '../../lib/utils/account-history-utils';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import { getProfilePath, getProfileTab, PRIVATE_PROFILE_TABS } from '../../lib/utils/view-utils';

const pageSize = 10;
const sortTypes: string[] = ['new', 'old'];
const lastVirtuosoStates: { [key: string]: StateSnapshot } = {};

/** What the profile page tells its tabs: whose profile it is, and whether the address has a profile. */
interface ProfileOutletContext {
  address: string;
  isOwnProfile: boolean;
  profileStatus: ProfileStatus;
  profileResolution: AuthorProfileResolution;
  /** The account's own profile community, once it has one. */
  ownProfileAddress: string | undefined;
}

type SortDropdownProps = {
  onSortChange: (sortType: string) => void;
};

const SortDropdown = ({ onSortChange }: SortDropdownProps) => {
  const { t } = useTranslation();
  const sortLabels: string[] = sortTypes.map((sortType) => t(sortType));
  const [selectedSort, setSelectedSort] = useState<string>(sortTypes[0]);
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dropdownItemsRef = useRef<HTMLDivElement>(null);
  const dropChoicesClass = isDropdownOpen ? styles.dropChoicesVisible : styles.dropChoicesHidden;

  const handleClickOutside = useCallback((event: MouseEvent) => {
    if (
      dropdownRef.current &&
      !dropdownRef.current.contains(event.target as Node) &&
      dropdownItemsRef.current &&
      !dropdownItemsRef.current.contains(event.target as Node)
    ) {
      setIsDropdownOpen(false);
    }
  }, []);

  useEffect(() => {
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [handleClickOutside]);

  const handleSortChange = (sortType: string) => {
    setSelectedSort(sortType);
    setIsDropdownOpen(false);
    onSortChange(sortType);
  };

  return (
    <div className={styles.sortDropdown}>
      <span className={styles.dropdownTitle}>{t('sorted_by')}: </span>
      <div className={styles.dropdown} onClick={() => setIsDropdownOpen(!isDropdownOpen)} ref={dropdownRef}>
        <span className={styles.selected}>{t(selectedSort)}</span>
      </div>
      <div className={`${styles.dropChoices} ${dropChoicesClass}`} ref={dropdownItemsRef}>
        {sortLabels.map((label, index) => (
          <div key={index} className={styles.filter} onClick={() => handleSortChange(sortTypes[index])}>
            {label}
          </div>
        ))}
      </div>
    </div>
  );
};

const PaginationControls = ({ currentPage, hasMore, onPageChange }: { currentPage: number; hasMore: boolean; onPageChange: (page: number) => void }) => {
  const { t } = useTranslation();
  return (
    (hasMore || currentPage > 1) && (
      <div className={styles.pagination}>
        {t('view_more')}:{' '}
        {currentPage > 1 && (
          <span className={styles.button} onClick={() => onPageChange(currentPage - 1)}>
            ‹ {t('previous')}
          </span>
        )}
        {hasMore && (
          <>
            {currentPage > 1 && <span className={styles.separator} />}
            <span className={styles.button} onClick={() => onPageChange(currentPage + 1)}>
              {t('next')} ›
            </span>
          </>
        )}
      </div>
    )
  );
};

const CommentItem = ({ cid }: { cid: string }) => {
  const comment = useComment({ commentCid: cid });

  if (!comment || !getCommentCommunityAddress(comment)) return null;

  return comment.parentCid ? <Reply key={comment.cid} reply={comment} isSingleReply={true} /> : <Post key={comment.cid} post={comment} />;
};

interface FeedFooterContext {
  hasMore: boolean;
  loadingString: string;
}

const FeedFooter = ({ context }: { context?: FeedFooterContext }) => {
  const { t } = useTranslation();
  return context?.hasMore ? (
    <span className={styles.loadingString}>
      <LoadingEllipsis string={context.loadingString || t('loading')} />
    </span>
  ) : null;
};

const feedComponents = { Footer: FeedFooter };
const renderComment = (index: number, comment: Comment | undefined) =>
  comment?.parentCid ? <Reply index={index} isSingleReply={true} reply={comment} /> : <Post index={index} post={comment} />;

interface VirtualizedCommentListProps {
  comments: (Comment | undefined)[];
  /** Identifies the list for restoring its scroll position. */
  stateKey: string;
  hasMore?: boolean;
  loadMore?: () => void;
  loadingString?: string;
}

const VirtualizedCommentList = ({ comments, stateKey, hasMore = false, loadMore, loadingString = '' }: VirtualizedCommentListProps) => {
  // save last virtuoso state on each scroll, keyed by the list it belongs to
  const virtuosoRef = useRef<VirtuosoHandle | null>(null);
  const lastVirtuosoState = lastVirtuosoStates?.[stateKey];
  useEffect(() => {
    const setLastVirtuosoState = () =>
      virtuosoRef.current?.getState((snapshot: StateSnapshot) => {
        if (snapshot?.ranges?.length) {
          lastVirtuosoStates[stateKey] = snapshot;
        }
      });
    window.addEventListener('scroll', setLastVirtuosoState);
    return () => window.removeEventListener('scroll', setLastVirtuosoState);
  }, [stateKey]);
  const context = useMemo(() => ({ hasMore, loadingString }), [hasMore, loadingString]);

  return (
    <Virtuoso<Comment | undefined, FeedFooterContext>
      increaseViewportBy={{ bottom: 1200, top: 600 }}
      data={comments}
      totalCount={comments.length}
      computeItemKey={(index, comment) => comment?.cid || index}
      itemContent={renderComment}
      useWindowScroll={true}
      components={feedComponents}
      context={context}
      endReached={loadMore}
      ref={virtuosoRef}
      restoreStateFrom={lastVirtuosoState}
      initialScrollTop={lastVirtuosoState?.scrollTop}
    />
  );
};

/** The account's own posts and replies: its profile's posts from every device, and this device's history. */
const AccountHistory = ({ tab, profileAddress }: { tab: AuthorFeedTab; profileAddress: string | undefined }) => {
  const { t } = useTranslation();
  const account = useAccount();
  const [sortType, setSortType] = useState<'new' | 'old'>('new');
  const { comments, hasMore, loadMore, error } = useOwnProfileFeed(tab, sortType, profileAddress);
  const shouldShowErrorToUser = Boolean(error?.message && comments.length === 0);

  const prevErrorMessageRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (error && error.message !== prevErrorMessageRef.current) {
      console.log(error);
      prevErrorMessageRef.current = error.message;
    }
  }, [error]);

  return (
    <div>
      {shouldShowErrorToUser && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <SortDropdown onSortChange={(type) => setSortType(type === 'old' ? 'old' : 'new')} />
      {comments.length === 0 && !hasMore ? (
        <div className={styles.nothingFound}>{t('nothing_found')}</div>
      ) : (
        <VirtualizedCommentList
          comments={comments}
          stateKey={`${account?.author?.address}/${tab}/${sortType}`}
          hasMore={hasMore}
          loadMore={loadMore}
          loadingString={tab === 'comments' ? t('downloading_comments') : t('downloading_posts')}
        />
      )}
    </div>
  );
};

/** Another author's posts and replies: their profile's posts, or their history from the comment they were opened from. */
const AuthorHistory = ({
  tab,
  address,
  profileStatus,
  profileResolution,
}: {
  tab: AuthorFeedTab;
  address: string;
  profileStatus: ProfileStatus;
  profileResolution: AuthorProfileResolution;
}) => {
  const { t } = useTranslation();
  const { source, comments, hasMore, loadMore, error, shouldShowError, isMissingProfile } = useAuthorFeed(tab, profileStatus, profileResolution);

  if (isMissingProfile) {
    return (
      <div className={styles.noProfile}>
        <div className={styles.nothingFound}>{t('no_profile_yet')}</div>
        <p>{t('no_profile_yet_info')}</p>
        <p className={styles.noProfileAddress}>{address}</p>
      </div>
    );
  }

  return (
    <div>
      {shouldShowError && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <VirtualizedCommentList
        comments={comments}
        stateKey={`${address}/${source}/${tab}`}
        hasMore={hasMore}
        loadMore={loadMore}
        loadingString={tab === 'comments' ? t('downloading_comments') : t('downloading_posts')}
      />
      {comments.length === 0 && !hasMore && <div className={styles.nothingFound}>{t('nothing_found')}</div>}
    </div>
  );
};

const useProfileOutletContext = () => useOutletContext<ProfileOutletContext>();

const HistoryTab = ({ tab }: { tab: AuthorFeedTab }) => {
  const { address, isOwnProfile, profileStatus, ownProfileAddress, profileResolution } = useProfileOutletContext();
  return isOwnProfile ? (
    <AccountHistory tab={tab} profileAddress={ownProfileAddress} />
  ) : (
    <AuthorHistory tab={tab} address={address} profileStatus={profileStatus} profileResolution={profileResolution} />
  );
};

const Overview = () => <HistoryTab tab='overview' />;
const Comments = () => <HistoryTab tab='comments' />;
const Submitted = () => <HistoryTab tab='submitted' />;

const VotedComments = ({ voteType }: { voteType: 1 | -1 }) => {
  const { t } = useTranslation();
  const [currentPage, setCurrentPage] = useState(1);
  const [sortType, setSortType] = useState('new');
  const order = getAccountHistoryOrder(sortType);
  const page = getAccountHistoryPage(currentPage);
  const { error, accountVotes } = useAccountVotes({ vote: voteType, order, page, pageSize });
  const { accountVotes: nextPageVotes } = useAccountVotes({ vote: voteType, order, page: page + 1, pageSize: 1 });
  const paginatedCids = useMemo(() => accountVotes.map((vote) => vote.commentCid).filter((cid): cid is string => Boolean(cid)), [accountVotes]);
  const hasMore = nextPageVotes.length > 0;

  const shouldShowErrorToUserVoted = Boolean(error?.message && paginatedCids.length === 0 && hasMore);

  const prevErrorMessageRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (error && error.message !== prevErrorMessageRef.current) {
      console.log(error);
      prevErrorMessageRef.current = error.message;
    }
  }, [error]);

  return (
    <div>
      {shouldShowErrorToUserVoted && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <SortDropdown onSortChange={setSortType} />
      {paginatedCids.length === 0 ? <div className={styles.nothingFound}>{t('nothing_found')}</div> : paginatedCids.map((cid) => <CommentItem key={cid} cid={cid} />)}
      <PaginationControls currentPage={currentPage} hasMore={hasMore} onPageChange={setCurrentPage} />
    </div>
  );
};

const HiddenComments = () => {
  const { t } = useTranslation();
  const account = useAccount();
  const [currentPage, setCurrentPage] = useState(1);

  const hiddenCommentCids = useMemo(() => {
    const allHiddenCids = Object.keys(account?.blockedCids ?? {});
    return allHiddenCids.slice(0, currentPage * pageSize);
  }, [account?.blockedCids, currentPage]);

  const hasMore = (account?.blockedCids && Object.keys(account.blockedCids).length > currentPage * pageSize) || false;

  return (
    <div>
      {hiddenCommentCids.length === 0 ? (
        <div className={styles.nothingFound}>{t('nothing_found')}</div>
      ) : (
        hiddenCommentCids.map((cid) => <CommentItem key={cid} cid={cid} />)
      )}
      <PaginationControls currentPage={currentPage} hasMore={hasMore} onPageChange={setCurrentPage} />
    </div>
  );
};

const SavedCommentsList = ({ initialSavedCommentCids }: { initialSavedCommentCids: string[] }) => {
  const { t } = useTranslation();
  const [currentPage, setCurrentPage] = useState(1);
  const [savedCommentCids] = useState(() => [...initialSavedCommentCids]);
  const visibleSavedCommentCids = savedCommentCids.slice(0, currentPage * pageSize);
  const hasMore = savedCommentCids.length > currentPage * pageSize;

  return (
    <div>
      {visibleSavedCommentCids.length === 0 ? (
        <div className={styles.nothingFound}>{t('nothing_found')}</div>
      ) : (
        visibleSavedCommentCids.map((cid) => <CommentItem key={cid} cid={cid} />)
      )}
      <PaginationControls currentPage={currentPage} hasMore={hasMore} onPageChange={setCurrentPage} />
    </div>
  );
};

const SavedComments = () => {
  const account = useAccount();

  if (!account) return null;

  return <SavedCommentsList initialSavedCommentCids={account.savedComments ?? []} />;
};

/** On the account's own profile: posting to it and changing it, on the profile community, once it exists. */
const OwnProfileLinks = ({ profileAddress }: { profileAddress: string }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.ownProfileLinks}>
      <Link to={`${getCommunityPath(profileAddress)}/submit`}>{t('submit_post')}</Link>
      <Link to={`${getCommunityPath(profileAddress)}/settings`}>{t('customize_your_profile')}</Link>
    </div>
  );
};

/** Creating the account's profile on the community host again, after it failed at sign-up, and why it failed. */
const CreateProfileInfobar = () => {
  const { t } = useTranslation();
  const { canCreate, state, create } = useForgeProfile();
  if (!canCreate && state.status !== 'failed') return null;
  return (
    <div className={styles.infobar}>
      {canCreate && (
        <>
          <div className={styles.infoContent}>{t('create_profile_notice')}</div>
          <button type='button' disabled={state.status === 'creating'} onClick={create}>
            {state.status === 'creating' ? t('loading') : t('create_profile')}
          </button>
        </>
      )}
      {state.status === 'failed' && (
        <div className={styles.createProfileError} role='alert'>
          {t('create_profile_failed', { error: state.error })}
        </div>
      )}
    </div>
  );
};

/**
 * A profile at /u/:authorAddress, as old Reddit's user page: the sidebar about it, and its tabs. The account's own
 * also has its votes and its saved and hidden comments, which only this device keeps.
 */
const Profile = () => {
  const { t } = useTranslation();
  const account = useAccount();
  const location = useLocation();
  const isMobile = useWindowWidth() < 640;
  const profile = useAuthorProfile();
  const { address = '', displayName, shortAddress, isOwnProfile, ownProfileAddress, profileStatus } = profile;
  const tab = getProfileTab(location.pathname);

  const displayAddress = getDisplayAddress(shortAddress || getShortDisplayAddress(address));
  const profileTitle = displayName ? `${displayName} (u/${displayAddress})` : `u/${displayAddress}`;
  const visibleTab = !isOwnProfile && PRIVATE_PROFILE_TABS.has(tab) ? 'overview' : tab;
  const documentTitle = displayAddress ? `${t(visibleTab)} : ${profileTitle}` : 'Seedit';
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  const outletContext = useMemo<ProfileOutletContext>(
    () => ({ address, isOwnProfile, profileStatus, ownProfileAddress, profileResolution: profile.profileResolution }),
    [address, isOwnProfile, profileStatus, ownProfileAddress, profile.profileResolution],
  );

  // Only the account's own profile has private tabs; until the account loads it is not known whose profile this is.
  if (account && !isOwnProfile && PRIVATE_PROFILE_TABS.has(tab)) {
    if (!profile.profileResolution?.address && (profile.profileResolution?.error || profile.profileResolution?.state !== 'succeeded')) {
      return profile.profileResolution?.error ? <ErrorDisplay error={profile.profileResolution.error} /> : <LoadingEllipsis string={t('loading')} />;
    }
    return <Navigate to={getProfilePath(address)} replace state={location.state} />;
  }

  const messageButton = DmEntry && profile.isOtherAuthor && (
    <DmEntry profile={profile}>
      {(start) => (
        <button className={styles.message} type='button' onClick={start}>
          {t('dm_message')}
        </button>
      )}
    </DmEntry>
  );

  return (
    <div className={styles.content}>
      <div className={isMobile ? styles.sidebarMobile : styles.sidebarDesktop}>
        <AuthorSidebar profile={profile} links={ownProfileAddress ? <OwnProfileLinks profileAddress={ownProfileAddress} /> : messageButton} />
        {profile.localAccountId && <LocalAccountNotice key={profile.localAccountId} accountId={profile.localAccountId} profile />}
        {profile.canCreateProfile && <CreateProfileInfobar />}
        {profile.canCreateLocalProfile && <LocalProfileAction rotate={profile.profileStatus === 'found'} />}
        {ownProfileAddress && <ProfilePreferences address={ownProfileAddress} started={profile.localProfileStarted} />}
      </div>
      {account ? <Outlet context={outletContext} /> : <LoadingEllipsis string={t('loading')} />}
    </div>
  );
};

Profile.Overview = Overview;
Profile.Comments = Comments;
Profile.Submitted = Submitted;
Profile.VotedComments = VotedComments;
Profile.HiddenComments = HiddenComments;
Profile.SavedComments = SavedComments;

export default Profile;
