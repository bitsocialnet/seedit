// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRYPTO_ADDRESS_CHECK_DELAY_MS } from '../../../hooks/use-crypto-address-setting';
import AddressSettings from './address-settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: { author: { address: 'signer-address', shortAddress: 'signer-addr' }, signer: { address: 'signer-address' } },
  setAccount: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  setAccount: testState.setAccount,
  useAccount: () => testState.account,
  useResolvedAuthorAddress: () => ({ resolvedAddress: 'signer-address', state: 'succeeded', error: undefined, chainProvider: undefined }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

let container: HTMLDivElement;
let root: Root;

const getButton = (label: string) => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === label) as HTMLButtonElement;
const isSavedShown = () => Array.from(container.querySelectorAll('span')).some((span) => span.textContent === 'saved');

const typeCryptoAddress = async (value: string) => {
  const input = container.querySelector('input[type="text"]') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

// the name is checked once typing pauses
const pauseTyping = () =>
  act(async () => {
    vi.advanceTimersByTime(CRYPTO_ADDRESS_CHECK_DELAY_MS);
  });

describe('AddressSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.account = { author: { address: 'signer-address', shortAddress: 'signer-addr' }, signer: { address: 'signer-address' } };
    vi.useFakeTimers();
    vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not show "saved" when the account write fails', async () => {
    testState.setAccount.mockRejectedValue(new Error('account write failed'));
    await act(async () => root.render(createElement(AddressSettings)));
    await typeCryptoAddress('mine.bso');
    await pauseTyping();

    await act(async () => getButton('save').click());

    expect(window.alert).toHaveBeenCalledWith('account write failed');
    expect(isSavedShown()).toBe(false);
  });

  it('shows "saved" for two seconds after a successful write', async () => {
    testState.setAccount.mockResolvedValue(undefined);
    await act(async () => root.render(createElement(AddressSettings)));
    await typeCryptoAddress('mine.bso');
    await pauseTyping();

    await act(async () => getButton('save').click());

    expect(testState.setAccount).toHaveBeenCalledWith(expect.objectContaining({ author: expect.objectContaining({ address: 'mine.bso' }) }));
    expect(isSavedShown()).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(isSavedShown()).toBe(false);
  });

  it('checks the typed name once typing pauses, without the check button', async () => {
    await act(async () => root.render(createElement(AddressSettings)));
    await typeCryptoAddress('mine.bso');
    expect(container.textContent).not.toContain('crypto_address_yours');

    await pauseTyping();
    expect(container.textContent).toContain('crypto_address_yours');
  });

  it('asks for the check before saving a name typed a moment ago', async () => {
    await act(async () => root.render(createElement(AddressSettings)));
    await typeCryptoAddress('mine.bso');

    await act(async () => getButton('save').click());
    expect(window.alert).toHaveBeenCalledWith('crypto_address_not_resolved');
    expect(testState.setAccount).not.toHaveBeenCalled();
    // the save started the check
    expect(container.textContent).toContain('crypto_address_yours');
  });

  it('does not treat a .bso name as already saved when the account stores a .eth address', async () => {
    testState.account = { author: { address: 'mine.eth', shortAddress: 'mine.eth' }, signer: { address: 'signer-address' } };
    testState.setAccount.mockResolvedValue(undefined);
    await act(async () => root.render(createElement(AddressSettings)));
    await typeCryptoAddress('mine.bso');

    await act(async () => getButton('save').click());
    expect(window.alert).toHaveBeenCalledWith('crypto_address_not_resolved');
    expect(testState.setAccount).not.toHaveBeenCalled();
    expect(isSavedShown()).toBe(false);

    await act(async () => getButton('save').click());
    expect(testState.setAccount).toHaveBeenCalledWith(expect.objectContaining({ author: expect.objectContaining({ address: 'mine.bso' }) }));
    expect(isSavedShown()).toBe(true);
  });
});
