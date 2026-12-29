// @vitest-environment jsdom

import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useFailedCommentRetryStore from '../stores/use-failed-comment-retry-store';
import useFeedResetStore from '../stores/use-feed-reset-store';
import usePostPage from './use-post-page';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pending = { index: 0, accountId: 'alice', publishAttemptId: 'original', title: 'pending', communityAddress: 'example.bso', timestamp: 100 };
let rows: (Omit<typeof pending, 'publishAttemptId'> & { publishAttemptId?: string; cid?: string })[];
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ id: rows[0]?.accountId }),
  useAccountComments: () => ({ accountComments: rows }),
  useAccountComment: ({ commentIndex }: { commentIndex: number }) => rows[commentIndex],
  useComment: () => ({}),
  useCommunity: () => undefined,
}));
vi.mock('./use-is-nsfw-community', () => ({ useIsNsfwCommunity: () => false }));
vi.mock('./use-resolved-community-route', () => ({ default: () => ({}) }));

const displayedIds: string[] = [];
const Post = ({ layout }: { layout: 'old' | 'modern' }) => {
  const post = usePostPage(layout).post;
  useLayoutEffect(() => {
    displayedIds.push(post?.publishAttemptId);
  });
  return null;
};

let navigate: NavigateFunction;
let locationKey: string;
const RouteProbe = () => {
  navigate = useNavigate();
  const location = useLocation();
  locationKey = location.key;
  return location.pathname;
};

describe('pending post navigation', () => {
  let root: Root;
  let container: HTMLDivElement;
  const reset = vi.fn();
  const render = async (index = 0, layout: 'old' | 'modern' = 'modern') => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/previous', `/profile/${index}`]}>
          <RouteProbe />
          <Routes>
            <Route path='/profile/:accountCommentIndex' element={<Post layout={layout} />} />
            <Route path='*' element={null} />
          </Routes>
        </MemoryRouter>,
      ),
    );
  };

  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    container = document.createElement('div');
    root = createRoot(container);
    reset.mockClear();
    displayedIds.length = 0;
    useFeedResetStore.getState().setResetFunction(reset);
    rows = [pending];
  });
  afterEach(() => {
    act(() => root.unmount());
    useFailedCommentRetryStore.setState({ retrying: [] });
    useFeedResetStore.setState({ reset: null });
    vi.restoreAllMocks();
  });

  it('keeps the existing modern title for a pending post', async () => {
    await render();
    expect(document.title).toBe('pending - Seedit');
  });

  it('does not lengthen the preview of an unpublished post in classic history', async () => {
    rows = [{ ...pending, title: 'a'.repeat(40) + 'private draft' }];
    await render(0, 'old');
    expect(document.title).toBe('a'.repeat(40));
  });

  it.each([101, 100])('goes back without following a published replacement at timestamp %i', async (timestamp) => {
    await render();
    rows = [{ ...pending, timestamp, title: 'another post', cid: 'unrelated', publishAttemptId: undefined }];
    await render();
    expect(container.textContent).toBe('/previous');
    expect(reset).not.toHaveBeenCalled();
  });

  it.each([true, false])('follows the intended post when published on first render = %s', async (published) => {
    if (!published) await render();
    rows = [{ ...pending, cid: 'own', publishAttemptId: undefined }];
    await render();
    expect(container.textContent).toBe('/s/example.bso/comments/own');
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('goes back when a failed draft is deleted and its twin takes the same index', async () => {
    rows = [pending, { ...pending, index: 1, publishAttemptId: 'twin' }];
    await render();
    rows = [{ ...pending, publishAttemptId: 'twin' }];
    await render();
    expect(container.textContent).toBe('/previous');
  });

  it.each([true, false])('keeps showing the selected attempt through compaction until navigation (new visit = %s)', async (newVisit) => {
    const selected = { ...pending, index: 1 };
    const twin = { ...pending, index: 2, publishAttemptId: 'twin' };
    rows = [{ ...pending, publishAttemptId: 'earlier' }, selected, twin];
    await render(1);
    act(() => useFailedCommentRetryStore.getState().startRetry(selected, locationKey));
    rows = [pending, { ...twin, index: 1 }];
    await render(1);
    expect(displayedIds).not.toContain('twin');
    if (newVisit) {
      await act(async () => navigate('/profile/1'));
      expect(displayedIds.at(-1)).toBe('twin');
    } else {
      await act(async () => {
        void navigate('/profile/0', { replace: true });
        useFailedCommentRetryStore.getState().endRetry(selected);
      });
      expect(displayedIds).not.toContain('twin');
      expect(container.textContent).toBe('/profile/0');
    }
  });

  it('handles a fresh visit to the same URL while the previous retry is in flight', async () => {
    await render();
    act(() => useFailedCommentRetryStore.getState().startRetry(pending, locationKey));
    await act(async () => navigate('/elsewhere'));
    rows = [{ ...pending, cid: 'visited', publishAttemptId: undefined }];
    await act(async () => navigate('/profile/0'));
    expect(container.textContent).toBe('/s/example.bso/comments/visited');
  });

  it.each(['other', 'original'])('does not hold another account on the old account’s retry screen (attempt %s)', async (publishAttemptId) => {
    await render();
    act(() => useFailedCommentRetryStore.getState().startRetry(pending, locationKey));
    rows = [{ ...pending, accountId: 'bob', publishAttemptId }];
    await render();
    expect(container.textContent).toBe('/previous');
  });

  it('goes back if the row moved and retry could not choose a replacement', async () => {
    await render();
    act(() => useFailedCommentRetryStore.getState().startRetry(pending, locationKey));
    rows = [{ ...pending, timestamp: 101, cid: 'unrelated', publishAttemptId: undefined }];
    await render();
    await act(async () => useFailedCommentRetryStore.setState({ retrying: [] }));
    expect(container.textContent).toBe('/previous');
    expect(reset).not.toHaveBeenCalled();
  });

  it.each([0, 1])('lets retry select its new attempt at index %i before redirecting', async (index) => {
    await render();
    act(() => useFailedCommentRetryStore.getState().startRetry(pending, locationKey));
    rows = [{ ...pending, title: 'another post', timestamp: 101, cid: 'unrelated', publishAttemptId: undefined }];
    rows[index] = { ...pending, timestamp: 102, cid: 'own', publishAttemptId: undefined };
    await render();
    expect(container.textContent).toBe('/profile/0');
    await act(async () => {
      void navigate(`/profile/${index}`, { replace: true });
      useFailedCommentRetryStore.setState({ retrying: [] });
    });
    expect(container.textContent).toBe('/s/example.bso/comments/own');
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
