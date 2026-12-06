import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { HashLink } from 'react-router-hash-link';
import { Link, Outlet } from 'react-router-dom';
import { StateSnapshot, Virtuoso, VirtuosoHandle } from 'react-virtuoso';
import { useAccount, useAccountComments, useAccountVotes, useComment } from '@bitsocial/bitsocial-react-hooks';
import { useForgeProfile } from '../../hooks/use-forge-hosting';
import useWindowWidth from '../../hooks/use-window-width';
import AuthorSidebar from '../../components/author-sidebar';
import Post from '../../components/post';
import Reply from '../../components/reply';
import styles from './profile.module.css';
import ErrorDisplay from '../../components/error-display';
import { getAccountHistoryOrder, getAccountHistoryPage, isAccountPost, isAccountReply } from '../../lib/utils/account-history-utils';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getDisplayAddress } from '../../lib/utils/address-utils';

const pageSize = 10;
const sortTypes: string[] = ['new', 'old'];
const lastVirtuosoStates: { [key: string]: StateSnapshot } = {};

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

const VirtualizedCommentList = ({ comments, sortType, tab }: { comments: any[]; sortType: string; tab: string }) => {
  const account = useAccount();
  // save last virtuoso state on each scroll, keyed by the list it belongs to
  const virtuosoRef = useRef<VirtuosoHandle | null>(null);
  const virtuosoStateKey = `${account?.author?.address}/${tab}/${sortType}`;
  const lastVirtuosoState = lastVirtuosoStates?.[virtuosoStateKey];
  useEffect(() => {
    const setLastVirtuosoState = () =>
      virtuosoRef.current?.getState((snapshot: StateSnapshot) => {
        if (snapshot?.ranges?.length) {
          lastVirtuosoStates[virtuosoStateKey] = snapshot;
        }
      });
    window.addEventListener('scroll', setLastVirtuosoState);
    return () => window.removeEventListener('scroll', setLastVirtuosoState);
  }, [virtuosoStateKey]);

  return (
    <Virtuoso
      increaseViewportBy={{ bottom: 1200, top: 600 }}
      data={comments}
      totalCount={comments.length}
      computeItemKey={(index, post) => post?.cid || index}
      itemContent={(index, post: any) =>
        post?.parentCid ? <Reply key={post?.cid} index={index} isSingleReply={true} reply={post} /> : <Post key={post?.cid} index={index} post={post} />
      }
      useWindowScroll={true}
      ref={virtuosoRef}
      restoreStateFrom={lastVirtuosoState}
      initialScrollTop={lastVirtuosoState?.scrollTop}
    />
  );
};

const Overview = () => {
  const { t } = useTranslation();
  const [sortType, setSortType] = useState('new');
  const { error, accountComments } = useAccountComments({ order: getAccountHistoryOrder(sortType) });
  const shouldShowErrorToUserOverview = Boolean(error?.message && accountComments.length === 0);

  const prevErrorMessageRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (error && error.message !== prevErrorMessageRef.current) {
      console.log(error);
      prevErrorMessageRef.current = error.message;
    }
  }, [error]);

  return (
    <div>
      {shouldShowErrorToUserOverview && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <SortDropdown onSortChange={setSortType} />
      {accountComments.length === 0 ? (
        <div className={styles.nothingFound}>{t('nothing_found')}</div>
      ) : (
        <VirtualizedCommentList comments={accountComments} sortType={sortType} tab='overview' />
      )}
    </div>
  );
};

const Comments = () => {
  const { t } = useTranslation();
  const [sortType, setSortType] = useState('new');
  const { error, accountComments } = useAccountComments({ filter: isAccountReply, order: getAccountHistoryOrder(sortType) });
  const shouldShowErrorToUserComments = Boolean(error?.message && accountComments.length === 0);

  const prevErrorMessageRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (error && error.message !== prevErrorMessageRef.current) {
      console.log(error);
      prevErrorMessageRef.current = error.message;
    }
  }, [error]);

  return (
    <div>
      {shouldShowErrorToUserComments && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <SortDropdown onSortChange={setSortType} />
      {accountComments.length === 0 ? (
        <div className={styles.nothingFound}>{t('nothing_found')}</div>
      ) : (
        <VirtualizedCommentList comments={accountComments} sortType={sortType} tab='comments' />
      )}
    </div>
  );
};

