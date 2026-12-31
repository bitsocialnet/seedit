// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useModernNavStore from '../../stores/use-modern-nav-store';
import ModernNav from './modern-nav';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({ pathname: '/', subscriptions: [] as string[] }));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ id: 'nav', subscriptions: testState.subscriptions }),
  useAccountCommunities: () => ({ accountCommunities: {} }),
  useCommunity: () => undefined,
}));
vi.mock('../../hooks/use-community-display-name', () => ({
  useCommunityLink: (address: string) => ({ name: address, path: '/s/' + address }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, ...props }: { children: React.ReactNode; to: string }) => createElement('a', { ...props, href: to }, children),
  useLocation: () => ({ pathname: testState.pathname }),
}));

let container: HTMLDivElement;
let root: Root;

const collapseButton = () => container.querySelector<HTMLButtonElement>('button[aria-controls="modern-nav"]')!;

describe('ModernNav collapse', () => {
  beforeEach(() => {
    localStorage.clear();
    testState.subscriptions = [];
    useModernNavStore.setState({ isCollapsed: false });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('places new subscriptions first and lets the reader move one down by keyboard', async () => {
    testState.subscriptions = ['first.bso', 'second.bso'];
    await act(async () => root.render(createElement(ModernNav, { isOpen: false, onClose: vi.fn() })));
    const links = () => Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href$=".bso"]'));
    expect(links().map((link) => link.href.split('/').pop())).toEqual(['second.bso', 'first.bso']);
    links()[0].focus();
    await act(() => {
      links()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, shiftKey: true, bubbles: true }));
    });
    expect(links().map((link) => link.href.split('/').pop())).toEqual(['first.bso', 'second.bso']);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(document.activeElement).toBe(links()[1]);
  });

  it('collapses and expands the navigation, and remembers the choice', async () => {
    await act(async () => root.render(createElement(ModernNav, { isOpen: false, onClose: vi.fn() })));
    expect(collapseButton().getAttribute('aria-expanded')).toBe('true');
    expect(collapseButton().getAttribute('aria-label')).toBe('collapse_navigation');

    await act(async () => collapseButton().click());
    expect(collapseButton().getAttribute('aria-expanded')).toBe('false');
    expect(collapseButton().getAttribute('aria-label')).toBe('expand_navigation');
    expect(localStorage.getItem('modernNavCollapsed')).toBe('true');

    await act(async () => collapseButton().click());
    expect(useModernNavStore.getState().isCollapsed).toBe(false);
    expect(localStorage.getItem('modernNavCollapsed')).toBe('false');
  });

  it('keeps the navigation it just collapsed from opening under the pointer until the pointer leaves it', async () => {
    await act(async () => root.render(createElement(ModernNav, { isOpen: false, onClose: vi.fn() })));
    const rail = collapseButton().parentElement!;

    await act(async () => collapseButton().click());
    expect(rail.className).toMatch(/navRailJustCollapsed/);

    // React derives pointerleave from the native pointerout
    await act(async () => {
      rail.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
    });
    expect(rail.className).not.toMatch(/navRailJustCollapsed/);

    await act(async () => collapseButton().click());
    expect(rail.className).not.toMatch(/navRailJustCollapsed/);
  });
});

describe('ModernNav directories', () => {
  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    testState.pathname = '/';
    await act(async () => root.unmount());
  });

  const navLink = (href: string) => container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);

  it('links the directories, marked current on a directory page rather than communities', async () => {
    testState.pathname = '/communities/directories/memes';
    await act(async () => root.render(createElement(ModernNav, { isOpen: false, onClose: vi.fn() })));
    expect(navLink('/communities/directories')?.getAttribute('aria-current')).toBe('page');
    expect(navLink('/communities')?.getAttribute('aria-current')).toBeNull();
  });

  it('marks communities current on the communities page', async () => {
    testState.pathname = '/communities';
    await act(async () => root.render(createElement(ModernNav, { isOpen: false, onClose: vi.fn() })));
    expect(navLink('/communities')?.getAttribute('aria-current')).toBe('page');
    expect(navLink('/communities/directories')?.getAttribute('aria-current')).toBeNull();
  });
});
