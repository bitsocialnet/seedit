// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useAuthorFeed, { type AuthorFeedTab } from './use-author-feed';
import type { ProfileStatus } from './use-author-profile';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface CommentFixture {
  cid: string;
  parentCid?: string;
}

const testState = vi.hoisted(() => ({
  history: {
    authorComments: [] as CommentFixture[],
    lastCommentCid: undefined as string | undefined,
    hasMore: false,
    loadMore: () => {},
    error: undefined as Error | undefined,
  },
  historyOptions: undefined as Record<string, unknown> | undefined,
  feedOptions: undefined as Record<string, unknown> | undefined,
  resolutionError: undefined as Error | undefined,
  feed: [] as CommentFixture[],
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js', () => ({ default: vi.fn() }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAuthorComments: (options: Record<string, unknown>) => {
    testState.historyOptions = options;
    return testState.history;
  },
  useFeed: (options: Record<string, unknown>) => {
    testState.feedOptions = options;
    return { feed: testState.feed, hasMore: false, loadMore: () => {}, error: undefined };
  },
}));
vi.mock('./use-sign-in', () => ({ useSignIn: () => ({ available: false, signedIn: false }) }));

let result: ReturnType<typeof useAuthorFeed>;
const FeedProbe = ({ tab, profileStatus }: { tab: AuthorFeedTab; profileStatus: ProfileStatus }) => {
  result = useAuthorFeed(tab, profileStatus, {
    address: testState.resolutionError ? undefined : '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu',
    state: testState.resolutionError ? 'failed' : 'succeeded',
    error: testState.resolutionError,
  });
  const location = useLocation();
  return <output data-location={location.pathname + location.search} data-state={JSON.stringify(location.state)} />;
};

describe('useAuthorFeed', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (path: string, { tab = 'overview', profileStatus = 'loading', state }: { tab?: AuthorFeedTab; profileStatus?: ProfileStatus; state?: unknown } = {}) =>
    act(async () =>
      root.render(
        <MemoryRouter key={path} initialEntries={[{ pathname: path.split('?')[0], search: path.split('?')[1] ? `?${path.split('?')[1]}` : '', state }]}>
          <Routes>
            <Route path='/u/:authorAddress/*' element={<FeedProbe tab={tab} profileStatus={profileStatus} />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
  const output = () => container.querySelector('output')!;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    testState.history = { authorComments: [], lastCommentCid: undefined, hasMore: false, loadMore: () => {}, error: undefined };
    testState.feed = [];
    testState.resolutionError = undefined;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("lists the posts of the author's profile once it loads", async () => {
    testState.feed = [{ cid: 'profile-post' }];
    await render('/u/alice.bso', { profileStatus: 'found' });
    expect(testState.feedOptions).toEqual({ communities: [{ publicKey: '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu' }], sortType: 'new' });
    expect(result.source).toBe('profile');
    expect(result.comments).toEqual([{ cid: 'profile-post' }]);
  });

  it('lists the replies from the history followed back from the comment the link was opened from', async () => {
    testState.history.authorComments = [{ cid: 'post' }, { cid: 'reply', parentCid: 'post' }];
    await render('/u/alice.bso/comments', { tab: 'comments', profileStatus: 'found', state: { commentCid: 'cid' } });
    expect(testState.historyOptions).toEqual({ commentCid: 'cid', authorAddress: 'alice.bso' });
    expect(testState.feedOptions?.communities).toEqual([]);
    expect(result.source).toBe('history');
    expect(result.comments).toEqual([{ cid: 'reply', parentCid: 'post' }]);
  });

  it('says the address has no profile when there is no comment to follow, and hides the error that the history cannot start', async () => {
    testState.history.error = new Error('missing UseAuthorCommentsOptions.commentCid');
    await render('/u/alice.bso');
    expect(result).toMatchObject({ source: 'none', hasMore: true, isMissingProfile: false, shouldShowError: false, error: undefined });

    await render('/u/alice.bso/', { profileStatus: 'missing' });
    expect(result).toMatchObject({ source: 'none', hasMore: false, isMissingProfile: true, shouldShowError: false });
    expect(console.log).not.toHaveBeenCalled();
  });

  it('follows the latest comment in the link state, keeping the tab and query', async () => {
    await render('/u/alice.bso/submitted?page=2', { tab: 'submitted', state: { commentCid: 'old-cid' } });
    expect(output().getAttribute('data-location')).toBe('/u/alice.bso/submitted?page=2');

    // the newer cid is discovered after the page opened, e.g. from a link to an older comment
    testState.history.lastCommentCid = 'newest-cid';
    await render('/u/alice.bso/submitted?page=2', { tab: 'submitted', state: { commentCid: 'old-cid' } });
    expect(output().getAttribute('data-location')).toBe('/u/alice.bso/submitted?page=2');
    expect(JSON.parse(output().getAttribute('data-state')!)).toEqual({ commentCid: 'newest-cid' });
    expect(testState.historyOptions?.commentCid).toBe('newest-cid');
  });
  it('reports a name resolution failure without a missing-profile verdict or an endless loading state', async () => {
    testState.resolutionError = new Error('crypto domain type unsupported');
    await render('/u/alice.bso', { profileStatus: 'unavailable' });
    expect(result).toMatchObject({ source: 'none', hasMore: false, isMissingProfile: false, shouldShowError: true, error: testState.resolutionError });
    expect(testState.feedOptions?.communities).toEqual([]);
  });
});
