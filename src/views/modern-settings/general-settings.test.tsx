// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PURE_P2P_STATS_STORAGE_KEY } from '../../lib/stats-providers';
import useStatsProvidersStore from '../../stores/use-stats-providers-store';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import GeneralSettings from './general-settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ id: 'account-id', name: 'Account 1', author: { shortAddress: 'short.bso' } }),
}));
vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey }: { i18nKey: string }) => createElement('span', null, i18nKey),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
}));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => createElement('a', { href: to }, children),
  useLocation: () => ({ pathname: '/settings', hash: '' }),
}));
vi.mock('../../hooks/use-account-backup', () => ({
  default: () => ({
    account: { id: 'account-id', name: 'Account 1', author: { shortAddress: 'short.bso' } },
    exportAccountToFile: vi.fn(),
    deleteAccountWithConfirmation: vi.fn(),
  }),
}));
const signInState = vi.hoisted(() => ({
  available: false,
  signedIn: false,
  serviceName: 'custom.example',
  email: 'me@example.org',
  downloadAccountKey: vi.fn(async () => {}),
  logOut: vi.fn(),
}));
vi.mock('../../hooks/use-sign-in', () => ({ ...signInState, useSignIn: () => signInState }));
vi.mock('../../hooks/use-check-for-updates', () => ({ default: () => ({ checkForUpdates: vi.fn(), loading: false, result: undefined }) }));
vi.mock('../../hooks/use-crypto-address-setting', () => ({
  default: () => ({
    cryptoAddress: '',
    setCryptoAddress: vi.fn(),
    status: { tone: 'neutral', text: '' },
    check: vi.fn(),
    save: vi.fn(),
    saved: false,
    signerAddress: 'signer-address',
  }),
}));
vi.mock('../../hooks/use-crypto-wallets', () => ({
  default: () => ({
    wallets: [{ chainTicker: 'eth', address: '', timestamp: 0, signature: '' }],
    setWalletProperty: vi.fn(),
    addWallet: vi.fn(),
    removeWallet: vi.fn(),
    save: vi.fn(),
    isWriting: false,
    mustSignAgain: () => false,
    copyMessageToSign: vi.fn(),
    hasCopied: false,
  }),
}));
vi.mock('../../hooks/use-display-name-setting', () => ({
  default: () => ({ displayName: '', setDisplayName: vi.fn(), save: vi.fn(), saved: false }),
}));
vi.mock('../../hooks/use-local-notifications-setting', () => ({
  default: () => ({
    enabled: false,
    setNotificationsEnabled: vi.fn(),
    isDisabled: false,
    isNotSupported: false,
    isRequesting: false,
    showDenied: false,
    showSuccess: false,
    deniedMessage: '',
    showTestNotification: vi.fn(),
  }),
}));
vi.mock('../../hooks/use-media-hosting-options', () => ({
  default: () => ({
    runtime: 'web',
    providers: [],
    mode: 'none',
    preferredProvider: 'forge',
    isUnavailable: () => false,
    isSelectable: () => true,
    selectRandom: vi.fn(),
    selectNone: vi.fn(),
    selectProvider: vi.fn(),
  }),
}));
vi.mock('../../hooks/use-theme', () => ({ default: () => ['light', vi.fn()] }));
vi.mock('../../components/version', () => ({ VersionWithCommit: () => createElement('span', null, 'v0.8.0') }));

let container: HTMLDivElement;
let root: Root;

describe('GeneralSettings (StatsProvidersSection)', () => {
  beforeEach(() => {
    useStatsProvidersStore.getState().setUsePureP2PStats(false);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(createElement(GeneralSettings)));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.removeItem(PURE_P2P_STATS_STORAGE_KEY);
  });

  it('orders the wallet steps from entering an address through copying the message to saving the signature', () => {
    const steps = container.querySelectorAll('#cryptoWallets ol > li');
    expect(steps).toHaveLength(3);
    expect(steps[0].textContent).toContain('chain_ticker');
    expect(steps[0].textContent).toContain('wallet_address');
    expect(steps[1].textContent).toContain('copy_message_etherscan');
    expect(steps[1].querySelector('input')).toBeTruthy();
    expect(steps[2].textContent).toContain('paste_signature');
    expect(steps[2].textContent).toContain('save');
  });

  it('lists stats.bitsocial.net and toggles pure P2P persistence', () => {
    const section = container.querySelector<HTMLElement>('#statsProviders');
    expect(section).not.toBeNull();
    expect(section?.textContent).toContain('stats_providers');
    expect(section?.textContent).toContain('stats_providers_tip');
    expect(section?.textContent).toContain('pure_p2p_stats_tip');

    const providerLink = section?.querySelector<HTMLAnchorElement>('a[href="https://stats.bitsocial.net"]');
    expect(providerLink?.textContent).toBe('stats.bitsocial.net');
    expect(providerLink?.rel).toBe('noopener noreferrer');

    const providerRadio = section?.querySelector<HTMLInputElement>('input[type="radio"][value="stats-bitsocial-net"]');
    expect(providerRadio?.checked).toBe(true);
    expect(providerRadio?.disabled).toBe(true);

    const toggle = section?.querySelector<HTMLInputElement>('#modern-settings-pure-p2p-stats');
    expect(toggle?.checked).toBe(false);

    act(() => toggle?.click());
    expect(useStatsProvidersStore.getState().usePureP2PStats).toBe(true);
    expect(localStorage.getItem(PURE_P2P_STATS_STORAGE_KEY)).toBe('true');
    expect(toggle?.checked).toBe(true);

    act(() => toggle?.click());
    expect(useStatsProvidersStore.getState().usePureP2PStats).toBe(false);
    expect(localStorage.getItem(PURE_P2P_STATS_STORAGE_KEY)).toBeNull();
    expect(toggle?.checked).toBe(false);
  });
});

describe('Modern account actions', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    signInState.available = true;
  });
  afterEach(() => {
    act(() => root.unmount());
    useSignInModalStore.getState().close();
    container.remove();
    signInState.available = false;
    signInState.signedIn = false;
  });
  const action = (label: string) =>
    [...container.querySelectorAll('#exportAccount button')].find((button) => button.textContent === label) as HTMLButtonElement | undefined;
  it('opens bare-key recovery when signed out', () => {
    act(() => root.render(createElement(GeneralSettings)));
    expect(container.textContent).not.toContain('local_account_backup_notice');
    act(() => action('import_account_key')?.click());
    expect(useSignInModalStore.getState().mode).toBe('import');
  });
  it('reminds only local accounts to back up the account key', () => {
    signInState.available = false;
    act(() => root.render(createElement(GeneralSettings)));
    const section = container.querySelector('#exportAccount')!;
    expect(section.textContent).toContain('local_account_backup_notice');
    act(() => section.querySelector<HTMLButtonElement>('button[aria-label=close]')!.click());
    expect(section.textContent).not.toContain('local_account_backup_notice');
  });
  it('shows the active service, exports the bare key and opens credential management', async () => {
    signInState.signedIn = true;
    act(() => root.render(createElement(GeneralSettings)));
    expect(container.textContent).not.toContain('local_account_backup_notice');
    expect(container.querySelector('#exportAccount')?.textContent).toContain('custom.example');
    await act(async () => action('download_account_key')?.click());
    expect(signInState.downloadAccountKey).toHaveBeenCalledOnce();
    act(() => action('edit · email / password')?.click());
    expect(useSignInModalStore.getState().mode).toBe('credentials');
  });
});
