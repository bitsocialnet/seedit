// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import AccountBar from './account-bar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: { author: { address: '12D3KooWProfile', shortAddress: '12D3KooWProf', displayName: 'Tom' } } as Record<string, any>,
  signIn: { available: true, signedIn: false, profileAddress: undefined as string | undefined, logOut: vi.fn() },
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));
vi.mock('../../hooks/use-sign-in', () => ({ useSignIn: () => testState.signIn }));
vi.mock('../search-bar', () => ({ default: () => null }));
vi.mock('../sign-in-modal', () => ({ default: () => null }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, ...props }: { children?: React.ReactNode; to: string }) => createElement('a', { ...props, href: to }, children),
  useLocation: () => ({ pathname: '/' }),
}));
vi.mock('react-i18next', async () => {
  const ReactModule = await import('react');
  return {
    // each tagged part reads as its key and number, such as "want_to_join 2"
    Trans: ({ components, i18nKey }: { components: Record<number, React.ReactElement>; i18nKey: string }) =>
      ReactModule.createElement(
        'span',
        null,
        Object.entries(components).map(([index, component]) => ReactModule.cloneElement(component, { key: index }, `${i18nKey} ${index}`)),
      ),
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

let container: HTMLDivElement;
let root: Root;

const button = (text: string) => Array.from(container.querySelectorAll('button')).find((element) => element.textContent === text);
const links = () => Array.from(container.querySelectorAll('a')).map((link) => [link.textContent, link.getAttribute('href')]);

describe('AccountBar', () => {
  beforeEach(() => {
    testState.signIn = { available: true, signedIn: false, profileAddress: undefined, logOut: vi.fn().mockResolvedValue(undefined) };
    useSignInModalStore.getState().close();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  const render = () => act(async () => root.render(createElement(AccountBar)));

  it("invites a signed-out visitor to log in or sign up, without the generated account's name or mail", async () => {
    await render();

    expect(container.textContent).not.toContain('12D3KooWProf');
    expect(links()).toEqual([['preferences', '/settings']]);
    await act(async () => button('want_to_join 1')?.click());
    expect(useSignInModalStore.getState().mode).toBe('login');
    await act(async () => button('want_to_join 2')?.click());
    expect(useSignInModalStore.getState().mode).toBe('signup');
  });

  it('shows the signed-in name linking to the public profile, then mail, preferences and logout', async () => {
    testState.signIn = { ...testState.signIn, signedIn: true, profileAddress: '12D3KooWProfile' };
    await render();

    expect(links()).toEqual([
      ['Tom', '/u/12D3KooWProfile'],
      ['', '/inbox'],
      ['preferences', '/settings'],
    ]);
    await act(async () => button('log_out')?.click());
    expect(testState.signIn.logOut).toHaveBeenCalledOnce();
  });
});
