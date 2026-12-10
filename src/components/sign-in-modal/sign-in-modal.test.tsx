// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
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

const testState = vi.hoisted(() => ({ signUp: vi.fn(), logIn: vi.fn() }));

vi.mock('../../hooks/use-sign-in', () => ({ signUp: testState.signUp, logIn: testState.logIn }));
vi.mock('react-i18next', async () => {
  const ReactModule = await import('react');
  return {
    Trans: ({ components, i18nKey }: { components?: Record<number, React.ReactElement>; i18nKey: string }) =>
      components?.[1] ? ReactModule.cloneElement(components[1], {}, i18nKey) : i18nKey,
    useTranslation: () => ({ t: (key: string) => key }),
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
    testState.signUp.mockReset().mockResolvedValue({});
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
    expect(describedBy.map((id) => document.getElementById(id)?.textContent)).toContain('password_cannot_be_reset');

    await type('email', 'me@example.com');
    await type('displayName', '  Tom  ');
    await type('password', 'correct horse');
    await submit();

    expect(testState.signUp).toHaveBeenCalledWith({ email: 'me@example.com', password: 'correct horse', displayName: 'Tom' });
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it('closes after signing up even when the profile could not be created', async () => {
    testState.signUp.mockResolvedValue({ profileError: 'host down' });
    await render('signup');
    await type('email', 'me@example.com');
    await type('displayName', 'Tom');
    await type('password', 'correct horse');
    await submit();

    expect(useSignInModalStore.getState().mode).toBeUndefined();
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

    await act(async () => fail(new Error('this email already has an account')));
    expect(query('[role="alert"]')?.textContent).toBe('this email already has an account');
    expect(query('[role="status"]')?.textContent).toBe('');
    expect(getInput('password').readOnly).toBe(false);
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
});
