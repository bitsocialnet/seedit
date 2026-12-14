import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAccount, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { sortTypes } from '../../constants/sort-types';
import { sortLabels } from '../../constants/sort-labels';
import {
  getAboutLink,
  isAllView,
  isAllAboutView,
  isAuthorView,
  isChangelogView,
  isCreateCommunityView,
  isGoldView,
  isHomeAboutView,
  isHomeView,
  isInboxView,
  isModQueueView,
  isModView,
  MOD_QUEUE_PATH,
  isPendingPostView,
  isPostPageView,
  isProfileView,
  isSettingsView,
  isSubmitView,
  isCommunityView,
  isCommunitySettingsView,
  isCommunitySubmitView,
  isCommunitiesView,
  isCommunitiesSubscriberView,
  isCommunitiesModeratorView,
  isCommunitiesAdminView,
  isCommunitiesDirectoryAboutView,
  isCommunitiesDirectoryView,
  isCommunitiesOwnerView,
  isSettingsContentOptionsView,
  isSettingsDebugView,
  isSettingsAdvancedView,
  isSettingsP2pStatsView,
  isCommunityAboutView,
  isDomainView,
  isPostPageAboutView,
  isSearchView,
  isSettingsAccountDataView,
  getProfilePath,
  getProfileTab,
  type ProfileTab,
} from '../../lib/utils/view-utils';
import { getDisplayAddress, getShortDisplayAddress } from '../../lib/utils/address-utils';
import { DIRECTORY_INDEX_PATH, getCommunityPath, getCommunityPostPath, getDirectoryCandidatesPath } from '../../lib/utils/community-route-utils';
import useContentOptionsStore from '../../stores/use-content-options-store';
import useNotFoundStore from '../../stores/use-not-found-store';
import { useIsNsfwCommunity } from '../../hooks/use-is-nsfw-community';
import useTheme from '../../hooks/use-theme';
import useWindowWidth from '../../hooks/use-window-width';
import { getCommunityIdentifier } from '../../hooks/use-community-identifier';
import useOptionalAccountComment from '../../hooks/use-account-comment';
import useResolvedCommunityRoute from '../../hooks/use-resolved-community-route';
import { useIsOwnProfile, useOwnProfileAddress } from '../../hooks/use-author-profile';
import { useRequireSignIn } from '../../hooks/use-sign-in';
import { useDirectoryRegistry } from '../../hooks/use-directory-registry';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import styles from './header.module.css';

const AboutButton = () => {
  const { t } = useTranslation();
  const params = useParams();
  const location = useLocation();
  const { communityAddress: routeCommunityAddress } = useResolvedCommunityRoute();
  const { codes: directoryCodes } = useDirectoryRegistry();
  const aboutLink = routeCommunityAddress
    ? params.commentCid
      ? `${getCommunityPostPath(routeCommunityAddress, params.commentCid)}/about`
      : `${getCommunityPath(routeCommunityAddress)}/about`
    : getAboutLink(location.pathname, params, directoryCodes);
  const isInHomeAboutView = isHomeAboutView(location.pathname);
  const isInPostPageAboutView = isPostPageAboutView(location.pathname, params);
  const isInCommunityAboutView = isCommunityAboutView(location.pathname, params);
  const isInCommunitiesDirectoryAboutView = isCommunitiesDirectoryAboutView(location.pathname);

  return (
    <li
      className={`${styles.about} ${
        isInHomeAboutView || isInCommunityAboutView || isInPostPageAboutView || isInCommunitiesDirectoryAboutView ? styles.selected : styles.choice
      }`}
    >
      <Link to={aboutLink}>{t('about')}</Link>
    </li>
  );
};

