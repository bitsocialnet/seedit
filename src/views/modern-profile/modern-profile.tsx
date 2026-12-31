import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAccount, useAccountVotes, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { DmEntry } from '../../components/dm-controls';
import useAuthorFeed, { type AuthorFeedTab } from '../../hooks/use-author-feed';
import type { AuthorProfileResolution } from '../../hooks/use-author-profile-address';
import useAuthorProfile, { type ProfileStatus } from '../../hooks/use-author-profile';
import { LocalProfileAction, ProfilePreferences } from '../../components/profile-preferences';
import LocalAccountNotice from '../../components/local-account-notice';
import useOwnProfileFeed from '../../hooks/use-own-profile-feed';
import { useForgeProfile } from '../../hooks/use-forge-hosting';
import { getAccountHistoryOrder } from '../../lib/utils/account-history-utils';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import { getProfilePath, getProfileTab, PRIVATE_PROFILE_TABS, type ProfileTab } from '../../lib/utils/view-utils';
import ErrorDisplay from '../../components/error-display';
import { InfoIcon, PlusIcon } from '../../components/modern-icons';
import { ModernColumns, modernStyles } from '../../components/modern-layout';
import {
  ModernBlockButton,
  ModernCidList,
  ModernModeratorOf,
  ModernProfileCard,
  ModernProfileSettings,
  ModernProfileShareButton,
  ModernProfileStats,
  ModernUserFeed,
  ModernUserFeedStatus,
  ModernUserHeader,
  ModernUserTabs,
} from '../../components/modern-user-profile';
import styles from './modern-profile.module.css';

const PAGE_SIZE = 10;
const SORT_TYPES = ['new', 'old'] as const;
type SortType = (typeof SORT_TYPES)[number];

// Reddit's order. Seedit keeps no history of viewed posts, so there is no history tab.
const OWN_PROFILE_TABS: ProfileTab[] = ['overview', 'submitted', 'comments', 'saved', 'hidden', 'upvoted', 'downvoted'];
const PROFILE_TABS: ProfileTab[] = ['overview', 'submitted', 'comments'];

const SortSelect = ({ sortType, onChange }: { sortType: SortType; onChange: (sortType: SortType) => void }) => {
  const { t } = useTranslation();
  return (
    <label className={styles.sort}>
      <span className={modernStyles.sentenceCase}>{t('sorted_by')}</span>
      <select value={sortType} onChange={(event) => onChange(event.target.value as SortType)}>
        {SORT_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(type)}
          </option>
        ))}
      </select>
    </label>
  );
};

