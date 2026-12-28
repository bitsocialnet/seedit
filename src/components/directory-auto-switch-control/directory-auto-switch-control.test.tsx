// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DirectoryAutoSwitchControl from './directory-auto-switch-control';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  subscriptions: [] as string[],
  list: null as { revision: number; communities: { address: string; addedAt: number }[] } | null,
  setAutoSwitch: vi.fn((account: unknown, _change: unknown, _enabled: boolean) => account),
}));

vi.mock('react-router-dom', () => ({ Link: ({ children, to }: { children: React.ReactNode; to: string }) => createElement('a', { href: to }, children) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({
    id: 'account-1',
    subscriptions: testState.subscriptions,
    seeditDirectoryPreferences: { slots: { memes: { subscriptionAddress: 'published.bso', autoSwitch: true } } },
  }),
}));
vi.mock('../../hooks/use-directory-list', () => ({ useDirectoryList: () => ({ list: testState.list, loading: false, error: null }) }));
vi.mock('../../lib/utils/directory-account-transforms', () => ({ setDirectoryWinnerAutoSwitchAccount: testState.setAutoSwitch }));
vi.mock('../../lib/utils/starter-account-persistence', () => ({
  persistStarterAccountUpdate: async (_id: string, compute: (account: unknown) => unknown) => compute({}),
}));

let container: HTMLDivElement;
let root: Root;
const render = (openedAddress = 'published.bso') => act(async () => root.render(createElement(DirectoryAutoSwitchControl, { directoryCode: 'memes', openedAddress })));

describe('DirectoryAutoSwitchControl', () => {
  beforeEach(() => {
    testState.subscriptions = ['published.bso'];
    testState.list = { revision: 7, communities: [{ address: 'published.bso', addedAt: 1 }] };
    testState.setAutoSwitch.mockClear();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  // Automatic switching follows the published list, so it can be turned off while votes make the route open another community.
  it('controls the subscription to the published winner, whatever community the route opens', async () => {
    await render('voted.bso');
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox?.checked).toBe(true);

    await act(async () => checkbox?.click());
    expect(testState.setAutoSwitch).toHaveBeenCalledWith(
      expect.anything(),
      { directoryCode: 'memes', address: 'published.bso', revision: 7, authoritative: true },
      false,
    );
  });

  // The join button above it belongs to the community the route opens, so "this subscription" needs its address here.
  it('names the subscription it controls when the route opens another community', async () => {
    await render('voted.bso');
    expect(container.textContent).toBe('directory_you_still_follow published.bso.directory_auto_switch_label');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/s/published.bso');

    await render('Published.bso');
    expect(container.textContent).toBe('directory_auto_switch_label');
  });

  it('shows nothing without a subscription to the published winner or without a published list', async () => {
    testState.subscriptions = ['voted.bso'];
    await render();
    expect(container.innerHTML).toBe('');

    testState.subscriptions = ['published.bso'];
    testState.list = null;
    await render();
    expect(container.innerHTML).toBe('');
  });
});
