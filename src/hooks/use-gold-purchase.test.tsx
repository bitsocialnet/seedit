// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { sepolia } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GoldPurchaseCancelledError,
  GoldPurchaseRevertedError,
  GoldPurchaseUnconfirmedError,
  GoldWalletMissingError,
  purchaseGold,
  readGoldState,
  type GoldDeployment,
  type GoldState,
} from '../lib/gold-contract';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import { useGoldPurchase, type GoldPurchaseState } from './use-gold-purchase';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 31 zero bytes then 0x01; gold-holder.test.ts pins the two addresses this key has.
const PRIVATE_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
const HOLDER = '0xdBfdca8C361C5C77B654feb98faa3F52Ec6732Ac';
const LEGACY_HOLDER = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
const HASH = `0x${'ab'.repeat(32)}` as const;
const deployment: GoldDeployment = { chain: sepolia, address: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512', rpcUrls: ['http://rpc.invalid'] };
const gold: GoldState = { plans: [{ id: 0, durationSeconds: 365 * 24 * 60 * 60, priceUsdCents: 3000, quoteWei: BigInt(1000) }] };

const testState = vi.hoisted(() => ({
  account: undefined as unknown,
  signIn: { available: true, signedIn: true },
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));
vi.mock('./use-sign-in', () => ({ useSignIn: () => testState.signIn }));
// The contract client stays real except for the two calls that reach a chain or a wallet.
vi.mock('../lib/gold-contract', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/gold-contract')>()),
  readGoldState: vi.fn(),
  purchaseGold: vi.fn(),
}));

let latest: GoldPurchaseState;
const Harness = () => {
  latest = useGoldPurchase(deployment);
  return null;
};

