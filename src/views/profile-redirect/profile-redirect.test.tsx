// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import ProfileRedirect from './profile-redirect';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testState = vi.hoisted(() => ({
  account: {} as object | undefined,
  signIn: { available: false, signedIn: false },
  ownProfileAddress: 'alice.bso' as string | undefined,
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js', () => ({ default: vi.fn() }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));
vi.mock('../../hooks/use-sign-in', () => ({ useSignIn: () => ({ ...testState.signIn, profileAddress: testState.ownProfileAddress }) }));
vi.mock('../../hooks/use-author-profile', async (importOriginal) => ({
  useOwnProfileAddress: (await importOriginal<typeof import('../../hooks/use-author-profile')>()).useOwnProfileAddress,
}));

const LocationProbe = () => {
  const location = useLocation();
  return <output data-location={location.pathname + location.search + location.hash} data-state={JSON.stringify(location.state ?? null)} />;
};

describe('ProfileRedirect', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (path: string) =>
    act(async () =>
      root.render(
        <MemoryRouter key={path} initialEntries={[path]}>
          <Routes>
            <Route path='/profile' element={<ProfileRedirect />} />
            <Route path='/profile/saved' element={<ProfileRedirect />} />
            <Route path='/u/:authorAddress/comments/:commentCid/:sortType?/:timeFilterName?' element={<ProfileRedirect />} />
            <Route path='/u/:authorAddress/comments/:commentCid/comments/:sortType?/:timeFilterName?' element={<ProfileRedirect />} />
            <Route path='/u/:authorAddress/comments/:commentCid/submitted/:sortType?/:timeFilterName?' element={<ProfileRedirect />} />
            <Route path='*' element={null} />
          </Routes>
          <LocationProbe />
        </MemoryRouter>,
      ),
    );
  const location = () => container.querySelector('output')?.getAttribute('data-location');
  const state = () => JSON.parse(container.querySelector('output')!.getAttribute('data-state')!);

  beforeEach(() => {
    testState.account = {};
    testState.signIn = { available: false, signedIn: false };
    testState.ownProfileAddress = 'alice.bso';
    useSignInModalStore.setState({ mode: undefined });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  describe('/profile', () => {
    it("sends /profile and its tabs to the account's own profile", async () => {
      await render('/profile');
      expect(location()).toBe('/u/alice.bso');

      await render('/profile/saved?page=2#top');
      expect(location()).toBe('/u/alice.bso/saved?page=2#top');
    });

    it('uses the signer key for internal self navigation when the account carries an unverified name', async () => {
      const key = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
      testState.account = { author: { address: 'offline.bso' }, signer: { address: key } };
      testState.ownProfileAddress = undefined;
      await render('/profile/saved?page=2#top');
      expect(location()).toBe(`/u/${key}/saved?page=2#top`);
    });

    it('waits for the account', async () => {
      testState.account = undefined;
      await render('/profile/saved');
      expect(location()).toBe('/profile/saved');
    });

    it('opens sign-up over the home page when nobody signed in', async () => {
      testState.signIn = { available: true, signedIn: false };
      await render('/profile/saved');
      expect(location()).toBe('/');
      expect(useSignInModalStore.getState().mode).toBe('signup');
    });

    it('goes to the signed-in profile', async () => {
      testState.signIn = { available: true, signedIn: true };
      testState.ownProfileAddress = 'alice-profile.bso';
      await render('/profile');
      expect(location()).toBe('/u/alice-profile.bso');
      expect(useSignInModalStore.getState().mode).toBeUndefined();
    });
  });

  describe('old author links', () => {
    it.each([
      ['/u/bob.bso/comments/cid', '/u/bob.bso', { commentCid: 'cid' }],
      ['/u/bob.bso/comments/cid/new/1w', '/u/bob.bso', { commentCid: 'cid' }],
      ['/u/bob.bso/comments/cid/comments', '/u/bob.bso/comments', { commentCid: 'cid' }],
      ['/u/bob.bso/comments/cid/submitted/new', '/u/bob.bso/submitted', { commentCid: 'cid' }],
      // links once left the comment out
      ['/u/bob.bso/comments/comments/top/all', '/u/bob.bso/comments', null],
    ])('sends %s to %s, with the comment in the link state', async (path, profilePath, linkState) => {
      await render(path);
      expect(location()).toBe(profilePath);
      expect(state()).toEqual(linkState);
    });
  });
});