const CommentsButton = () => {
  const { t } = useTranslation();
  const params = useParams();
  const location = useLocation();
  const isInPostPageView = isPostPageView(location.pathname, params);
  const isInPendingPostView = isPendingPostView(location.pathname, params);
  const isInHomeAboutView = isHomeAboutView(location.pathname);
  const isInPostPageAboutView = isPostPageAboutView(location.pathname, params);
  const { communityAddress } = useResolvedCommunityRoute();

  return (
    <li className={(isInPostPageView || isInPendingPostView) && !isInHomeAboutView && !isInPostPageAboutView ? styles.selected : styles.choice}>
      <Link
        to={communityAddress && params.commentCid ? getCommunityPostPath(communityAddress, params.commentCid) : '/'}
        onClick={(e) => isInPendingPostView && e.preventDefault()}
      >
        {t('comments')}
      </Link>
    </li>
  );
};

const SortItems = () => {
  const { t } = useTranslation();
  const params = useParams();
  const location = useLocation();
  const isInHomeAboutView = isHomeAboutView(location.pathname);
  const isInPostPageAboutView = isPostPageAboutView(location.pathname, params);
  const isInCommunityAboutView = isCommunityAboutView(location.pathname, params);
  const isInAllView = isAllView(location.pathname);
  const isInModView = isModView(location.pathname);
  const isInDomainView = isDomainView(location.pathname);
  const isInCommunityView = isCommunityView(location.pathname, params);
  const { communityAddress } = useResolvedCommunityRoute();
  const isInModQueueView = isModQueueView(location.pathname);
  // Derive selection directly from route instead of syncing via an effect
  const selectedSortType = isInHomeAboutView || isInCommunityAboutView || isInPostPageAboutView || isInModQueueView ? '' : params.sortType || 'hot';

  const sortItems = sortTypes.map((sortType, index) => {
    let sortLink = isInCommunityView
      ? `${communityAddress ? getCommunityPath(communityAddress) : ''}/${sortType}`
      : isInAllView
        ? `/s/all/${sortType}`
        : isInModView
          ? `/s/mod/${sortType}`
          : isInDomainView
            ? `/domain/${params.domain}/${sortType}`
            : sortType;
    return (
      <li key={sortType} className={selectedSortType === sortType ? styles.selected : styles.choice}>
        <Link to={sortLink}>{t(sortLabels[index])}</Link>
      </li>
    );
  });

  return (
    <>
      {sortItems}
      {isInModView && (
        <li className={isInModQueueView ? styles.selected : styles.choice}>
          <Link to={MOD_QUEUE_PATH}>{t('pending_approval')}</Link>
        </li>
      )}
    </>
  );
};

// old Reddit's order; the account's own profile adds the tabs only this device knows
const OWN_PROFILE_HEADER_TABS: ProfileTab[] = ['overview', 'comments', 'submitted', 'upvoted', 'downvoted', 'hidden', 'saved'];
const PROFILE_HEADER_TABS: ProfileTab[] = ['overview', 'comments', 'submitted'];

const AuthorHeaderTabs = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const { authorAddress } = useParams();
  const ownProfileAddress = useOwnProfileAddress();
  const isOwnProfile = useIsOwnProfile(authorAddress);
  // /profile only leads to the account's own profile
  const address = authorAddress || ownProfileAddress || '';
  const selectedTab = getProfileTab(location.pathname);

  return (isOwnProfile || !authorAddress ? OWN_PROFILE_HEADER_TABS : PROFILE_HEADER_TABS).map((tab) => (
    <li key={tab} className={selectedTab === tab ? styles.selected : styles.choice}>
      {/* the state keeps the comment another author's history starts from */}
      <Link to={getProfilePath(address, tab)} state={location.state}>
        {t(tab)}
      </Link>
    </li>
  ));
};

const InboxHeaderTabs = () => {
  const { t } = useTranslation();

  return (
    <>
      <li className={styles.selected}>
        <Link to={'/inbox'}>{t('inbox')}</Link>
      </li>
      {/* TODO: add tabs for messaging when available in the API */}
    </>
  );
};

