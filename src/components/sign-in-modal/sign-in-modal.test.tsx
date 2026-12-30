// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { create } from 'zustand';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import SignInModal from './sign-in-modal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
}
if (!HTMLDialogElement.prototype.close) {
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
}

const useDeviceReady = create<boolean>(() => true);
const testState = vi.hoisted(() => ({
  displayName: undefined as string | undefined,
  signUp: vi.fn(),
  continueWithoutEmail: vi.fn(),
  logIn: vi.fn(),
  importAccountKey: vi.fn(),
  changeCredentials: vi.fn(),
  downloadAccountKey: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () =>
    useDeviceReady() ? { author: { displayName: testState.displayName }, signer: { privateKey: 'test-key' }, pkc: { createSigner: vi.fn() } } : undefined,
}));
vi.mock('../../hooks/use-sign-in', () => ({ ...testState, defaultAccountHost: () => 'accounts.example', KeyConflict: class extends Error {} }));
vi.mock('react-i18next', async () => {
  const ReactModule = await import('react');
  return {
    Trans: ({ components, i18nKey }: { components?: Record<number, React.ReactElement>; i18nKey: string }) =>
      components?.[1] ? ReactModule.cloneElement(components[1], {}, i18nKey) : i18nKey,
    useTranslation: () => ({ t: (key: string, options?: { date?: string }) => (options?.date ? `${key}:${options.date}` : key), i18n: { language: 'en' } }),
  };
});

let container: HTMLDivElement;
let root: Root;

