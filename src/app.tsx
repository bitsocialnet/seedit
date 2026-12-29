import './lib/provider-client';
import { watchDmLogout } from './lib/dm-session';
import { resumeDmErasures } from './lib/utils/starter-account-persistence';
import { recordReportError } from './lib/bug-report';
import { ComponentType, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { preloadModule } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { initializeNotificationSystem } from './lib/push';
import useTheme from './hooks/use-theme';
import { useAutoSubscribe } from './hooks/use-auto-subscribe';
import { useBrowserPureP2PAccountUpgrade } from './hooks/use-browser-pure-p2p-account-upgrade';
import useCanonicalCommunityRoute from './hooks/use-canonical-community-route';
import All from './views/all';
import Domain from './views/domain';
import Home from './views/home';
import NotFound from './views/not-found';
import ProfileRedirect from './views/profile-redirect';
import PostPage from './views/post';
import Profile from './views/profile';
import CommunityView from './views/community';
import ModernAll from './views/modern-all';
import ModernCommunity from './views/modern-community';
import ModernHome from './views/modern-home';
import ModernPost from './views/modern-post';
import AccountBar from './components/account-bar/';
import ChallengeModal from './components/challenge-modal';
import ErrorDisplay from './components/error-display';
import Header from './components/header';
import LoadingEllipsis from './components/loading-ellipsis';
import ModernLayout, { ModernPageSkeleton, modernStyles } from './components/modern-layout';
import { preloadMarkdown } from './components/markdown';
import NotificationHandler from './components/notification-handler';
import Prefetcher from './components/prefetcher';
import SiteFooter from './components/site-footer';
import SignInModal from './components/sign-in-modal';
import DirectorySubscriptionReconciler from './components/directory-subscription-reconciler';
import ExactCommunityActionRoute from './components/exact-community-action-route';
import StickyHeader from './components/sticky-header';
import TopBar from './components/topbar';
import ValidFeedRoute from './components/valid-feed-route';
import { DIRECTORY_INDEX_PATH } from './lib/utils/community-route-utils';
import { isHomeView, MOD_QUEUE_PATH } from './lib/utils/view-utils';
import useChallengesStore from './stores/use-challenges-store';
import useUiModeStore from './stores/use-ui-mode-store';
import styles from './app.module.css';

initializeNotificationSystem();

// Renders nothing and only keeps blocked directories' blocks current, so it loads after the first render.
const DirectoryBlockReconciler = lazy(() => import('./components/directory-block-reconciler'));
// Keep the build flag at the import so a normal release drops this chunk.
// React Compiler can still optimize App when the import lives outside it.
const loadDmRuntime = import.meta.env.VITE_EXPERIMENTAL_NATIVE_DMS === 'true' ? () => import('./stores/dm-runtime') : undefined;
// Renders nothing and only follows directory votes, so it loads after the first render and a failed
// download must not take the app down.
const DirectoryVoteKeeper = lazy(() =>
  import('./components/directory-vote-keeper').catch((error: unknown) => {
    console.warn('Failed to load the directory vote keeper', error);
    return { default: () => null };
  }),
);
const LazyViewLoading = () => {
  const { t } = useTranslation();
  return (
    <div className={styles.lazyRouteLoading}>
      <LoadingEllipsis string={t('loading')} />
    </div>
  );
};

// Each lazy view gets its own boundary. One around a layout's outlet would also catch eager views
// that suspend (on translations, for example) and commit the layout with an empty page first.
const lazyView = (load: () => Promise<{ default: ComponentType }>, fallback: ReactNode = <LazyViewLoading />) => {
  const View = lazy(load);
  return () => (
    <Suspense fallback={fallback}>
      <View />
    </Suspense>
  );
};

// the changelog inlines the whole CHANGELOG.md, so it loads as its own chunk instead of weighing down first paint
const Changelog = lazyView(() => import('./views/changelog'));
// Views that visitors rarely land on first load on demand, keeping them out of the JavaScript
// that must download before the first render. Feed and post views stay eager.
const AboutView = lazyView(() => import('./views/about'));
const Moderators = lazyView(() => import('./views/moderators'));
const DirectoryAboutView = lazyView(() => import('./views/about').then((module) => ({ default: module.DirectoryAbout })));
const Gold = lazyView(() => import('./views/gold'));
const Inbox = lazyView(() => import('./views/inbox'));
const Mod = lazyView(() => import('./views/mod'));
const ModQueue = lazyView(() => import('./views/mod-queue'));
const Search = lazyView(() => import('./views/search'));
const Settings = lazyView(() => import('./views/settings'));
// React caches a failed lazy import across visits. Offer a refresh without interrupting queued challenges.
const SearchLoadError = ({ error }: { error: unknown }) => {
  const { t } = useTranslation();
  const hasChallenges = useChallengesStore((state) => state.challenges.length > 0);
  return (
    <div className={styles.lazyRouteLoading} role='alert'>
      <ErrorDisplay error={error} />
      <button type='button' className={modernStyles.secondaryButton} disabled={hasChallenges} onClick={() => window.location.reload()}>
        {t('refresh_to_update')}
      </button>
    </div>
  );
};

// Modern pages show a skeleton of their heading and sections while their code loads.
const ModernSearch = lazyView(
  () => import('./views/modern-search').catch((error: unknown) => ({ default: () => <SearchLoadError error={error} /> })),
  <ModernPageSkeleton />,
);
const ModernProfile = lazyView(() => import('./views/modern-profile'), <ModernPageSkeleton />);
const ModernCommunities = lazyView(() => import('./views/modern-communities'), <ModernPageSkeleton tabs={5} />);
const ModernInbox = lazyView(() => import('./views/modern-inbox'), <ModernPageSkeleton tabs={4} />);
const ModernSubmit = lazyView(() => import('./views/modern-submit'), <ModernPageSkeleton />);
const ModernSettings = lazyView(() => import('./views/modern-settings'), <ModernPageSkeleton tabs={4} />);
const AccountDataEditor = lazyView(() => import('./views/account-data-editor'));
const ModernAccountDataEditor = lazyView(() => import('./views/modern-account-data-editor'), <ModernPageSkeleton />);
const CommunityDataEditor = lazyView(() => import('./views/community-data-editor'));
const SubmitPage = lazyView(() => import('./views/submit'));
const CommunitySettings = lazyView(() => import('./views/community-settings'));
const ModernCommunitySettings = lazyView(() => import('./views/modern-community-settings'), <ModernPageSkeleton />);
const ModernCommunityDataEditor = lazyView(() => import('./views/modern-community-data-editor'), <ModernPageSkeleton />);
const ModernDirectories = lazyView(() => import('./views/modern-directories'), <ModernPageSkeleton />);
const ModernStarterSubscriptions = lazyView(() => import('./views/modern-starter-subscriptions'), <ModernPageSkeleton />);
const ModernMod = lazyView(() => import('./views/modern-mod'), <ModernPageSkeleton />);
const ModernModQueue = lazyView(() => import('./views/modern-mod-queue'), <ModernPageSkeleton />);
const ModernDomain = lazyView(() => import('./views/modern-domain'), <ModernPageSkeleton />);
const ModernAbout = lazyView(() => import('./views/modern-about'), <ModernPageSkeleton />);
const ModernChangelog = lazyView(() => import('./views/modern-changelog'), <ModernPageSkeleton />);
const ModernGold = lazyView(() => import('./views/modern-gold'), <ModernPageSkeleton />);
const ModernNotFound = lazyView(() => import('./views/modern-not-found'), <ModernPageSkeleton />);
const Communities = lazyView(() => import('./views/communities'));
const StarterSubscriptions = lazyView(() => import('./views/starter-subscriptions'));

const LegacyDirectoryRouteRedirect = () => {
  const location = useLocation();
  const { directoryCode } = useParams();
  const pathname = directoryCode ? `${DIRECTORY_INDEX_PATH}/${encodeURIComponent(directoryCode)}` : DIRECTORY_INDEX_PATH;

  return <Navigate to={{ pathname, search: location.search, hash: location.hash }} replace />;
};

const App = ({ accountModules }: { accountModules?: Promise<string[]> }) => {
  useAutoSubscribe();
  useBrowserPureP2PAccountUpgrade();
  useCanonicalCommunityRoute();
  useEffect(() => {
    let stop = watchDmLogout();
    const cleanup = resumeDmErasures();
    if (!loadDmRuntime) return stop;
    let disposed = false;
    void cleanup.then(loadDmRuntime).then(
      ({ watchDmRuntime }) => {
        if (disposed) return;
        const detach = watchDmRuntime();
        if (detach) {
          stop();
          stop = detach;
        }
      },
      // Keep the logout guard if an optional chunk is unavailable. The
      // private tab offers a reload without taking down the public inbox.
      (error: unknown) => recordReportError('app', error),
    );
    return () => {
      disposed = true;
      stop();
    };
  }, []);
  // The modern interface replaces the routes it has built; every other route keeps the old interface for now.
  const isModern = useUiModeStore((state) => state.uiMode) === 'modern';
  const { pathname } = useLocation();
  const onModernHome = isModern && isHomeView(pathname);

  useEffect(() => {
    // Modern home renders plain previews and warms Markdown once the account is available.
    // Post links and other landing views need the renderer as soon as content arrives.
    if (!onModernHome || !accountModules) {
      preloadMarkdown();
      return;
    }
    let cancelled = false;
    void accountModules.then((urls) => {
      if (cancelled) return;
      if (!urls.length) return preloadMarkdown();
      for (const url of urls) preloadModule(url, { as: 'script', crossOrigin: 'anonymous' });
    });
    return () => {
      cancelled = true;
    };
  }, [onModernHome, accountModules]);

  const globalLayout = (
    <>
      {!isModern && <ChallengeModal />}
      <NotificationHandler />
      <Prefetcher />
      <DirectorySubscriptionReconciler />
      <Suspense fallback={null}>
        <DirectoryBlockReconciler />
      </Suspense>
      <Suspense fallback={null}>
        <DirectoryVoteKeeper />
      </Suspense>
      <Outlet />
    </>
  );

  const modernLayout = (
    <ModernLayout>
      <ChallengeModal modern />
      <SignInModal variant='modern' />
    </ModernLayout>
  );

  // old.reddit shows the same footer on every page, so both old interface layouts end with it
  const pagesLayout = (
    <>
      <TopBar />
      <AccountBar />
      <Header />
      <Outlet />
      <SiteFooter />
    </>
  );

  const feedLayout = (
    <>
      <StickyHeader />
      <Header />
      <Outlet />
      <SiteFooter />
    </>
  );

  // add theme className to body so it can set the correct body background in index.css
  const [theme] = useTheme();
  useEffect(() => {
    document.body.classList.forEach((className) => document.body.classList.remove(className));
    document.body.classList.add(theme);
  }, [theme]);

  return (
    <div className={`${styles.app} ${theme}`}>
      <div className='asset-preloader'>
        <div className='asset-preloader-seedit-text-light'></div>
        <div className='asset-preloader-seedit-text-dark'></div>
        <div className='asset-preloader-delete-button-hover'></div>
        <div className='asset-preloader-close-x-button-large-hover'></div>
        <div className='asset-preloader-play-button-hover'></div>
        <div className='asset-preloader-text-button-hover'></div>
        <div className='asset-preloader-button-large-hover-dark'></div>
        <div className='asset-preloader-button-large-hover'></div>
        <div className='asset-preloader-button-large-nub-hover-dark'></div>
        <div className='asset-preloader-button-large-nub-hover'></div>
        <div className='asset-preloader-close-button-hover'></div>
        <div className='asset-preloader-all-feed-subscribe-hover'></div>
        <div className='asset-preloader-arrow-upvoted'></div>
        <div className='asset-preloader-arrow-downvoted'></div>
      </div>

      <Routes>
        <Route element={globalLayout}>
          <Route path='/profile' element={<ProfileRedirect />} />
          <Route path='/profile/submitted' element={<ProfileRedirect />} />
          <Route path='/profile/comments' element={<ProfileRedirect />} />
          <Route path='/profile/upvoted' element={<ProfileRedirect />} />
          <Route path='/profile/downvoted' element={<ProfileRedirect />} />
          <Route path='/profile/hidden' element={<ProfileRedirect />} />
          <Route path='/profile/saved' element={<ProfileRedirect />} />
          <Route path='/u/:authorAddress/comments/:commentCid/:sortType?/:timeFilterName?' element={<ProfileRedirect />} />
          <Route path='/u/:authorAddress/comments/:commentCid/comments/:sortType?/:timeFilterName?' element={<ProfileRedirect />} />
          <Route path='/u/:authorAddress/comments/:commentCid/submitted/:sortType?/:timeFilterName?' element={<ProfileRedirect />} />
          {isModern && (
            <Route element={modernLayout}>
              <Route
                path='/:sortType?/:timeFilterName?'
                element={
                  <ValidFeedRoute>
                    <ModernHome />
                  </ValidFeedRoute>
                }
              />
              <Route
                path='/s/all/:sortType?/:timeFilterName?'
                element={
                  <ValidFeedRoute>
                    <ModernAll />
                  </ValidFeedRoute>
                }
              />
              <Route
                path='/s/:communityAddress/:sortType?/:timeFilterName?'
                element={
                  <ValidFeedRoute>
                    <ModernCommunity />
                  </ValidFeedRoute>
                }
              />
              <Route path='/s/:communityAddress/comments/:commentCid' element={<ModernPost />} />
              <Route path='/comments/:commentCid' element={<ModernPost />} />
              <Route path='/profile/:accountCommentIndex' element={<ModernPost />} />
              <Route path='/submit' element={<ModernSubmit />} />
              <Route path='/settings' element={<ModernSettings />} />
              <Route path='/settings/content-options' element={<ModernSettings />} />
              <Route path='/settings/advanced' element={<ModernSettings />} />
              <Route path='/settings/p2p-stats' element={<ModernSettings />} />
              <Route path='/settings/account-data' element={<ModernAccountDataEditor />} />
              <Route path='/search' element={<ModernSearch />} />
              <Route path='/inbox' element={<ModernInbox />} />
              <Route path='/inbox/unread' element={<ModernInbox />} />
              <Route path='/inbox/commentreplies' element={<ModernInbox />} />
              <Route path='/inbox/postreplies' element={<ModernInbox />} />
              {loadDmRuntime && <Route path='/inbox/messages' element={<ModernInbox />} />}
              {loadDmRuntime && <Route path='/inbox/requests' element={<ModernInbox />} />}
              <Route path='/communities' element={<ModernCommunities />} />
              <Route path='/communities/subscriber' element={<ModernCommunities />} />
              <Route path='/communities/moderator' element={<ModernCommunities />} />
              <Route path='/communities/admin' element={<ModernCommunities />} />
              <Route path='/communities/owner' element={<ModernCommunities />} />
              <Route path='/u/:authorAddress' element={<ModernProfile />} />
              <Route path='/u/:authorAddress/submitted' element={<ModernProfile />} />
              <Route path='/u/:authorAddress/comments' element={<ModernProfile />} />
              <Route path='/u/:authorAddress/upvoted' element={<ModernProfile />} />
              <Route path='/u/:authorAddress/downvoted' element={<ModernProfile />} />
              <Route path='/u/:authorAddress/hidden' element={<ModernProfile />} />
              <Route path='/u/:authorAddress/saved' element={<ModernProfile />} />
              <Route
                path='/s/:communityAddress/submit'
                element={
                  <ExactCommunityActionRoute>
                    <ModernSubmit />
                  </ExactCommunityActionRoute>
                }
              />
              <Route
                path='/s/:communityAddress/settings'
                element={
                  <ExactCommunityActionRoute>
                    <ModernCommunitySettings />
                  </ExactCommunityActionRoute>
                }
              />
              <Route
                path='/s/:communityAddress/settings/editor'
                element={
                  <ExactCommunityActionRoute>
                    <ModernCommunityDataEditor />
                  </ExactCommunityActionRoute>
                }
              />
              <Route path='/communities/create' element={<ModernCommunitySettings />} />
              <Route path='/communities/defaults' element={<ModernStarterSubscriptions />} />
              <Route path={MOD_QUEUE_PATH} element={<ModernModQueue />} />
              <Route
                path='/s/mod/:sortType?/:timeFilterName?'
                element={
                  <ValidFeedRoute>
                    <ModernMod />
                  </ValidFeedRoute>
                }
              />
              <Route
                path='/domain/:domain/:sortType?/:timeFilterName?'
                element={
                  <ValidFeedRoute>
                    <ModernDomain />
                  </ValidFeedRoute>
                }
              />
              <Route path='/about' element={<ModernAbout />} />
              <Route path='/changelog' element={<ModernChangelog />} />
              <Route path='/gold' element={<ModernGold />} />
              <Route path='/s/:communityAddress/about' element={<ModernAbout />} />
              <Route path='/s/:communityAddress/about/moderators' element={<Moderators />} />
              <Route path='/s/:communityAddress/comments/:commentCid/about' element={<ModernAbout />} />
              <Route path='/profile/about' element={<ModernAbout />} />
              <Route path='/u/:authorAddress/comments/:commentCid/about' element={<ModernAbout />} />
              <Route path={`${DIRECTORY_INDEX_PATH}/about`} element={<ModernAbout />} />
              <Route path={`${DIRECTORY_INDEX_PATH}/:directoryCode/about`} element={<ModernAbout />} />
              <Route path='*' element={<ModernNotFound />} />
              <Route path='/not-found' element={<ModernNotFound />} />
              <Route path={DIRECTORY_INDEX_PATH} element={<ModernDirectories />} />
              <Route path={`${DIRECTORY_INDEX_PATH}/:directoryCode`} element={<ModernDirectories />} />
            </Route>
          )}
          <Route element={pagesLayout}>
            {!isModern && <Route path='/about' element={<AboutView />} />}
            {!isModern && <Route path='/changelog' element={<Changelog />} />}
            {!isModern && <Route path='/gold' element={<Gold />} />}
            {!isModern && <Route path='/submit' element={<SubmitPage />} />}

            {!isModern && <Route path='/s/:communityAddress/comments/:commentCid' element={<PostPage />} />}
            {!isModern && <Route path='/comments/:commentCid' element={<PostPage />} />}
            {!isModern && <Route path='/s/:communityAddress/comments/:commentCid/about' element={<AboutView />} />}

            {!isModern && (
              <Route
                path='/s/:communityAddress/submit'
                element={
                  <ExactCommunityActionRoute>
                    <SubmitPage />
                  </ExactCommunityActionRoute>
                }
              />
            )}
            {!isModern && <Route path='/s/:communityAddress/about' element={<AboutView />} />}
            {!isModern && <Route path='/s/:communityAddress/about/moderators' element={<Moderators />} />}

            {!isModern && <Route path='/settings' element={<Settings />} />}
            {!isModern && (
              <Route
                path='/s/:communityAddress/settings'
                element={
                  <ExactCommunityActionRoute>
                    <CommunitySettings />
                  </ExactCommunityActionRoute>
                }
              />
            )}
            {!isModern && (
              <Route
                path='/s/:communityAddress/settings/editor'
                element={
                  <ExactCommunityActionRoute>
                    <CommunityDataEditor />
                  </ExactCommunityActionRoute>
                }
              />
            )}
            {!isModern && <Route path='/settings/advanced' element={<Settings />} />}
            {!isModern && <Route path='/settings/p2p-stats' element={<Settings />} />}
            {!isModern && <Route path='/settings/content-options' element={<Settings />} />}
            {import.meta.env.DEV && (
              <Route
                path='/settings/debug'
                element={
                  <>
                    {isModern && <ChallengeModal />}
                    <Settings />
                  </>
                }
              />
            )}
            {!isModern && <Route path='/settings/account-data' element={<AccountDataEditor />} />}

            {!isModern && <Route path='/profile/about' element={<AboutView />} />}

            {!isModern && <Route path='/u/:authorAddress/comments/:commentCid/about' element={<AboutView />} />}

            {!isModern && (
              <>
                <Route path='/inbox' element={<Inbox />} />
                <Route path='/inbox/unread' element={<Inbox />} />
                <Route path='/inbox/commentreplies' element={<Inbox />} />
                <Route path='/inbox/postreplies' element={<Inbox />} />
                {loadDmRuntime && <Route path='/inbox/messages' element={<Inbox />} />}
                {loadDmRuntime && <Route path='/inbox/requests' element={<Inbox />} />}
              </>
            )}

            {!isModern && (
              <>
                <Route path='/communities' element={<Communities />} />
                <Route path='/communities/subscriber' element={<Communities />} />
                <Route path='/communities/moderator' element={<Communities />} />
                <Route path='/communities/admin' element={<Communities />} />
                <Route path='/communities/owner' element={<Communities />} />
              </>
            )}
            {!isModern && <Route path='/communities/defaults' element={<StarterSubscriptions />} />}
            {!isModern && <Route path={DIRECTORY_INDEX_PATH} element={<Communities />} />}
            {!isModern && <Route path={`${DIRECTORY_INDEX_PATH}/about`} element={<DirectoryAboutView />} />}
            {!isModern && <Route path={`${DIRECTORY_INDEX_PATH}/:directoryCode`} element={<Communities />} />}
            {!isModern && <Route path={`${DIRECTORY_INDEX_PATH}/:directoryCode/about`} element={<DirectoryAboutView />} />}
            <Route path='/communities/vote' element={<LegacyDirectoryRouteRedirect />} />
            <Route path='/communities/vote/passing' element={<LegacyDirectoryRouteRedirect />} />
            <Route path='/communities/vote/rejecting' element={<LegacyDirectoryRouteRedirect />} />
            <Route path='/communities/vote/:directoryCode' element={<LegacyDirectoryRouteRedirect />} />
            {!isModern && <Route path='/communities/create' element={<CommunitySettings />} />}
          </Route>
          <Route element={feedLayout}>
            {!isModern && <Route path='/search' element={<Search />} />}

            {!isModern && (
              <>
                <Route
                  path='/:sortType?/:timeFilterName?'
                  element={
                    <ValidFeedRoute>
                      <Home />
                    </ValidFeedRoute>
                  }
                />

                <Route
                  path='/s/all/:sortType?/:timeFilterName?'
                  element={
                    <ValidFeedRoute>
                      <All />
                    </ValidFeedRoute>
                  }
                />
              </>
            )}
            {!isModern && <Route path={MOD_QUEUE_PATH} element={<ModQueue />} />}
            {!isModern && (
              <Route
                path='/s/mod/:sortType?/:timeFilterName?'
                element={
                  <ValidFeedRoute>
                    <Mod />
                  </ValidFeedRoute>
                }
              />
            )}

            {!isModern && (
              <Route
                path='/s/:communityAddress/:sortType?/:timeFilterName?'
                element={
                  <ValidFeedRoute>
                    <CommunityView />
                  </ValidFeedRoute>
                }
              />
            )}

            {!isModern && (
              <Route
                path='/domain/:domain/:sortType?/:timeFilterName?'
                element={
                  <ValidFeedRoute>
                    <Domain />
                  </ValidFeedRoute>
                }
              />
            )}

            {!isModern && <Route path='/profile/:accountCommentIndex' element={<PostPage />} />}

            {!isModern && (
              <Route path='/u/:authorAddress' element={<Profile />}>
                <Route index element={<Profile.Overview />} />
                <Route path='upvoted' element={<Profile.VotedComments voteType={1} />} />
                <Route path='downvoted' element={<Profile.VotedComments voteType={-1} />} />
                <Route path='hidden' element={<Profile.HiddenComments />} />
                <Route path='saved' element={<Profile.SavedComments />} />
                <Route path='comments' element={<Profile.Comments />} />
                <Route path='submitted' element={<Profile.Submitted />} />
              </Route>
            )}

            {!isModern && <Route path='*' element={<NotFound />} />}
            {!isModern && <Route path='/not-found' element={<NotFound />} />}
          </Route>
        </Route>
      </Routes>
    </div>
  );
};

export default App;
