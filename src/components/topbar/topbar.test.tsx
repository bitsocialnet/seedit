// @vitest-environment jsdom

import '../../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useVotedWinnersStore from '../../stores/use-voted-winners-store';
import TopBar, { CommunitiesDropdown } from './topbar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const account = vi.hoisted(() => ({ id: 'alice', subscriptions: ['manual-community.bso', 'gaming-posting.bso', 'gaming-runner-up.bso'] }));
const listeners = new Set<() => void>();

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => {
    const subscriptions = React.useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      () => account.subscriptions,
    );
    return { ...account, subscriptions };
  },
  useAccountCommunities: () => ({ accountCommunities: {} }),
}));

vi.mock('../../hooks/use-default-subscriptions', () => ({
  useDefaultSubscriptions: () => [{ address: 'gaming-posting.bso', directoryCode: 'gaming', directoryRevision: 1 }],
  useFilteredDefaultSubscriptions: () => [{ address: 'gaming-posting.bso', directoryCode: 'gaming', directoryRevision: 1 }],
}));

vi.mock('../../hooks/use-resolved-community-route', () => ({
  default: () => ({ communityAddress: undefined, directoryCode: undefined }),
}));

vi.mock('../../stores/use-content-options-store', () => ({
  default: () => ({ hideDefaultCommunities: false }),
}));

let container: HTMLDivElement;
let root: Root;