describe('useGoldPurchase', () => {
  let container: HTMLDivElement;
  let root: Root;
  // Async, so the read started by the effect settles inside act.
  const render = () => act(async () => root.render(createElement(Harness)));

  beforeEach(() => {
    testState.account = { id: 'account-1', signer: { privateKey: PRIVATE_KEY }, ethWalletDerivation: 'hkdf-v1', signerSeedExposed: false };
    testState.signIn = { available: true, signedIn: true };
    useSignInModalStore.setState({ mode: undefined });
    vi.mocked(readGoldState).mockReset().mockResolvedValue(gold);
    vi.mocked(purchaseGold).mockReset().mockResolvedValue(HASH);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
  });

  it("reads the contract for the address of the account's built-in wallet, whatever author.wallets.eth says", async () => {
    testState.account = { ...(testState.account as object), author: { wallets: { eth: { address: '0x0000000000000000000000000000000000000001' } } } };
    await render();

    expect(latest.holder).toBe(HOLDER);
    expect(readGoldState).toHaveBeenCalledWith(deployment, HOLDER);
    expect(latest.gold).toBe(gold);
    expect(latest.needsSignIn).toBe(false);
  });

  it('keeps a legacy account on the wallet its posts already carry', async () => {
    testState.account = { ...(testState.account as object), ethWalletDerivation: 'legacy', signerSeedExposed: true };
    await render();

    expect(latest.holder).toBe(LEGACY_HOLDER);
  });

  it('issues nothing to the guest key of a signed-out device: it reads only the prices, and paying opens sign-up instead', async () => {
    testState.signIn = { available: true, signedIn: false };
    await render();

    expect(latest.needsSignIn).toBe(true);
    expect(latest.holder).toBeUndefined();
    expect(readGoldState).toHaveBeenCalledWith(deployment, undefined);
    await act(() => latest.buy(0));
    expect(purchaseGold).not.toHaveBeenCalled();
    expect(latest.purchase).toEqual({ status: 'idle' });
    expect(useSignInModalStore.getState().mode).toBe('signup');
  });

  it('needs no sign-in where the account is a local key, on an own node', async () => {
    testState.signIn = { available: false, signedIn: false };
    await render();

    expect(latest.needsSignIn).toBe(false);
    expect(latest.holder).toBe(HOLDER);
    await act(() => latest.buy(0));
    expect(purchaseGold).toHaveBeenCalledTimes(1);
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it('pays for the chosen plan to the holder, reports each step, then reads the new expiry', async () => {
    let finish!: (hash: typeof HASH) => void;
    vi.mocked(purchaseGold).mockImplementation(({ onStep }) => {
      onStep?.('confirming');
      return new Promise((resolve) => (finish = resolve));
    });
    await render();

    let buying!: Promise<void>;
    await act(async () => {
      buying = latest.buy(1);
    });
    expect(purchaseGold).toHaveBeenCalledWith(expect.objectContaining({ deployment, holder: HOLDER, planId: 1 }));
    expect(latest.purchase).toEqual({ status: 'pending', step: 'confirming' });

    // A second click while the wallet is open must not start a second payment.
    await act(() => latest.buy(1));
    expect(purchaseGold).toHaveBeenCalledTimes(1);

    const renewed: GoldState = { ...gold, expiresAt: 1_900_000_000 };
    vi.mocked(readGoldState).mockResolvedValue(renewed);
    await act(async () => {
      finish(HASH);
      await buying;
    });
    expect(latest.purchase).toEqual({ status: 'purchased', hash: HASH });
    expect(readGoldState).toHaveBeenCalledTimes(2);
    expect(latest.gold).toBe(renewed);
    expect(latest.goldIsValid).toBe(true);
  });

  it('says whether the gold it read is still valid: not without gold, and not past its expiry', async () => {
    await render();
    expect(latest.goldIsValid).toBe(false);

    vi.mocked(readGoldState).mockResolvedValue({ ...gold, expiresAt: Math.floor(Date.now() / 1000) - 60 });
    await act(async () => latest.reload());
    expect(latest.gold?.expiresAt).toBeDefined();
    expect(latest.goldIsValid).toBe(false);

    vi.mocked(readGoldState).mockResolvedValue({ ...gold, expiresAt: Math.floor(Date.now() / 1000) + 3600 });
    await act(async () => latest.reload());
    expect(latest.goldIsValid).toBe(true);
  });

  it('tells a missing wallet, a payment declined in the wallet and a failed or reverted one apart', async () => {
    await render();

    vi.mocked(purchaseGold).mockRejectedValueOnce(new GoldWalletMissingError());
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'no-wallet' });

    vi.mocked(purchaseGold).mockRejectedValueOnce(Object.assign(new Error('wrapped'), { cause: { code: 4001 } }));
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'rejected' });

    // Cancelled later, by replacing the pending transaction in the wallet.
    vi.mocked(purchaseGold).mockRejectedValueOnce(new GoldPurchaseCancelledError(HASH));
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'rejected' });

    const reverted = new GoldPurchaseRevertedError(HASH);
    vi.mocked(purchaseGold).mockRejectedValueOnce(reverted);
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'failed', error: reverted });

    vi.mocked(purchaseGold).mockRejectedValueOnce('insufficient funds');
    await act(() => latest.buy(0));
    expect(latest.purchase).toMatchObject({ status: 'failed', error: { message: 'insufficient funds' } });
    // None of them is a purchase, so the expiry is not read again.
    expect(readGoldState).toHaveBeenCalledTimes(1);
  });

  it('keeps a payment that was sent but not confirmed apart from a failed one, and does not pay a second time', async () => {
    await render();

    vi.mocked(purchaseGold).mockRejectedValueOnce(new GoldPurchaseUnconfirmedError(HASH, new Error('timed out')));
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'unconfirmed', hash: HASH });

    // The first transaction can still be included, so paying again could charge twice.
    await act(() => latest.buy(0));
    expect(purchaseGold).toHaveBeenCalledTimes(1);
  });

  it("shows a payment's result only to the account that paid", async () => {
    await render();
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'purchased', hash: HASH });

    // Logging out and in as another account keeps the gold page mounted.
    testState.account = {
      id: 'account-2',
      signer: { privateKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAI=' },
      ethWalletDerivation: 'hkdf-v1',
      signerSeedExposed: false,
    };
    await render();
    expect(latest.holder).toBeDefined();
    expect(latest.holder).not.toBe(HOLDER);
    expect(latest.purchase).toEqual({ status: 'idle' });
  });

  it('reports a failed read and reads again on reload', async () => {
    vi.mocked(readGoldState).mockRejectedValueOnce(new Error('rpc down'));
    await render();
    expect(latest.gold).toBeUndefined();
    expect(latest.loadError?.message).toBe('rpc down');

    await act(async () => latest.reload());
    expect(latest.loadError).toBeUndefined();
    expect(latest.gold).toBe(gold);
  });
});
