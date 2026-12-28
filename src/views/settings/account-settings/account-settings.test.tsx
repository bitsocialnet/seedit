// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useSignInModalStore from '../../../stores/use-sign-in-modal-store';
import AccountSettings from './account-settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const hookMocks = vi.hoisted(() => ({
  deleteAccount: vi.fn(),
  exportAccount: vi.fn(),
  useAccount: vi.fn(),
}));

const persistenceMocks = vi.hoisted(() => ({ deleteAccountAfterStarterWrites: vi.fn() }));
const signInState = vi.hoisted(() => ({
  available: false,
  signedIn: false,
  email: undefined as string | undefined,
  logOut: vi.fn(),
  serviceName: 'accounts.example',
  service: { host: 'accounts.example', api: 'https://api.example/v1', settings: 'https://api.example/dashboard#security' },
  downloadAccountKey: vi.fn(async () => {}),
  forgetLocalAccount: vi.fn(async () => {}),
  removeServiceAccount: vi.fn(async () => {}),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  deleteAccount: hookMocks.deleteAccount,
  exportAccount: hookMocks.exportAccount,
  useAccount: hookMocks.useAccount,
}));
vi.mock('../../../hooks/use-sign-in', () => ({ ...signInState, useSignIn: () => signInState }));

vi.mock('../../../lib/utils/starter-account-persistence', () => persistenceMocks);

vi.mock('react-i18next', async () => {
  const ReactModule = await import('react');
  return {
    // each tagged part reads as its key and number, such as "want_to_join 2"
    Trans: ({ components, i18nKey }: { components?: Record<number, React.ReactElement>; i18nKey: string }) => {
      const parts = Object.entries(components ?? {});
      if (parts.length === 0) return ReactModule.createElement('span', null, i18nKey);
      if (parts.length === 1) return ReactModule.cloneElement(parts[0][1], {}, i18nKey);
      return ReactModule.createElement(
        'span',
        null,
        parts.map(([index, component]) => ReactModule.cloneElement(component, { key: index }, `${i18nKey} ${index}`)),
      );
    },
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

vi.mock('react-router-dom', async () => {
  const ReactModule = await import('react');
  return {
    Link: ({ children }: { children?: React.ReactNode }) => ReactModule.createElement('a', null, children),
  };
});

let root: Root;
let container: HTMLDivElement;
let alertSpy: ReturnType<typeof vi.spyOn>;

const render = () => {
  act(() => root.render(createElement(AccountSettings)));
};

const getButton = (text: string) => Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === text);

describe('AccountSettings account deletion', () => {
  let confirmSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(signInState, { available: false, signedIn: false, email: undefined });
    hookMocks.useAccount.mockReturnValue({ id: 'current-id', name: 'Account current', author: { shortAddress: 'current' } });
    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    persistenceMocks.deleteAccountAfterStarterWrites.mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    confirmSpy.mockRestore();
    alertSpy.mockRestore();
  });

  const getDeleteButton = () => getButton('delete_this_account');

  it('keeps the local key reminder across visits until dismissed for that account', () => {
    const visit = () => {
      act(() => root.render(null));
      render();
    };
    for (let i = 0; i < 5; i++) {
      visit();
      expect(container.textContent).toContain('local_account_backup_notice');
    }
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label=close]')!.click());
    visit();
    expect(container.textContent).not.toContain('local_account_backup_notice');
    hookMocks.useAccount.mockReturnValue({ id: 'other', name: 'another local account' });
    render();
    expect(container.textContent).toContain('local_account_backup_notice');
  });

  it('deletes the account through the helper that waits for its default-community writes', () => {
    render();

    act(() => getDeleteButton()?.click());

    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(persistenceMocks.deleteAccountAfterStarterWrites).toHaveBeenCalledWith('Account current');
    expect(hookMocks.deleteAccount).not.toHaveBeenCalled();
  });

  it('alerts when deleting the account fails', async () => {
    persistenceMocks.deleteAccountAfterStarterWrites.mockRejectedValue(new Error('account delete failed'));
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render();

    await act(async () => getDeleteButton()?.click());

    expect(alertSpy).toHaveBeenCalledWith('account delete failed');
    consoleErrorSpy.mockRestore();
  });
});

describe('AccountSettings with sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSignInModalStore.getState().close();
    hookMocks.useAccount.mockReturnValue({ id: 'current-id', name: 'Account 2', author: { shortAddress: 'current' } });
    signInState.logOut.mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows nothing of the generated account when signed out, only log in and sign up', () => {
    Object.assign(signInState, { available: true, signedIn: false, email: undefined });
    render();
    expect(container.textContent).not.toContain('local_account_backup_notice');

    expect(container.textContent).not.toContain('current');
    expect(getButton('download_account_backup')).toBeUndefined();
    expect(getButton('delete_this_account')).toBeUndefined();

    act(() => getButton('want_to_join 1')?.click());
    expect(useSignInModalStore.getState().mode).toBe('login');
    act(() => getButton('want_to_join 2')?.click());
    expect(useSignInModalStore.getState().mode).toBe('signup');
  });

  it('offers the key backup and credential form without changing the account service', async () => {
    Object.assign(signInState, { available: true, signedIn: true, email: 'me@example.org' });
    render();
    expect(container.textContent).toContain('accounts.example');
    const settings = container.querySelector('a[href="https://api.example/dashboard#security"]');
    expect(settings?.getAttribute('rel')).toBe('noopener noreferrer');
    await act(async () => getButton('download_account_key')?.click());
    expect(signInState.downloadAccountKey).toHaveBeenCalledOnce();
    act(() => getButton('edit · email / password')?.click());
    expect(useSignInModalStore.getState().mode).toBe('credentials');
  });
  it('uses separate confirmations for local sign-out and deleting the remote account', async () => {
    Object.assign(signInState, { available: true, signedIn: true, email: 'me@example.org' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render();
      confirm.mockReturnValueOnce(false);
      await act(async () => getButton('forget_local')?.click());
      expect(signInState.forgetLocalAccount).not.toHaveBeenCalled();
      await act(async () => getButton('forget_local')?.click());
      expect(signInState.forgetLocalAccount).toHaveBeenCalledOnce();
      expect(signInState.removeServiceAccount).not.toHaveBeenCalled();
      signInState.removeServiceAccount.mockRejectedValueOnce({ code: 'mfa_required' });
      await act(async () => getButton('delete · account (accounts.example)')?.click());
      expect(signInState.removeServiceAccount).toHaveBeenCalledOnce();
      const field = container.querySelector<HTMLInputElement>('[name=mfaCode]')!;
      field.value = '000123';
      await act(async () => {
        field.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(signInState.removeServiceAccount).toHaveBeenLastCalledWith('000123');
      expect(confirm).toHaveBeenCalledTimes(5);
    } finally {
      confirm.mockRestore();
    }
  });

  it('shows the email, the backup with why it matters, and log out when signed in', async () => {
    Object.assign(signInState, { available: true, signedIn: true, email: 'me@example.com' });
    render();
    expect(container.textContent).not.toContain('local_account_backup_notice');

    expect(container.textContent).toContain('me@example.com');
    expect(container.textContent).toContain('account_backup_notice');
    expect(getButton('download_account_backup')).toBeDefined();
    // deleting would remove only this device's copy of an account that lives on
    expect(getButton('delete_this_account')).toBeUndefined();

    await act(async () => getButton('log_out')?.click());
    expect(signInState.logOut).toHaveBeenCalledOnce();
  });
});