describe('CommunitiesDropdown', () => {
  beforeEach(() => {
    account.id = 'alice';
    account.subscriptions = ['manual-community.bso', 'gaming-posting.bso', 'gaming-runner-up.bso'];
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('moves a subscription by drag, keeps new subscriptions first and never changes the account', async () => {
    await act(() => root.render(createElement(HashRouter, null, createElement(TopBar))));
    const links = () =>
      Array.from(container.querySelectorAll<HTMLAnchorElement>('ul a')).filter(
        (item) => item.textContent?.startsWith('gaming') || item.textContent?.startsWith('manual'),
      );
    const order = () => links().map((item) => item.textContent);
    expect(order()).toEqual(['gaming-runner-up', 'gaming', 'manual-community']);
    const drag = (target: HTMLAnchorElement, type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { setData: vi.fn(), clearData: vi.fn() } });
      target.dispatchEvent(event);
    };
    await act(() => drag(links()[0], 'dragstart'));
    await act(() => drag(links()[2], 'drop'));
    expect(order()).toEqual(['gaming', 'manual-community', 'gaming-runner-up']);
    expect(account.subscriptions).toEqual(['manual-community.bso', 'gaming-posting.bso', 'gaming-runner-up.bso']);
    expect(links()[0].getAttribute('href')).toBe('#/s/gaming');
    expect(container.querySelector('a[href="#/s/gaming"]')?.textContent).toBe('gaming');
    const first = links()[0];
    await act(() => {
      account.subscriptions = [...account.subscriptions, 'manual-new.bso'];
      for (const listener of listeners) listener();
    });
    expect(order()).toEqual(['manual-new', 'gaming', 'manual-community', 'gaming-runner-up']);
    expect(links()[1]).toBe(first);
  });

  it('forgets the last saved position after reload so rejoining puts the community first', async () => {
    account.id = 'after-reload';
    localStorage.setItem('seedit:subscription-order:after-reload', '["manual-community.bso"]');
    const render = async () => act(() => root.render(createElement(HashRouter, null, createElement(CommunitiesDropdown))));
    const order = () =>
      Array.from(container.querySelectorAll<HTMLAnchorElement>('a'))
        .slice(0, account.subscriptions.length)
        .map((link) => link.textContent);
    await render();
    expect(order()).toEqual(['gaming-runner-up', 'gaming', 'manual-community']);
    account.subscriptions = account.subscriptions.slice(1);
    await render();
    expect(localStorage.getItem('seedit:subscription-order:after-reload')).toBeNull();
    account.subscriptions = [...account.subscriptions, 'manual-community.bso'];
    await render();
    expect(order()).toEqual(['manual-community', 'gaming-runner-up', 'gaming']);
  });

  it('ignores malformed saved orders and drops dragged outside this account', async () => {
    const render = async () => act(() => root.render(createElement(HashRouter, null, createElement(CommunitiesDropdown))));
    const links = () => Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).slice(0, account.subscriptions.length);
    const order = () => links().map((link) => link.textContent);
    account.id = 'external';
    localStorage.setItem('seedit:subscription-order:external', '{');
    await render();
    const drag = (target: HTMLAnchorElement, type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { setData: vi.fn() } });
      target.dispatchEvent(event);
    };
    await act(() => drag(links()[2], 'drop'));
    expect(order()).toEqual(['gaming-runner-up', 'gaming', 'manual-community']);
    await act(() => drag(links()[0], 'dragstart'));
    account.id = 'new-account';
    await render();
    await act(() => drag(links()[2], 'drop'));
    expect(order()).toEqual(['gaming-runner-up', 'gaming', 'manual-community']);
    expect(localStorage.getItem('seedit:subscription-order:new-account')).toBeNull();
  });

  it('keeps keyboard reordering local to each account and discards a removed subscription', async () => {
    const render = async () => act(() => root.render(createElement(HashRouter, null, createElement(CommunitiesDropdown))));
    const items = () => Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).slice(0, account.subscriptions.length);
    const order = () => items().map((link) => link.textContent);
    account.id = 'first';
    await render();
    await act(() => {
      items()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, shiftKey: true, bubbles: true }));
    });
    expect(order()).toEqual(['gaming', 'gaming-runner-up', 'manual-community']);
    account.id = 'second';
    await render();
    expect(order()).toEqual(['gaming-runner-up', 'gaming', 'manual-community']);
    account.id = 'first';
    await render();
    expect(order()).toEqual(['gaming', 'gaming-runner-up', 'manual-community']);
    account.subscriptions = account.subscriptions.slice(1);
    await render();
    expect(order()).toEqual(['gaming', 'gaming-runner-up']);
    account.subscriptions = [...account.subscriptions, 'manual-community.bso'];
    await render();
    expect(order()).toEqual(['manual-community', 'gaming', 'gaming-runner-up']);
  });

  it('links current directory winners by code and leaves other subscriptions as raw short addresses', async () => {
    await act(() => root.render(createElement(HashRouter, null, createElement(CommunitiesDropdown))));

    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a'));
    const linksByLabel = Object.fromEntries(links.map((link) => [link.textContent, link.getAttribute('href')]));

    expect(linksByLabel).toMatchObject({
      gaming: '#/s/gaming',
      'gaming-runner-up': '#/s/gaming-runner-up.bso',
      'manual-community': '#/s/manual-community.bso',
    });
  });

  it('names a subscription by its address while votes make its directory open another community', async () => {
    useVotedWinnersStore.setState({ winners: { gaming: { address: 'gaming-runner-up.bso' } } });
    await act(() => root.render(createElement(HashRouter, null, createElement(CommunitiesDropdown))));

    const hrefs = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).map((link) => link.getAttribute('href'));
    expect(hrefs).toContain('#/s/gaming-posting.bso');
    expect(hrefs).not.toContain('#/s/gaming');
    useVotedWinnersStore.setState({ winners: {} });
  });

  it('keeps naming a subscription by its directory when votes chose it with its name in another case', async () => {
    useVotedWinnersStore.setState({ winners: { gaming: { address: 'Gaming-Posting.bso' } } });
    await act(() => root.render(createElement(HashRouter, null, createElement(CommunitiesDropdown))));

    const hrefs = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).map((link) => link.getAttribute('href'));
    expect(hrefs).toContain('#/s/gaming');
    useVotedWinnersStore.setState({ winners: {} });
  });
});