const CommunitiesHeaderTabs = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const isInCommunitiesSubscriberView = isCommunitiesSubscriberView(location.pathname);
  const isInCommunitiesModeratorView = isCommunitiesModeratorView(location.pathname);
  const isInCommunitiesAdminView = isCommunitiesAdminView(location.pathname);
  const isInCommunitiesOwnerView = isCommunitiesOwnerView(location.pathname);
  const isInCommunitiesDirectoryView = isCommunitiesDirectoryView(location.pathname);
  const isInCommunitiesDirectoryAboutView = isCommunitiesDirectoryAboutView(location.pathname);
  const isInCommunitiesView =
    isCommunitiesView(location.pathname) &&
    !isInCommunitiesSubscriberView &&
    !isInCommunitiesModeratorView &&
    !isInCommunitiesAdminView &&
    !isInCommunitiesOwnerView &&
    !isInCommunitiesDirectoryView;

  return (
    <>
      <li className={`${isInCommunitiesDirectoryView && !isInCommunitiesDirectoryAboutView ? styles.selected : styles.choice}`}>
        <Link to={DIRECTORY_INDEX_PATH}>{t('directories')}</Link>
      </li>
      <li
        className={
          isInCommunitiesSubscriberView || isInCommunitiesModeratorView || isInCommunitiesAdminView || isInCommunitiesOwnerView || isInCommunitiesView
            ? styles.selected
            : styles.choice
        }
      >
        <Link to={'/communities'}>{t('my_communities')}</Link>
      </li>
    </>
  );
};

const SettingsHeaderTabs = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const isInSettingsAdvancedView = isSettingsAdvancedView(location.pathname);
  const isInSettingsP2pStatsView = isSettingsP2pStatsView(location.pathname);
  const isInSettingsContentOptionsView = isSettingsContentOptionsView(location.pathname);
  const isInSettingsDebugView = isSettingsDebugView(location.pathname);
  const isInSettingsAccountDataView = isSettingsAccountDataView(location.pathname);

  return (
    <>
      <li
        className={
          isInSettingsAdvancedView || isInSettingsP2pStatsView || isInSettingsContentOptionsView || isInSettingsDebugView || isInSettingsAccountDataView
            ? styles.choice
            : styles.selected
        }
      >
        <Link to={'/settings'}>{t('general')}</Link>
      </li>
      <li className={isInSettingsContentOptionsView ? styles.selected : styles.choice}>
        <Link to={'/settings/content-options'}>{t('content_options')}</Link>
      </li>
      <li className={isInSettingsAdvancedView ? styles.selected : styles.choice}>
        <Link to={'/settings/advanced'}>{t('advanced')}</Link>
      </li>
      <li className={isInSettingsP2pStatsView ? styles.selected : styles.choice}>
        <Link to={'/settings/p2p-stats'}>{t('p2p_stats')}</Link>
      </li>
      {import.meta.env.DEV && (
        <li className={isInSettingsDebugView ? styles.selected : styles.choice}>
          <Link to={'/settings/debug'}>{t('debug')}</Link>
        </li>
      )}
    </>
  );
};

const HeaderTabs = () => {
  const params = useParams();
  const location = useLocation();
  const isInAllView = isAllView(location.pathname);
  const isInAuthorView = isAuthorView(location.pathname);
  const isInDomainView = isDomainView(location.pathname);
  const isInHomeAboutView = isHomeAboutView(location.pathname);
  const isInPostPageAboutView = isPostPageAboutView(location.pathname, params);
  const isInHomeView = isHomeView(location.pathname);
  const isInInboxView = isInboxView(location.pathname);
  const isInModView = isModView(location.pathname);
  const isInPendingPostView = isPendingPostView(location.pathname, params);
  const isInPostPageView = isPostPageView(location.pathname, params);
  const isInProfileView = isProfileView(location.pathname);
  const isInCommunityView = isCommunityView(location.pathname, params);
  const isInCommunitySettingsView = isCommunitySettingsView(location.pathname, params);
  const isInCommunitySubmitView = isCommunitySubmitView(location.pathname, params);
  const isInCommunitiesView = isCommunitiesView(location.pathname);
  const isInCreateCommunityView = isCreateCommunityView(location.pathname);
  const isInSettingsView = isSettingsView(location.pathname);
  const isInSettingsContentOptionsView = isSettingsContentOptionsView(location.pathname);
  const isInSettingsAdvancedView = isSettingsAdvancedView(location.pathname);

  if (isInPostPageView || isInPendingPostView) {
    return <CommentsButton />;
  } else if (
    isInHomeView ||
    isInHomeAboutView ||
    isInPostPageAboutView ||
    (isInCommunityView && !isInCommunitySubmitView && !isInCommunitySettingsView) ||
    isInAllView ||
    isInModView ||
    isInDomainView
  ) {
    return <SortItems />;
  } else if (isInProfileView || isInAuthorView) {
    return <AuthorHeaderTabs />;
  } else if (isInInboxView) {
    return <InboxHeaderTabs />;
  } else if (isInCommunitiesView && !isInCreateCommunityView) {
    return <CommunitiesHeaderTabs />;
  } else if (isInSettingsView || isInSettingsAdvancedView || isInSettingsContentOptionsView) {
    return <SettingsHeaderTabs />;
  }
  return null;
};