/** The account's own posts and replies: its profile's posts from every device, and this device's history. */
const AccountCommentsList = ({ tab, sortType, profileAddress }: { tab: AuthorFeedTab; sortType: SortType; profileAddress: string | undefined }) => {
  const { t } = useTranslation();
  const { comments, hasMore, loadMore, error } = useOwnProfileFeed(tab, sortType, profileAddress);
  return (
    <>
      {error?.message && comments.length === 0 && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <ModernUserFeed comments={comments} hasMore={hasMore} loadMore={loadMore} loadingText={t('loading')} stateKey={`profile|${tab}|${sortType}`} />
    </>
  );
};

const VotedList = ({ vote, sortType }: { vote: 1 | -1; sortType: SortType }) => {
  const [count, setCount] = useState(PAGE_SIZE);
  const order = getAccountHistoryOrder(sortType);
  const { accountVotes } = useAccountVotes({ vote, order, page: 0, pageSize: count });
  // One vote past the shown ones says whether there are more.
  const { accountVotes: nextVotes } = useAccountVotes({ vote, order, page: count, pageSize: 1 });
  const cids = useMemo(() => accountVotes.map((accountVote) => accountVote.commentCid).filter((cid): cid is string => Boolean(cid)), [accountVotes]);
  return <ModernCidList cids={cids} hasMore={nextVotes.length > 0} onLoadMore={() => setCount(count + PAGE_SIZE)} />;
};

const HiddenList = () => {
  const blockedCids = useAccount()?.blockedCids;
  const [count, setCount] = useState(PAGE_SIZE);
  const allCids = useMemo(() => Object.keys(blockedCids ?? {}), [blockedCids]);
  return <ModernCidList cids={allCids.slice(0, count)} hasMore={allCids.length > count} onLoadMore={() => setCount(count + PAGE_SIZE)} />;
};

const SavedList = ({ savedCids }: { savedCids: string[] }) => {
  // Kept as the page opened, so unsaving a comment here does not pull it out from under the reader.
  const [initialCids] = useState(() => [...savedCids]);
  const [count, setCount] = useState(PAGE_SIZE);
  return <ModernCidList cids={initialCids.slice(0, count)} hasMore={initialCids.length > count} onLoadMore={() => setCount(count + PAGE_SIZE)} />;
};

/** Says the address has no profile, and that its author's history shows when they are opened from their comments. */
const NoProfile = ({ address }: { address: string }) => {
  const { t } = useTranslation();
  return (
    <div className={styles.noProfile} role='status'>
      <p className={styles.noProfileTitle}>
        <span className={modernStyles.sentenceCase}>{t('no_profile_yet')}</span>
      </p>
      <p>{t('no_profile_yet_info')}</p>
      <p className={styles.noProfileAddress}>{address}</p>
    </div>
  );
};

/** Another author's posts and replies: their profile's posts, or their history from the comment they were opened from. */
const AuthorCommentsList = ({
  address,
  tab,
  profileStatus,
  profileResolution,
}: {
  address: string;
  tab: AuthorFeedTab;
  profileStatus: ProfileStatus;
  profileResolution: AuthorProfileResolution;
}) => {
  const { t } = useTranslation();
  const { source, comments, hasMore, loadMore, error, shouldShowError, isMissingProfile } = useAuthorFeed(tab, profileStatus, profileResolution);
  // The history can hold places for comments that have not loaded.
  const loadedComments = useMemo(() => comments.filter((comment): comment is Comment => Boolean(comment)), [comments]);
  if (isMissingProfile) return <NoProfile address={address} />;
  return (
    <>
      {shouldShowError && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      <ModernUserFeed
        comments={loadedComments}
        hasMore={hasMore}
        loadMore={loadMore}
        loadingText={tab === 'comments' ? t('downloading_comments') : t('downloading_posts')}
        stateKey={`${address}|${source}|${tab}`}
      />
    </>
  );
};

/** Creating the account's profile on the community host again, after it failed at sign-up, and why it failed. */
const CreateProfileNotice = () => {
  const { t } = useTranslation();
  const { canCreate, state, create } = useForgeProfile();
  return (
    <>
      {canCreate && (
        <div className={styles.notice} role='note'>
          <InfoIcon size={18} />
          <p className={styles.noticeText}>{t('create_profile_notice')}</p>
          <button type='button' className={`${modernStyles.primaryButton} ${styles.noticeAction}`} disabled={state.status === 'creating'} onClick={create}>
            <span className={modernStyles.sentenceCase}>{state.status === 'creating' ? t('loading') : t('create_profile')}</span>
          </button>
        </div>
      )}
      {state.status === 'failed' && (
        <div className={styles.error} role='alert'>
          {t('create_profile_failed', { error: state.error })}
        </div>
      )}
    </>
  );
};

const ProfileSettingsLink = ({ profileAddress }: { profileAddress: string }) => {
  const { t } = useTranslation();
  return (
    <Link to={`${getCommunityPath(profileAddress)}/settings`} className={modernStyles.secondaryButton}>
      <span className={modernStyles.sentenceCase}>{t('customize_your_profile')}</span>
    </Link>
  );
};

/**
 * A profile at /u/:authorAddress, laid out as Reddit's user page. The account's own lists its profile's posts with its
 * posts, replies, votes, and saved and hidden comments from this device; another author's lists their profile's posts.
 */
const ModernProfile = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const account = useAccount();
  const profile = useAuthorProfile();
  const { address = '', isOwnProfile, isOtherAuthor, ownProfileAddress, profileStatus } = profile;
  const tab = getProfileTab(location.pathname);
  const [sortType, setSortType] = useState<SortType>('new');

  const userAddress = `u/${getDisplayAddress(profile.shortAddress || getShortDisplayAddress(address))}`;
  const profileTitle = profile.displayName ? `${profile.displayName} (${userAddress})` : userAddress;
  useEffect(() => {
    document.title = `${profileTitle} - Seedit`;
  }, [profileTitle]);

  // Only the account's own profile has private tabs; until the account loads it is not known whose profile this is.
  if (account && !isOwnProfile && PRIVATE_PROFILE_TABS.has(tab)) {
    if (!profile.profileResolution?.address && (profile.profileResolution?.error || profile.profileResolution?.state !== 'succeeded')) {
      return (
        <ModernColumns>
          <ModernUserFeedStatus text={profile.profileResolution?.error?.message || t('loading')} isLoading={!profile.profileResolution?.error} />
        </ModernColumns>
      );
    }
    return <Navigate to={getProfilePath(address)} replace state={location.state} />;
  }

  const tabs = (isOwnProfile ? OWN_PROFILE_TABS : PROFILE_TABS).map((name) => ({
    path: getProfilePath(address, name),
    label: name === 'submitted' ? t('posts') : t(name),
    isActive: name === tab,
  }));
  const isSortable = isOwnProfile && tab !== 'hidden' && tab !== 'saved';

  let list: ReactNode;
  if (!account) list = <ModernUserFeedStatus text={t('loading')} isLoading />;
  else if (!isOwnProfile)
    list = <AuthorCommentsList address={address} tab={tab as AuthorFeedTab} profileStatus={profileStatus} profileResolution={profile.profileResolution} />;
  else if (tab === 'upvoted' || tab === 'downvoted') list = <VotedList key={`${tab}|${sortType}`} vote={tab === 'upvoted' ? 1 : -1} sortType={sortType} />;
  else if (tab === 'hidden') list = <HiddenList />;
  else if (tab === 'saved') list = <SavedList savedCids={account.savedComments ?? []} />;
  else list = <AccountCommentsList tab={tab} sortType={sortType} profileAddress={ownProfileAddress} />;

  const stats = {
    karma: profile.postKarma + profile.commentKarma,
    karmaByCommunity: profile.karmaByCommunity,
    contributions: profile.contributions,
    accountAgeTimestamp: profile.oldestCommentTimestamp,
  };
  const authorActions = isOtherAuthor && (
    <>
      {DmEntry && (
        <DmEntry profile={profile}>
          {(start) => (
            <button type='button' className={`${modernStyles.secondaryButton} ${styles.message}`} onClick={start}>
              <span className={modernStyles.sentenceCase}>{t('dm_message')}</span>
            </button>
          )}
        </DmEntry>
      )}
      <ModernBlockButton blocked={Boolean(profile.blocked)} onToggle={profile.blocked ? profile.unblock : profile.block} />
    </>
  );

  const rail = (
    <>
      <ModernProfileCard
        address={address}
        displayName={profile.displayName || userAddress}
        description={profile.description}
        bannerUrl={profile.bannerUrl}
        actions={authorActions}
        {...stats}
      />
      {ownProfileAddress && <ModernProfileSettings profileAddress={ownProfileAddress} avatarUrl={profile.avatarUrl} />}
      <ModernModeratorOf communityAddresses={profile.moderatedCommunities} />
    </>
  );

  return (
    <ModernColumns rail={rail}>
      {profile.localAccountId && <LocalAccountNotice key={profile.localAccountId} accountId={profile.localAccountId} profile modern />}
      {profile.canCreateProfile && <CreateProfileNotice />}
      {profile.canCreateLocalProfile && (
        <div className={styles.toolbar}>
          <LocalProfileAction rotate={profile.profileStatus === 'found'} className={modernStyles.secondaryButton} />
        </div>
      )}
      <ModernUserHeader address={address} shortAddress={profile.shortAddress} displayName={profile.displayName} avatarUrl={profile.avatarUrl}>
        <ModernProfileStats {...stats} />
        <div className={styles.headerActions}>
          <ModernProfileShareButton address={address} />
          {ownProfileAddress && <ProfileSettingsLink profileAddress={ownProfileAddress} />}
          {authorActions}
        </div>
      </ModernUserHeader>
      <ModernUserTabs tabs={tabs} label={profileTitle} linkState={location.state} />
      {(ownProfileAddress || isSortable) && (
        <div className={styles.toolbar}>
          {ownProfileAddress && (
            <Link to={`${getCommunityPath(ownProfileAddress)}/submit`} className={`${modernStyles.secondaryButton} ${styles.createPost}`}>
              <PlusIcon size={18} />
              <span className={modernStyles.sentenceCase}>{t('create_post')}</span>
            </Link>
          )}
          {ownProfileAddress && <ProfilePreferences address={ownProfileAddress} started={profile.localProfileStarted} />}
          {isSortable && <SortSelect sortType={sortType} onChange={setSortType} />}
        </div>
      )}
      {list}
    </ModernColumns>
  );
};

export default ModernProfile;
