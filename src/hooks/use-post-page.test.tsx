// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useFailedCommentRetryStore from '../stores/use-failed-comment-retry-store';
import useFeedResetStore from '../stores/use-feed-reset-store';
import usePostPage from './use-post-page';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pending = { title: 'pending', communityAddress: 'example.bso', timestamp: 100 };
let rows: (typeof pending & { cid?: string })[];
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccountComments: () => ({ accountComments: rows }),
  useAccountComment: ({ commentIndex }: { commentIndex: number }) => rows[commentIndex],
  useComment: () => ({}),
  useCommunity: () => undefined,
}));
vi.mock('./use-is-nsfw-community', () => ({ useIsNsfwCommunity: () => false }));
vi.mock('./use-resolved-community-route', () => ({ default: () => ({}) }));

const Post = () => {
  usePostPage();
  return null;
};

let navigate: NavigateFunction;
const RouteProbe = () => {
  navigate = useNavigate();
  return useLocation().pathname;
};

describe('pending post navigation', () => {
  let root: Root;
  let container: HTMLDivElement;
  const reset = vi.fn();
  const render = async () => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/previous', '/profile/0']}>
          <RouteProbe />
          <Routes>
            <Route path='/profile/:accountCommentIndex' element={<Post />} />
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
    useFeedResetStore.getState().setResetFunction(reset);
    rows = [pending];
  });
  afterEach(() => {
    act(() => root.unmount());
    useFailedCommentRetryStore.setState({ retrying: [] });
    useFeedResetStore.setState({ reset: null });
    vi.restoreAllMocks();
  });

  it.each([101, 100])('goes back without following a published replacement at timestamp %i', async (timestamp) => {
    await render();
    rows = [{ ...pending, timestamp, title: 'another post', cid: 'unrelated' }];
    await render();
    expect(container.textContent).toBe('/previous');
    expect(reset).not.toHaveBeenCalled();
  });

  it.each([true, false])('follows the intended post when published on first render = %s', async (published) => {
    if (!published) await render();
    rows = [{ ...pending, cid: 'own' }];
    await render();
    expect(container.textContent).toBe('/s/example.bso/comments/own');
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('goes back if the row moved and retry could not choose a replacement', async () => {
    await render();
    act(() => useFailedCommentRetryStore.getState().startRetry({ index: 0 }));
    rows = [{ ...pending, timestamp: 101, cid: 'unrelated' }];
    await render();
    await act(async () => useFailedCommentRetryStore.setState({ retrying: [] }));
    expect(container.textContent).toBe('/previous');
    expect(reset).not.toHaveBeenCalled();
  });

  it.each([0, 1])('lets retry select its new attempt at index %i before redirecting', async (index) => {
    await render();
    act(() => useFailedCommentRetryStore.getState().startRetry({ index: 0 }));
    rows = [{ ...pending, title: 'another post', timestamp: 101, cid: 'unrelated' }];
    rows[index] = { ...pending, timestamp: 102, cid: 'own' };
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
