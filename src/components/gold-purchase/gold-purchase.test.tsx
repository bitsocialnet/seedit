// @vitest-environment jsdom

import * as React from 'react';
import { Fragment, cloneElement, createElement, isValidElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { BaseError, ContractFunctionExecutionError, ContractFunctionRevertedError, encodeErrorResult } from 'viem';
import { sepolia } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../public/translations/en/default.json';
import type { GoldPurchaseState } from '../../hooks/use-gold-purchase';
import { goldAbi, type GoldDeployment } from '../../lib/gold-contract';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import GoldPurchase, { type GoldPurchaseClasses } from './gold-purchase';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const strings = en as Record<string, string>;
const HOLDER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const HASH = `0x${'ab'.repeat(32)}` as const;
const YEAR = 365 * 24 * 60 * 60;
const deployment: GoldDeployment = { chain: sepolia, address: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512', rpcUrls: ['http://rpc.invalid'] };
const classes: GoldPurchaseClasses = {
  box: 'box',
  address: 'address',
  valid: 'valid',
  expired: 'expired',
  payButton: 'payButton',
  textButton: 'textButton',
  retryButton: 'retryButton',
  notice: 'notice',
  currentStep: 'currentStep',
  doneStep: 'doneStep',
  upcomingStep: 'upcomingStep',
};

const buy = vi.fn(async () => {});
const reload = vi.fn();
const checkPayment = vi.fn(async () => {});
const forgetPayment = vi.fn(async () => {});
let hookState: GoldPurchaseState;

vi.mock('../../hooks/use-gold-purchase', () => ({ useGoldPurchase: () => hookState }));
// No deployment is configured, whatever a developer's .env says; the tests that need one pass it.
vi.mock('../../lib/gold-contract', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/gold-contract')>()),
  GOLD_DEPLOYMENT: undefined,
}));

// Renders the English string of a Trans key with its numbered components, as react-i18next does.
const renderTransTemplate = (template: string, components: Record<string, React.ReactElement>, keyPrefix = 'trans'): React.ReactNode => {
  const match = template.match(/<(\w+)>([^<]*)<\/\1>/);
  if (!match || match.index === undefined) return template;
  const [, name, inner] = match;
  const component = components[name];
  return createElement(
    Fragment,
    {},
    template.slice(0, match.index),
    isValidElement(component) ? cloneElement(component, { key: `${keyPrefix}-${name}` }, inner) : inner,
    renderTransTemplate(template.slice(match.index + match[0].length), components, `${keyPrefix}-after`),
  );
};

vi.mock('react-i18next', () => ({
  Trans: ({ components, i18nKey }: { components: Record<string, React.ReactElement>; i18nKey: string }) =>
    createElement(Fragment, {}, renderTransTemplate(strings[i18nKey] ?? i18nKey, components)),
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, values: Record<string, unknown> = {}) => (strings[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values[name])),
  }),
}));

const loadedState = (overrides: Partial<GoldPurchaseState> = {}): GoldPurchaseState => ({
  needsSignIn: false,
  holder: HOLDER,
  isLegacyWallet: false,
  goldIsValid: false,
  gold: {
    plans: [
      { id: 0, durationSeconds: YEAR, priceUsdCents: 3000, quoteWei: BigInt('10000000000000000') },
      { id: 1, durationSeconds: 3 * YEAR, priceUsdCents: 6000, quoteWei: BigInt('20000000000000000') },
    ],
  },
  reload,
  purchase: { status: 'idle' },
  buy,
  checkPayment,
  forgetPayment,
  ...overrides,
});

let container: HTMLDivElement;
let root: Root;

const render = async (state: GoldPurchaseState, props: { deployment?: GoldDeployment } = { deployment }) => {
  hookState = state;
  await act(async () => {
    root.render(createElement(MemoryRouter, {}, createElement(GoldPurchase, { classes, ...props })));
  });
};

const buttonNamed = (name: string) => [...container.querySelectorAll('button')].find((button) => button.textContent === name)!;