const Submitted = () => {
  const { t } = useTranslation();
  const [sortType, setSortType] = useState('new');
  const { error, accountComments } = useAccountComments({ filter: isAccountPost, order: getAccountHistoryOrder(sortType) });
  const shouldShowErrorToUserSubmitted = Boolean(error?.message && accountComments.length === 0);

  const prevErrorMessageRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (error && error.message !== prevErrorMessageRef.current) {
      console.log(error);
      prevErrorMessageRef.current = error.message;
    }
  }, [error]);

  return (
    <div>
      {shouldShowErrorToUserSubmitted && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <SortDropdown onSortChange={setSortType} />
      {accountComments.length === 0 ? (
        <div className={styles.nothingFound}>{t('nothing_found')}</div>
      ) : (
        <VirtualizedCommentList comments={accountComments} sortType={sortType} tab='submitted' />
      )}
    </div>
  );
};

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

/** A link to the account's profile (BSIP-14) on the community host, once it exists. */
const PublicProfileLink = () => {
  const { t } = useTranslation();
  const { profile } = useForgeProfile();
  if (!profile) return null;
  return (
    <div className={styles.publicProfile}>
      <Link to={`/s/${profile.address}`}>{t('public_profile')}</Link>
    </div>
  );
};

/** Offers to create the account's profile (BSIP-14) on the community host while it can, and says why creating it failed. */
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
        <div className={styles.publicProfileError} role='alert'>
          {t('create_profile_failed', { error: state.error })}
        </div>
      )}
    </div>
  );
};

const Profile = () => {
  const { t } = useTranslation();
  const account = useAccount();
  const isMobile = useWindowWidth() < 640;
  // Show infobar for first 3 visits if account wasn't imported
  const [showInfobar, setShowInfobar] = useState(() => {
    const profileVisits = parseInt(localStorage.getItem('profileVisits') || '0');
    const importedAccountAddress = localStorage.getItem('importedAccountAddress');
    const shouldShow = profileVisits < 4 && importedAccountAddress !== account?.author?.address;

    if (shouldShow) {
      localStorage.setItem('profileVisits', (profileVisits + 1).toString());
    }

    return shouldShow;
  });

  const displayAddress = getDisplayAddress(account?.author?.shortAddress || '');
  const profileTitle = account?.author?.displayName ? `${account.author.displayName} (u/${displayAddress})` : `u/${displayAddress}`;
  useEffect(() => {
    document.title = profileTitle + ' - Seedit';
  }, [t, profileTitle]);

  const handleCloseInfobar = useCallback(() => {
    setShowInfobar(false);
    localStorage.setItem('profileVisits', '4');
  }, []);

  const infobar = showInfobar && (
    <div className={styles.infobar}>
      <div className={styles.infoContent}>
        <Trans
          i18nKey='profile_info'
          values={{ shortAddress: displayAddress }}
          components={{
            1: <HashLink key='displayNameLink' to='/settings#displayName' />,
            2: <HashLink key='exportAccountLink' to='/settings#exportAccount' />,
            3: <HashLink key='newUsersLink' to='/about#newUsers' />,
          }}
        />
      </div>
      <span className={styles.closeButton} onClick={handleCloseInfobar}>
        ✕
      </span>
    </div>
  );

  return (
    <div className={styles.content}>
      {isMobile && infobar}
      <div className={isMobile ? styles.sidebarMobile : styles.sidebarDesktop}>
        <AuthorSidebar links={<PublicProfileLink />} />
        {!isMobile && infobar}
        <CreateProfileInfobar />
      </div>
      <Outlet />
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