const HeaderTitle = ({ title, pendingPostCommunityAddress }: { title: string; pendingPostCommunityAddress?: string }) => {
  const account = useAccount();
  const { t } = useTranslation();
  const params = useParams();
  const location = useLocation();
  const isInAllView = isAllView(location.pathname);
  const isInAuthorView = isAuthorView(location.pathname);
  const isInChangelogView = isChangelogView(location.pathname);
  const isInDomainView = isDomainView(location.pathname);
  const isInSearchView = isSearchView(location.pathname);
  const isInGoldView = isGoldView(location.pathname);
  const isInInboxView = isInboxView(location.pathname);
  const isInModView = isModView(location.pathname);
  const isInPendingPostView = isPendingPostView(location.pathname, params);
  const isInPostPageView = isPostPageView(location.pathname, params);
  const isInProfileView = isProfileView(location.pathname);
  const isInSettingsView = isSettingsView(location.pathname);
  const isInSettingsContentOptionsView = isSettingsContentOptionsView(location.pathname);
  const isInSettingsAdvancedView = isSettingsAdvancedView(location.pathname);
  const isInSubmitView = isSubmitView(location.pathname);
  const isInCommunityView = isCommunityView(location.pathname, params);
  const isInCommunitySubmitView = isCommunitySubmitView(location.pathname, params);
  const isInCommunitySettingsView = isCommunitySettingsView(location.pathname, params);
  const isInCommunitiesView = isCommunitiesView(location.pathname);
  const isInCreateCommunityView = isCreateCommunityView(location.pathname);
  const isInNotFoundView = useNotFoundStore((state) => state.isNotFound);

  const { communityAddress } = useResolvedCommunityRoute();
  const titleCommunityAddress = isInPendingPostView ? pendingPostCommunityAddress : communityAddress;

  const { hideNsfwCommunities } = useContentOptionsStore();
  const isHiddenNsfwCommunity = useIsNsfwCommunity(communityAddress || '') && hideNsfwCommunities;

  const communityTitle = (
    <Link to={titleCommunityAddress ? getCommunityPath(titleCommunityAddress) : '/'}>
      {title || (communityAddress && getShortDisplayAddress(communityAddress)) || (pendingPostCommunityAddress && getShortDisplayAddress(pendingPostCommunityAddress))}
    </Link>
  );
  const domainTitle = <Link to={`/domain/${params.domain}`}>{params.domain}</Link>;
  const submitTitle = <span className={styles.submitTitle}>{t('submit')}</span>;
  const profileTitle = <Link to='/profile'>{getDisplayAddress(account?.author?.shortAddress || '')}</Link>;
  const authorTitle = params.authorAddress ? (
    <Link to={getProfilePath(params.authorAddress)} state={location.state}>
      {getShortDisplayAddress(params.authorAddress)}
    </Link>
  ) : null;

  if (isHiddenNsfwCommunity) {
    return <span>{t('over_18')}</span>;
  } else if (isInCommunitySubmitView) {
    return (
      <>
        {communityTitle}: {submitTitle}
      </>
    );
  } else if (isInCommunitySettingsView) {
    return (
      <>
        {communityTitle}: <span className={styles.lowercase}>{t('community_settings')}</span>
      </>
    );
  } else if (isInSubmitView) {
    return submitTitle;
  } else if (isInSettingsView || isInSettingsAdvancedView || isInSettingsContentOptionsView) {
    return t('preferences');
  } else if (isInProfileView && !isInPendingPostView) {
    return profileTitle;
  } else if (isInPostPageView || isInPendingPostView || (isInCommunityView && !isInCommunitySettingsView)) {
    return communityTitle;
  } else if (isInAuthorView) {
    return authorTitle;
  } else if (isInInboxView) {
    return t('messages');
  } else if (isInCreateCommunityView) {
    return <span className={styles.lowercase}>{t('create_community')}</span>;
  } else if (isInCommunitiesView) {
    return t('communities');
  } else if (isInGoldView) {
    return <span className={`${styles.lowercase} ${styles.goldTitle}`}>seedit gold</span>;
  } else if (isInChangelogView) {
    return <span className={styles.lowercase}>changelog</span>;
  } else if (isInNotFoundView) {
    return <span className={styles.lowercase}>{t('page_not_found')}</span>;
  } else if (isInAllView) {
    return t('all');
  } else if (isInModView) {
    return <span className={styles.lowercase}>{t('communities_you_moderate')}</span>;
  } else if (isInDomainView) {
    return domainTitle;
  } else if (isInSearchView) {
    return <span className={styles.lowercase}>{t('search_results')}</span>;
  }
  return null;
};