const query = <T extends Element>(selector: string) => container.querySelector<T>(selector);
const getInput = (name: string) => {
  const input = query<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) throw new Error(`no ${name} field`);
  return input;
};
const type = async (name: string, value: string) => {
  const input = getInput(name);
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const submit = async () => {
  await act(async () => {
    query<HTMLFormElement>('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};
const getLabelText = (input: HTMLInputElement) => query<HTMLLabelElement>(`label[for="${input.id}"]`)?.textContent;

describe('SignInModal', () => {
  beforeEach(() => {
    useDeviceReady.setState(true);
    testState.displayName = undefined;
    testState.signUp.mockReset().mockResolvedValue({});
    testState.continueWithoutEmail.mockReset().mockResolvedValue(undefined);
    testState.changeCredentials.mockReset().mockResolvedValue({});
    testState.logIn.mockReset().mockResolvedValue(undefined);
    useSignInModalStore.getState().close();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const render = async (mode?: 'signup' | 'login') => {
    if (mode) useSignInModalStore.getState().open(mode);
    await act(async () => root.render(createElement(SignInModal, { variant: 'old' })));
  };

  it.each(['login', 'signup'] as const)('keeps the %s form usable while the device key loads', async (mode) => {
    useDeviceReady.setState(false);
    await render(mode);
    await type('email', 'test@example.org');
    await type('password', 'test-only');
    if (mode === 'signup') await type('displayName', 'Reader');
    expect(query<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
    await submit();
    expect(testState.logIn).not.toHaveBeenCalled();
    expect(testState.signUp).not.toHaveBeenCalled();
    await act(async () => useDeviceReady.setState(true));
    expect(getInput('email').value).toBe('test@example.org');
    expect(query<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(false);
    await submit();
    expect(mode === 'signup' ? testState.signUp : testState.logIn).toHaveBeenCalledOnce();
  });

  it('renders nothing until the store opens it', async () => {
    await render();
    expect(query('dialog')).toBeNull();

    await act(async () => useSignInModalStore.getState().open());
    expect(query('dialog')?.hasAttribute('open')).toBe(true);
  });

  it('signs up with labelled fields, then closes', async () => {
    await render('signup');
    const dialog = query<HTMLDialogElement>('dialog');
    expect(dialog?.getAttribute('aria-labelledby')).toBe(query('h2')?.id);
    // the account is a Bitsocial account, so it is named that way rather than as a Seedit one
    expect(query('h2')?.textContent).toBe('create_bitsocial_account');
    expect(dialog?.textContent).toContain('seedit_is_bitsocial_app');
    expect(query('button[type="submit"]')?.textContent).toBe('sign_up');
    expect(document.activeElement).toBe(getInput('email'));
    expect(getInput('email').autocomplete).toBe('email');
    expect(getInput('password').autocomplete).toBe('new-password');
    expect(getInput('password').minLength).toBe(8);
    expect(getInput('displayName').maxLength).toBe(30);
    expect(getLabelText(getInput('email'))).toBe('email');
    expect(getLabelText(getInput('displayName'))).toBe('display_name');
    expect(getLabelText(getInput('password'))).toBe('password');
    // the warning that the password cannot be reset is read with the password field
    const describedBy = getInput('password').getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(describedBy.map((id) => document.getElementById(id)?.textContent)).toContain('account_backup_notice');

    await type('email', 'me@example.com');
    await type('displayName', '  Tom  ');
    await type('password', 'correct horse');
    await submit();

    expect(testState.signUp).toHaveBeenCalledWith({ email: 'me@example.com', password: 'correct horse', displayName: 'Tom' });
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it('keeps the name an existing identity already has', async () => {
    testState.displayName = 'Before accounts';
    await render('signup');
    expect(getInput('displayName').value).toBe('Before accounts');
    await type('email', 'me@example.com');
    await type('password', 'correct horse battery');
    await submit();
    expect(testState.signUp).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Before accounts' }));
  });

  it('continues without email once there is a display name', async () => {
    await render('signup');
    const skip = [...container.querySelectorAll('button')].find((button) => button.textContent === 'continue_without_email');
    await act(async () => skip?.click());
    expect(testState.continueWithoutEmail).not.toHaveBeenCalled();
    expect(query('[role="alert"]')?.textContent).toBe('display_name_required');

    await type('displayName', ' Tom ');
    await act(async () => skip?.click());
    expect(testState.continueWithoutEmail).toHaveBeenCalledWith('Tom');
    expect(testState.signUp).not.toHaveBeenCalled();
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it('shows profile recovery without submitting a successful registration twice', async () => {
    testState.signUp.mockResolvedValue({ profileError: 'host down' });
    await render('signup');
    await type('email', 'me@example.com');
    await type('displayName', 'Tom');
    await type('password', 'correct horse');
    await submit();

    expect(query('[role=alert]')?.textContent).toContain('create_profile_failed');
    expect(query('[role=status]')?.textContent).toContain('logged_in_as');
    expect(query('form')).toBeNull();
    expect(query('a')?.getAttribute('href')).toBe('#/profile');
    expect(testState.signUp).toHaveBeenCalledOnce();
  });

  it('shows progress while working and the error when it fails, staying open', async () => {
    let fail: (error: Error) => void = () => {};
    testState.signUp.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    await render('signup');
    await type('email', 'me@example.com');
    await type('displayName', 'Tom');
    await type('password', 'correct horse');
    await submit();

    expect(query('[role="status"]')?.textContent).toBe('signing_up');
    expect(query('button[type="submit"]')?.getAttribute('aria-disabled')).toBe('true');
    expect(getInput('password').readOnly).toBe(true);
    // a second submit while working does nothing
    await submit();
    expect(testState.signUp).toHaveBeenCalledOnce();

    await act(async () => fail(Object.assign(new Error('untrusted text'), { code: 'email_taken' })));
    expect(query('[role="alert"]')?.textContent).toBe('email_taken');
    expect(query('[role="status"]')?.textContent).toBe('');
    expect(getInput('password').readOnly).toBe(false);
    expect(useSignInModalStore.getState().mode).toBe('signup');
  });

  it("says why Forge refused a newcomer's connection, with the day it has room again", async () => {
    const retryAt = Date.UTC(2027, 0, 15, 12) / 1000;
    const day = new Date(retryAt * 1000).toLocaleDateString('en', { dateStyle: 'long' });
    await render('signup');
    await type('email', 'me@example.com');
    await type('displayName', 'Tom');
    await type('password', 'correct horse');
    for (const [refusal, text] of [
      [{ code: 'connection_restricted' }, 'signup_connection_restricted'],
      [{ code: 'connection_check_unavailable' }, 'signup_connection_check_unavailable'],
      [{ code: 'address_limit', retryAt }, `signup_address_limit:${day}`],
      [{ code: 'address_limit' }, 'signup_address_limit_later'],
    ] as const) {
      testState.signUp.mockRejectedValueOnce(Object.assign(new Error('untrusted text'), refusal));
      await submit();
      expect(query('[role="alert"]')?.textContent).toBe(text);
    }
    expect(useSignInModalStore.getState().mode).toBe('signup');
  });

  it('asks for a display name that is not only spaces', async () => {
    await render('signup');
    await type('email', 'me@example.com');
    await type('displayName', '   ');
    await type('password', 'correct horse');
    await submit();

    expect(testState.signUp).not.toHaveBeenCalled();
    expect(query('[role="alert"]')?.textContent).toBe('display_name_required');
  });

  it('switches to log in, keeping the email, and logs in', async () => {
    await render('signup');
    await type('email', 'me@example.com');
    const switchButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'already_have_account');
    await act(async () => switchButton?.click());

    expect(useSignInModalStore.getState().mode).toBe('login');
    expect(query('h2')?.textContent).toBe('log_in_bitsocial_account');
    expect(query('button[type="submit"]')?.textContent).toBe('log_in');
    expect([...container.querySelectorAll('button')].some((button) => button.textContent === 'no_bitsocial_account')).toBe(true);
    expect(query('input[name="displayName"]')).toBeNull();
    expect(getInput('email').value).toBe('me@example.com');
    expect(getInput('password').autocomplete).toBe('current-password');
    expect(document.activeElement).toBe(getInput('email'));

    await type('password', 'correct horse');
    await submit();
    expect(testState.logIn).toHaveBeenCalledWith({ email: 'me@example.com', password: 'correct horse' });
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it('closes on Escape and from the close button', async () => {
    await render('login');
    await act(async () => {
      query('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(useSignInModalStore.getState().mode).toBeUndefined();

    await act(async () => useSignInModalStore.getState().open('login'));
    await act(async () => query<HTMLButtonElement>('button[aria-label="close"]')?.click());
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it.each(['login', 'credentials'] as const)('requests MFA only after a challenge for %s and allows a recovery code retry', async (mode) => {
    const action = mode === 'login' ? testState.logIn : testState.changeCredentials;
    action.mockReset().mockRejectedValueOnce({ code: 'mfa_required' }).mockRejectedValueOnce({ code: 'invalid_mfa' }).mockResolvedValueOnce({});
    useSignInModalStore.getState().open(mode);
    await render();
    await type('email', 'reader@example.org');
    await type('password', 'unique password');
    expect(query('[name=mfaCode]')).toBeNull();
    await submit();
    expect(getInput('mfaCode').autocomplete).toBe('one-time-code');
    await type('mfaCode', '001234');
    await submit();
    expect(query('[role=alert]')?.textContent).toBe('invalid_mfa');
    expect(getInput('mfaCode').value).toBe('');
    await type('mfaCode', 'ABCD-5678');
    await submit();
    expect(action).toHaveBeenLastCalledWith({ email: 'reader@example.org', password: 'unique password', mfaCode: 'ABCD-5678' });
    expect(query('dialog')).toBeNull();
  });
  it('guides a pending login back to sign-up with the existing key', async () => {
    testState.logIn.mockRejectedValueOnce({ code: 'email_unverified' });
    await render('login');
    await type('email', 'reader@example.org');
    await type('password', 'existing password');
    await submit();
    expect(query('[role=alert]')?.textContent).toBe('email_unverified');
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'no_bitsocial_account')?.click());
    expect(getInput('email').value).toBe('reader@example.org');
    expect(getInput('password').value).toBe('');
    expect(testState.signUp).not.toHaveBeenCalled();
  });
  it('passes an explicit service hostname and handles verification before closing', async () => {
    const verify = vi.fn(async () => ({}));
    testState.signUp.mockResolvedValue({ verify });
    await render('signup');
    await type('host', 'custom.example');
    expect(query('summary')?.textContent).toContain('custom.example');
    await type('email', 'tom@example.org');
    await type('displayName', 'Tom');
    await type('password', 'strong test');
    await submit();
    expect(testState.signUp).toHaveBeenCalledWith({ host: 'custom.example', email: 'tom@example.org', password: 'strong test', displayName: 'Tom' });
    expect(query('dialog')?.textContent).toContain('pending_signup');
    expect(getInput('code').autocomplete).toBe('one-time-code');
    verify.mockRejectedValueOnce({ code: 'invalid_code' });
    await type('code', 'badcode1');
    await submit();
    expect(query('[role=alert]')?.textContent).toBe('invalid_mfa');
    await act(async () => query<HTMLButtonElement>('button[name=resend]')?.click());
    expect(testState.signUp).toHaveBeenCalledTimes(2);
    expect(testState.signUp.mock.calls[1]).toEqual(testState.signUp.mock.calls[0]);
    expect(getInput('code').value).toBe('');
    await type('code', 'Ab01cDEF');
    await submit();
    expect(verify).toHaveBeenCalledWith('Ab01cDEF');
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it('imports the bare account key locally and offers an optional recovery password', async () => {
    await render('login');
    const link = [...container.querySelectorAll('button')].find((b) => b.textContent === 'import_account_key');
    await act(async () => link?.click());
    const key = 'A'.repeat(43);
    await type('key', key);
    await submit();
    expect(testState.importAccountKey).toHaveBeenCalledWith(key);
    expect(testState.changeCredentials).not.toHaveBeenCalled();
    expect(useSignInModalStore.getState().mode).toBe('credentials');
    await type('email', 'me@example.org');
    await type('password', 'new password');
    await submit();
    expect(testState.changeCredentials).toHaveBeenCalledWith({ email: 'me@example.org', password: 'new password' });
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });
});