describe('GoldPurchase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSignInModalStore.setState({ mode: undefined });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows the holder, the backup warning and the plans, and buys the chosen plan', async () => {
    await render(loadedState());

    expect(container.textContent).toContain(HOLDER);
    // The warning names where the backup is made and links there.
    expect(container.textContent).toContain('Download your account key in settings before paying.');
    expect(container.querySelector('a[href="/settings#exportAccount"]')?.textContent).toBe('settings');
    expect(container.textContent).toContain('Sepolia');
    expect(container.textContent).toContain('365 days for $30 (about 0.0100 ETH)');
    expect(container.textContent).toContain('1095 days for $60 (about 0.0200 ETH)');
    expect(container.textContent).not.toContain(strings.gold_buy_legacy_wallet);

    const radios = container.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    expect(radios[0].checked).toBe(true);
    await act(async () => radios[1].click());
    await act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    expect(buy).toHaveBeenCalledWith(1);
  });

  // Seedit-specific: a signed-out device only has a guest key, so nothing is issued to it.
  it('asks a signed-out visitor to log in or sign up, without an address or a backup warning to act on', async () => {
    await render(loadedState({ needsSignIn: true, holder: undefined }));

    expect(container.textContent).toContain('Log in or sign up to buy it.');
    expect(container.textContent).not.toContain('Download your account key');
    expect(container.querySelector('code')).toBeNull();
    // The prices are public, so they are shown; the hook turns a payment into a sign-up.
    expect(container.textContent).toContain('365 days for $30 (about 0.0100 ETH)');

    await act(async () => buttonNamed('Log in').click());
    expect(useSignInModalStore.getState().mode).toBe('login');
    await act(async () => buttonNamed('sign up').click());
    expect(useSignInModalStore.getState().mode).toBe('signup');
  });

  it('says whether existing gold is valid or expired', async () => {
    await render(loadedState({ gold: { plans: [], expiresAt: Math.floor(Date.now() / 1000) + YEAR }, goldIsValid: true }));
    expect(container.querySelector('.valid')?.textContent).toContain('valid until');
    expect(container.querySelector('.expired')).toBeNull();

    // Local noon, so the day shown is the same in every time zone.
    await render(loadedState({ gold: { plans: [], expiresAt: Math.floor(new Date(2023, 10, 14, 12).getTime() / 1000) } }));
    expect(container.querySelector('.expired')?.textContent).toContain('expired on November 14, 2023');
  });

  describe('for an account on the legacy wallet', () => {
    const YEAR_AHEAD = Math.floor(Date.now() / 1000) + YEAR;
    const legacyState = (overrides: Partial<GoldPurchaseState> = {}) => loadedState({ isLegacyWallet: true, ...overrides });

    it.each<[string, Partial<GoldPurchaseState>]>([
      ['has no gold', {}],
      ['has gold', { gold: { plans: loadedState().gold!.plans, expiresAt: YEAR_AHEAD }, goldIsValid: true }],
      ['has an unconfirmed payment', { purchase: { status: 'unconfirmed', hash: HASH, expiryBefore: 0 } }],
      ['has gold that just arrived', { purchase: { status: 'purchased', hash: HASH, expiresAt: YEAR_AHEAD } }],
      ['cannot be read', { gold: undefined, loadError: new Error('rpc down') }],
    ])('says why gold is not sold for it in place of the pay controls when it %s', async (_name, overrides) => {
      await render(legacyState(overrides));
      expect(container.textContent).toContain(strings.gold_buy_legacy_wallet);
      expect(container.querySelector('form')).toBeNull();
      expect(buttonNamed(strings.gold_buy_button)).toBeUndefined();
      expect(buttonNamed(strings.gold_buy_forget_payment)).toBeUndefined();
      // A key backup does not keep its gold, and nothing is issued to the address.
      expect(container.textContent).not.toContain('Download your account key');
      expect(container.querySelector('code')).toBeNull();
      expect(buy).not.toHaveBeenCalled();
    });

    it('keeps showing the gold it has, without offering to buy again', async () => {
      const expiresAt = Math.floor(new Date(2030, 10, 14, 12).getTime() / 1000);
      await render(legacyState({ gold: { plans: [], expiresAt }, goldIsValid: true }));
      expect(container.querySelector('.valid')?.textContent).toContain('November 14, 2030');
      expect(container.textContent).not.toContain('Buying again');

      await render(legacyState({ gold: { plans: [], expiresAt } }));
      expect(container.querySelector('.expired')?.textContent).toContain('November 14, 2030');
      expect(container.textContent).not.toContain('Buying again');
    });

    it('offers a retry when the gold it may have cannot be read', async () => {
      await render(legacyState({ gold: undefined, loadError: new Error('rpc down') }));
      await act(async () => container.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('can still look for a payment that was already sent', async () => {
      await render(legacyState({ purchase: { status: 'unconfirmed', hash: HASH, expiryBefore: 0 } }));
      await act(async () => buttonNamed(strings.gold_buy_check_again).click());
      expect(checkPayment).toHaveBeenCalledTimes(1);
    });
  });

  it('locks the form while a payment is pending and shows its step', async () => {
    await render(loadedState({ purchase: { status: 'pending', step: 'confirming' } }));
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    expect(container.querySelector<HTMLFieldSetElement>('fieldset')!.disabled).toBe(true);
    const steps = [...container.querySelectorAll('[role="status"] li')];
    expect(steps.map((step) => step.textContent)).toEqual([
      'Connecting to your wallet',
      'Confirm the payment in your wallet',
      'Waiting for the transaction to be included',
    ]);
    expect(steps.findIndex((step) => step.getAttribute('aria-current') === 'step')).toBe(1);
    expect(steps.map((step) => step.className)).toEqual(['doneStep', 'currentStep', 'upcomingStep']);
  });

  it('links the transaction after a purchase and reports failures as alerts', async () => {
    await render(loadedState({ purchase: { status: 'purchased', hash: HASH, expiresAt: Math.floor(Date.now() / 1000) + YEAR } }));
    expect(container.querySelector<HTMLAnchorElement>('[role="status"] a')?.href).toBe(`https://sepolia.etherscan.io/tx/${HASH}`);
    expect(container.querySelector('[role="status"]')?.textContent).toContain(strings.gold_buy_success);

    // The expiry read after the payment moves into the confirmation, and is not repeated above the form.
    await render(
      loadedState({
        gold: { plans: [], expiresAt: Math.floor(Date.now() / 1000) + YEAR },
        goldIsValid: true,
        purchase: { status: 'purchased', hash: HASH, expiresAt: Math.floor(Date.now() / 1000) + YEAR },
      }),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain('valid until');
    expect(container.textContent!.split('valid until')).toHaveLength(2);

    // A payment that landed under a hash this device never saw has no transaction to link.
    await render(loadedState({ purchase: { status: 'purchased', expiresAt: Math.floor(Date.now() / 1000) + YEAR } }));
    expect(container.querySelector('[role="status"]')?.textContent).toContain(strings.gold_buy_success);
    expect(container.querySelector('[role="status"] a')).toBeNull();

    // A click that found an earlier payment paid nothing, and is not shown as a payment that was confirmed.
    await render(loadedState({ purchase: { status: 'purchased', expiresAt: Math.floor(Date.now() / 1000) + YEAR, isEarlier: true } }));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('An earlier payment for your seedit gold was confirmed. Nothing was paid now.');
    expect(container.querySelector('[role="status"]')?.textContent).not.toContain(strings.gold_buy_success);

    await render(loadedState({ purchase: { status: 'no-wallet' } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(strings.gold_buy_no_wallet);

    await render(loadedState({ purchase: { status: 'rejected' } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(strings.gold_buy_rejected);

    await render(loadedState({ purchase: { status: 'failed', error: new Error('insufficient funds') } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('The payment failed: insufficient funds');

    // The wallet library's errors carry the request, the calldata and a docs link after their first sentence.
    const walletLibraryError = new BaseError('Not enough ETH for the payment.', {
      metaMessages: ['Request Arguments:', '  data: 0x8de93222'],
      docsPath: '/docs/contract/writeContract',
    });
    await render(loadedState({ purchase: { status: 'failed', error: walletLibraryError } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('The payment failed: Not enough ETH for the payment.');

    // The contract's refusal of a renewal too far ahead, as the simulation before the payment reports it.
    const data = encodeErrorResult({ abi: goldAbi, errorName: 'PrepaidLimitExceeded', args: [BigInt(2), BigInt(1)] });
    const refused = new ContractFunctionExecutionError(new ContractFunctionRevertedError({ abi: goldAbi, functionName: 'purchase', data }), {
      abi: goldAbi,
      functionName: 'purchase',
      args: [HOLDER, BigInt(1)],
    });
    await render(loadedState({ purchase: { status: 'failed', error: refused } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(strings.gold_buy_prepaid_limit);
  });

  it('says a sent payment is not confirmed yet, links it, and keeps the form locked so it is not paid twice', async () => {
    await render(loadedState({ purchase: { status: 'unconfirmed', hash: HASH, expiryBefore: 0 } }));
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(strings.gold_buy_unconfirmed);
    expect(alert?.querySelector('a')?.href).toBe(`https://sepolia.etherscan.io/tx/${HASH}`);
    expect(container.querySelector('fieldset')?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);

    // The ways out of the lock: look for the transaction again, or say it will never be included.
    await act(async () => buttonNamed(strings.gold_buy_check_again).click());
    expect(checkPayment).toHaveBeenCalledTimes(1);
    expect(forgetPayment).not.toHaveBeenCalled();
    await act(async () => buttonNamed(strings.gold_buy_forget_payment).click());
    expect(forgetPayment).toHaveBeenCalledTimes(1);
  });

  it('offers a retry when the prices cannot be read', async () => {
    await render(loadedState({ gold: undefined, loadError: new Error('rpc down') }));
    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(strings.gold_buy_load_failed);
    await act(async () => container.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
    expect(reload).toHaveBeenCalled();
  });

  // Seedit-specific: the page loads this box for any configured deployment id, so an unusable one must say so.
  it('says the prices cannot be loaded, and offers nothing to pay, when the configured deployment is unusable', async () => {
    await render(loadedState({ gold: undefined }), {});
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(strings.gold_buy_load_failed);
    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('button')).toBeNull();
  });
});