const Header = () => {
  const { t } = useTranslation();
  const [theme] = useTheme();
  const location = useLocation();
  const params = useParams();
  const { communityAddress, directoryCode } = useResolvedCommunityRoute();
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress), onlyIfCached: true } : undefined);
  const { title } = community || {};

  const accountComment = useOptionalAccountComment(params?.accountCommentIndex);
  const pendingPostCommunityAddress = getCommentCommunityAddress(accountComment);
  const requireSignIn = useRequireSignIn();

  const isMobile = useWindowWidth() < 640;
  const isInAllAboutView = isAllAboutView(location.pathname);
  const isInAllView = isAllView(location.pathname);
  const isInAuthorView = isAuthorView(location.pathname);
  const isInDomainView = isDomainView(location.pathname);
  const isInSearchView = isSearchView(location.pathname);
  const isInHomeView = isHomeView(location.pathname);
  const isInHomeAboutView = isHomeAboutView(location.pathname);
  const isInInboxView = isInboxView(location.pathname);
  const isInModView = isModView(location.pathname);
  const isInPostPageView = isPostPageView(location.pathname, params);
  const isInPostPageAboutView = isPostPageAboutView(location.pathname, params);
  const isInPendingPostView = isPendingPostView(location.pathname, params);
  const isInProfileView = isProfileView(location.pathname);
  const isInSettingsView = isSettingsView(location.pathname);
  const isInCommunityView = isCommunityView(location.pathname, params);
  const isInCommunityAboutView = isCommunityAboutView(location.pathname, params);
  const isInSubmitView = isSubmitView(location.pathname);
  const isInCommunitySubmitView = isCommunitySubmitView(location.pathname, params);
  const isInCommunitySettingsView = isCommunitySettingsView(location.pathname, params);
  const isInCommunitiesDirectoryView = isCommunitiesDirectoryView(location.pathname);
  const isInNotFoundView = useNotFoundStore((state) => state.isNotFound);

  const hasFewTabs = isInPostPageView || isInSubmitView || isInCommunitySubmitView || isInCommunitySettingsView || isInSettingsView || isInInboxView || isInSettingsView;
  const hasStickyHeader =
    isInHomeView ||
    // unknown directory codes render not found in the pages layout, which has no fixed sticky header to clear
    (isInNotFoundView && !isInCommunitiesDirectoryView) ||
    (isInCommunityView &&
      !isInCommunitySubmitView &&
      !isInCommunitySettingsView &&
      !isInPostPageView &&
      !isInHomeAboutView &&
      !isInCommunityAboutView &&
      !isInPostPageAboutView) ||
    (isInProfileView && !isInHomeAboutView) ||
    (isInAllView && !isInAllAboutView) ||
    (isInModView && !isInHomeAboutView) ||
    (isInDomainView && !isInHomeAboutView) ||
    (isInSearchView && !isInHomeAboutView) ||
    (isInAuthorView && !isInHomeAboutView);

  const { hideNsfwCommunities } = useContentOptionsStore();
  const isHiddenNsfwCommunity = useIsNsfwCommunity(communityAddress || '') && hideNsfwCommunities;

  const mobileSubmitButtonRoute =
    isInHomeView || isInHomeAboutView || isInAllView || isInModView || isInDomainView
      ? '/submit'
      : isInPendingPostView
        ? pendingPostCommunityAddress
          ? `${getCommunityPath(pendingPostCommunityAddress)}/submit`
          : '/submit'
        : communityAddress
          ? `${getCommunityPath(communityAddress)}/submit`
          : '/submit';

  return (
    <div className={styles.header}>
      <div
        className={`${styles.container} ${hasFewTabs && styles.reducedHeight} ${
          isInSubmitView && isInCommunitySubmitView && !isInCommunityView && isMobile && styles.reduceSubmitPageHeight
        } ${hasStickyHeader && styles.increasedHeight}`}
      >
        <div className={styles.logoContainer}>
          <Link to='/' className={styles.logoLink}>
            {/* Intrinsic sizes reserve the logo's space before the images load, so the header does not grow. */}
            <img className={styles.logo} src='assets/sprout/sprout.png' width={61} height={100} alt='' />
            <img src={`assets/sprout/seedit-text-${theme === 'dark' ? 'dark' : 'light'}.svg`} className={styles.logoText} width={1028} height={320} alt='' />
          </Link>
        </div>
        {!isInHomeView && !isInHomeAboutView && !isInModView && !isInAllView && (
          <span className={`${styles.pageName} ${styles.soloPageName}`}>
            <HeaderTitle title={title} pendingPostCommunityAddress={pendingPostCommunityAddress} />
          </span>
        )}
        {(isInModView || isInAllView) && (
          <div className={`${styles.pageName} ${styles.allOrModPageName}`}>
            <HeaderTitle title={title} pendingPostCommunityAddress={pendingPostCommunityAddress} />
          </div>
        )}
        {!isMobile && !isHiddenNsfwCommunity && (
          <ul className={styles.tabMenu}>
            <HeaderTabs />
            {(isInHomeView || isInHomeAboutView) && <AboutButton />}
          </ul>
        )}
      </div>
      {isMobile && directoryCode && communityAddress && isInCommunityView && !isInPostPageView && !isInCommunitySubmitView && !isInCommunitySettingsView && (
        <div className={styles.mobileDirectoryDisclosure}>
          {t('directory_route_currently_recommends', { directoryCode })} <Link to={getCommunityPath(communityAddress)}>{getDisplayAddress(communityAddress)}</Link>
          {' — '}
          <Link to={getDirectoryCandidatesPath(directoryCode)}>{t('directory_see_candidates')}</Link>
        </div>
      )}
      {isMobile && !isInCommunitySubmitView && !isHiddenNsfwCommunity && (
        <ul className={`${styles.tabMenu} ${isInProfileView || isInAuthorView || isInSettingsView || isInModView ? styles.horizontalScroll : ''}`}>
          <HeaderTabs />
          {(isInHomeView || isInHomeAboutView || isInCommunityView || isInPostPageView || isInCommunitiesDirectoryView) && <AboutButton />}
          {!isInSubmitView && !isInSettingsView && !isInCommunitiesDirectoryView && (
            <li>
              <Link
                to={mobileSubmitButtonRoute}
                className={styles.submitButton}
                onClick={(event) => {
                  // signed out, sign-up opens instead
                  if (!requireSignIn()) event.preventDefault();
                }}
              >
                {t('submit')}
              </Link>
            </li>
          )}
        </ul>
      )}
    </div>
  );
};

export default Header;
