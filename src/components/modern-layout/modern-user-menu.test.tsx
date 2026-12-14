// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import ModernUserMenu from './modern-user-menu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: { author: { address: '12D3KooWProfile', shortAddress: '12D3KooWProf', displayName: 'Tom' } } as Record<string, any>,
  signIn: { available: true, signedIn: false, profileAddress: undefined as string | undefined, logOut: vi.fn() },
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));
vi.mock('../../hooks/use-sign-in', () => ({ useSignIn: () => testState.signIn }));
vi.mock('../../hooks/use-theme', () => ({ default: () => ['light', vi.fn()] }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, ...props }: { children?: React.ReactNode; to: string }) => createElement('a', { ...props, href: to }, children),
}));
// The menu library's own behavior is not under test: every item renders, and selecting one calls onSelect.
vi.mock('@ui-sdk/react/menu', () => ({
  Menu: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  MenuTrigger: ({ children, ...props }: { children: React.ReactNode }) => createElement('button', props, children),
  MenuContent: ({ children }: { children: React.ReactNode }) => createElement('div', { role: 'menu' }, children),
  MenuItem: ({ children, onSelect, render }: { children: React.ReactNode; onSelect?: () => void; render: React.ReactElement<{ to?: string }> }) =>
    createElement(render.props.to ? 'a' : 'button', { role: 'menuitem', href: render.props.to, onClick: onSelect }, children),
  MenuCheckboxItem: ({ children }: { children: React.ReactNode }) => createElement('button', { role: 'menuitemcheckbox' }, children),
  MenuSeparator: () => createElement('hr'),
}));

let container: HTMLDivElement;
let root: Root;

const menuItems = () => Array.from(container.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]'));
const menuItem = (text: string) => menuItems().find((element) => element.textContent?.includes(text));

describe('ModernUserMenu', () => {
  beforeEach(() => {
    testState.signIn = { available: true, signedIn: false, profileAddress: undefined, logOut: vi.fn().mockResolvedValue(undefined) };
    useSignInModalStore.getState().close();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  const render = () => act(async () => root.render(createElement(ModernUserMenu)));

  it('offers log in when signed out, with no account shown', async () => {
    await render();

    expect(container.textContent).not.toContain('12D3KooWProf');
    expect(menuItem('view_profile')).toBeUndefined();
    expect(menuItems().map((element) => element.textContent)).toEqual(['dark_mode', 'settings', 'about']);

    const logInButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'log_in');
    await act(async () => logInButton?.click());
    expect(useSignInModalStore.getState().mode).toBe('login');
  });

  it("opens with the account's profile when signed in, then display, settings and log out", async () => {
    testState.signIn = { ...testState.signIn, signedIn: true, profileAddress: '12D3KooWProfile' };
    await render();

    const profileItem = menuItem('view_profile');
    expect(profileItem?.getAttribute('href')).toBe('/u/12D3KooWProfile');
    expect(profileItem?.textContent).toContain('Tom');
    expect(profileItem?.textContent).toContain('u/');
    expect(menuItems().map((element) => element.textContent?.replace(/^.*view_profile.*$/, 'view_profile'))).toEqual([
      'view_profile',
      'dark_mode',
      'settings',
      'log_out',
      'about',
    ]);

    await act(async () => menuItem('log_out')?.click());
    expect(testState.signIn.logOut).toHaveBeenCalledOnce();
  });

  it("keeps the account's own page and no log out where sign-in is not available", async () => {
    testState.signIn = { ...testState.signIn, available: false };
    await render();

    expect(menuItem('view_profile')?.getAttribute('href')).toBe('/profile');
    expect(menuItem('log_out')).toBeUndefined();
  });
});
