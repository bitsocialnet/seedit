// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TransactionNotFoundError, type EIP1193Provider, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  confirmGoldPurchase,
  findLandedGoldPayment,
  GoldPurchaseCancelledError,
  GoldPurchaseRevertedError,
  GoldPurchaseUnconfirmedError,
  GoldWalletMissingError,
  purchaseGold,
  readGoldState,
  type GoldDeployment,
  type GoldState,
} from '../lib/gold-contract';
import { removeGoldPayment, storeGoldPayment } from '../lib/gold-payment';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import { useGoldPurchase, type GoldPurchaseState } from './use-gold-purchase';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 31 zero bytes then 0x01; gold-holder.test.ts pins the two addresses this key has.
const PRIVATE_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
const HOLDER = '0xdBfdca8C361C5C77B654feb98faa3F52Ec6732Ac';
const LEGACY_HOLDER = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
const HASH = `0x${'ab'.repeat(32)}` as const;
const NEWER_HASH = `0x${'cd'.repeat(32)}` as const;
const PAID_EXPIRY = 1_900_000_000;
/** As the wallet sent it, for an account without gold. */
const SENT = { hash: HASH, expiryBefore: 0 } as const;
const PAID = { hash: HASH, expiresAt: PAID_EXPIRY };
const SECOND_ACCOUNT = {
  id: 'account-2',
  signer: { privateKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAI=' },
  ethWalletDerivation: 'hkdf-v1',
  signerSeedExposed: false,
};
const deployment: GoldDeployment = { chain: sepolia, address: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512', rpcUrls: ['http://rpc.invalid'] };
const gold: GoldState = { plans: [{ id: 0, durationSeconds: 365 * 24 * 60 * 60, priceUsdCents: 3000, quoteWei: BigInt(1000) }] };

const testState = vi.hoisted(() => ({
  account: undefined as unknown,
  signIn: { available: true, signedIn: true },
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));
vi.mock('./use-sign-in', () => ({ useSignIn: () => testState.signIn }));
// The contract client stays real except for the calls that reach a chain or a wallet.
vi.mock('../lib/gold-contract', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/gold-contract')>()),
  readGoldState: vi.fn(),
  purchaseGold: vi.fn(),
  findLandedGoldPayment: vi.fn(),
  confirmGoldPurchase: vi.fn(),
}));

let latest: GoldPurchaseState;
const Harness = () => {
  latest = useGoldPurchase(deployment);
  return null;
};

describe('useGoldPurchase', () => {
  let container: HTMLDivElement;
  let root: Root;
  // Closes the page and opens it again. What the browser stored survives, and so does memory kept outside the hook,
  // which a real reload would clear.
  const reloadPage = async () => {
    act(() => root.unmount());
    root = createRoot(container);
    await render();
  };
  // Async, so the read started by the effect settles inside act.
  const render = () => act(async () => root.render(createElement(Harness)));

  beforeEach(() => {
    testState.account = { id: 'account-1', signer: { privateKey: PRIVATE_KEY }, ethWalletDerivation: 'hkdf-v1', signerSeedExposed: false };
    testState.signIn = { available: true, signedIn: true };
    useSignInModalStore.setState({ mode: undefined });
    vi.mocked(readGoldState).mockReset().mockResolvedValue(gold);
    vi.mocked(purchaseGold).mockReset().mockResolvedValue(PAID);
    vi.mocked(confirmGoldPurchase).mockReset();
    vi.mocked(findLandedGoldPayment).mockReset().mockResolvedValue(undefined);
    localStorage.clear();
    // What a test with blocked storage left in memory.
    removeGoldPayment(deployment, HOLDER, HASH);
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
    expect(latest.isLegacyWallet).toBe(false);
  });

  it('keeps a legacy account on the wallet its posts already carry', async () => {
    testState.account = { ...(testState.account as object), ethWalletDerivation: 'legacy', signerSeedExposed: true };
    await render();

    expect(latest.holder).toBe(LEGACY_HOLDER);
  });

  // Gold cannot be moved, and restoring this account from its key gives it another address: see use-sign-in.test.tsx.
  describe('for an account on the legacy wallet', () => {
    beforeEach(() => {
      testState.account = { ...(testState.account as object), ethWalletDerivation: 'legacy', signerSeedExposed: true };
      removeGoldPayment(deployment, LEGACY_HOLDER, HASH);
    });

    it('takes no payment, neither the first one nor a renewal, and still reads the gold it has', async () => {
      await render();
      expect(latest.isLegacyWallet).toBe(true);
      await act(() => latest.buy(0));

      vi.mocked(readGoldState).mockResolvedValue({ ...gold, expiresAt: PAID_EXPIRY });
      await act(async () => latest.reload());
      expect(readGoldState).toHaveBeenLastCalledWith(deployment, LEGACY_HOLDER);
      expect(latest.gold?.expiresAt).toBe(PAID_EXPIRY);
      expect(latest.goldIsValid).toBe(true);
      await act(() => latest.buy(1));

      expect(purchaseGold).not.toHaveBeenCalled();
      expect(latest.purchase).toEqual({ status: 'idle' });
    });

    it('takes no payment after an earlier one was given up on, but can still confirm the earlier one', async () => {
      storeGoldPayment(deployment, LEGACY_HOLDER, SENT);
      await render();
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      vi.mocked(confirmGoldPurchase).mockRejectedValueOnce(new GoldPurchaseUnconfirmedError(SENT, new Error('still pending')));
      await act(() => latest.checkPayment());
      expect(confirmGoldPurchase).toHaveBeenCalledTimes(1);

      await act(() => latest.forgetPayment());
      expect(latest.purchase).toEqual({ status: 'idle' });
      await act(() => latest.buy(0));
      expect(purchaseGold).not.toHaveBeenCalled();
    });

    it('asks a signed-out visitor to sign in first, as for any other account', async () => {
      testState.signIn = { available: true, signedIn: false };
      await render();
      expect(latest.isLegacyWallet).toBe(false);
      await act(() => latest.buy(0));
      expect(purchaseGold).not.toHaveBeenCalled();
      expect(useSignInModalStore.getState().mode).toBe('signup');
    });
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
    let finish!: (paid: typeof PAID) => void;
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
      finish(PAID);
      await buying;
    });
    expect(latest.purchase).toEqual({ status: 'purchased', ...PAID });
    expect(readGoldState).toHaveBeenCalledTimes(2);
    expect(latest.gold).toEqual(renewed);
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

  it('takes one payment for two clicks that come before the box could lock', async () => {
    vi.mocked(purchaseGold).mockReturnValue(new Promise(() => {}));
    await render();
    const { buy } = latest;
    await act(async () => {
      void buy(0);
      void buy(0);
    });
    expect(purchaseGold).toHaveBeenCalledTimes(1);
  });

  it('shows the expiry the payment bought even when the read after it is answered by a node that is a block behind', async () => {
    vi.mocked(readGoldState).mockResolvedValue({ ...gold, expiresAt: 1_500_000_000 });
    await render();
    await act(() => latest.buy(0));

    expect(readGoldState).toHaveBeenCalledTimes(2);
    expect(latest.gold?.expiresAt).toBe(PAID_EXPIRY);
    expect(latest.goldIsValid).toBe(true);
  });

  // The real contract client, so that what the page passes on decides the outcome.
  it.each([
    ['right after a confirmed purchase', false, false],
    ['after a payment declined since that purchase', true, false],
    ['after leaving the page and coming back since that purchase', false, true],
  ])('keeps a renewal unconfirmed while it is pending, %s, when the node asked just before paying is a block behind', async (_when, declinesFirst, comesBack) => {
    const { purchaseGold: realPurchaseGold } = await vi.importActual<typeof import('../lib/gold-contract')>('../lib/gold-contract');
    const EXPIRY_BEFORE_BOTH = 1_800_000_000;
    vi.mocked(readGoldState).mockResolvedValue({ ...gold, expiresAt: EXPIRY_BEFORE_BOTH });
    let expiresAt = EXPIRY_BEFORE_BOTH;
    const client = {
      readContract: async ({ functionName }: { functionName: string }) => BigInt(functionName === 'expiresAt' ? expiresAt : 1),
      simulateContract: async () => ({}),
      // The error viem has for a transaction the node does not know: any other one is a failed lookup.
      getTransaction: async () => Promise.reject(new TransactionNotFoundError({ hash: NEWER_HASH })),
      getTransactionReceipt: async () => Promise.reject(new Error('not found')),
      waitForTransactionReceipt: async () => Promise.reject(new Error('timed out')),
    } as unknown as PublicClient;
    const request = async ({ method }: { method: string }) => {
      if (method === 'eth_requestAccounts') return [LEGACY_HOLDER];
      if (method === 'eth_chainId') return `0x${sepolia.id.toString(16)}`;
      // By now the node has caught up with the first purchase.
      expiresAt = PAID_EXPIRY;
      return NEWER_HASH;
    };
    await render();
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'purchased', ...PAID });
    if (declinesFirst) {
      vi.mocked(purchaseGold).mockRejectedValueOnce(Object.assign(new Error('User rejected'), { code: 4001 }));
      await act(() => latest.buy(0));
    }
    if (comesBack) {
      // The app keeps running: only the page is closed and opened again, and its read is still the stale one.
      act(() => root.unmount());
      root = createRoot(container);
      await render();
      expect(latest.purchase).toEqual({ status: 'idle' });
    }

    vi.mocked(purchaseGold).mockImplementationOnce((options) => realPurchaseGold({ ...options, client, provider: { request } as unknown as EIP1193Provider }));
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'unconfirmed', hash: NEWER_HASH, expiryBefore: PAID_EXPIRY });
    removeGoldPayment(deployment, HOLDER, NEWER_HASH);
  });

  it('keeps the later expiry when an older payment, started before the page was left, is confirmed after a newer one', async () => {
    const { purchaseGold: realPurchaseGold } = await vi.importActual<typeof import('../lib/gold-contract')>('../lib/gold-contract');
    const EXPIRY_BEFORE_ALL = 1_800_000_000;
    const LATER_EXPIRY = PAID_EXPIRY + 365 * 24 * 60 * 60;
    const THIRD_HASH = `0x${'ef'.repeat(32)}` as const;
    // Its own account: the expiry this test leaves in the hook's memory must not reach the tests around it.
    testState.account = SECOND_ACCOUNT;
    vi.mocked(readGoldState).mockResolvedValue({ ...gold, expiresAt: EXPIRY_BEFORE_ALL });
    let settleOlder: (payment: typeof PAID) => void = () => {};
    const older = new Promise<typeof PAID>((resolve) => (settleOlder = resolve));
    vi.mocked(purchaseGold).mockImplementationOnce(() => older);
    await render();
    // Not inside act: it stays pending until the older payment settles below.
    const olderRun = latest.buy(0);

    // The page is left while the older payment waits, and opened again; the newer payment is confirmed there.
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    vi.mocked(purchaseGold).mockResolvedValueOnce({ hash: NEWER_HASH, expiresAt: LATER_EXPIRY });
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'purchased', hash: NEWER_HASH, expiresAt: LATER_EXPIRY });
    await act(async () => {
      settleOlder(PAID);
      await olderRun;
    });
    // A declined payment, after which the page shows what its stale read says.
    vi.mocked(purchaseGold).mockRejectedValueOnce(Object.assign(new Error('User rejected'), { code: 4001 }));
    await act(() => latest.buy(0));

    let expiresAt = EXPIRY_BEFORE_ALL;
    const client = {
      readContract: async ({ functionName }: { functionName: string }) => BigInt(functionName === 'expiresAt' ? expiresAt : 1),
      simulateContract: async () => ({}),
      // The error viem has for a transaction the node does not know: any other one is a failed lookup.
      getTransaction: async () => Promise.reject(new TransactionNotFoundError({ hash: THIRD_HASH })),
      getTransactionReceipt: async () => Promise.reject(new Error('not found')),
      waitForTransactionReceipt: async () => Promise.reject(new Error('timed out')),
    } as unknown as PublicClient;
    const request = async ({ method }: { method: string }) => {
      if (method === 'eth_requestAccounts') return [LEGACY_HOLDER];
      if (method === 'eth_chainId') return `0x${sepolia.id.toString(16)}`;
      // By now the node has caught up with the newer payment.
      expiresAt = LATER_EXPIRY;
      return THIRD_HASH;
    };
    vi.mocked(purchaseGold).mockImplementationOnce((options) => realPurchaseGold({ ...options, client, provider: { request } as unknown as EIP1193Provider }));
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'unconfirmed', hash: THIRD_HASH, expiryBefore: LATER_EXPIRY });
  });

  describe('a payment that was sent but not confirmed', () => {
    // The wallet has sent it, then the wait for its receipt fails.
    const sendWithoutReceipt = async () => {
      vi.mocked(purchaseGold).mockImplementationOnce(async ({ onSent }) => {
        onSent?.(SENT);
        throw new GoldPurchaseUnconfirmedError(SENT, new Error('timed out'));
      });
      await act(() => latest.buy(0));
    };

    it('is not called failed, and is not paid a second time, not even after a reload', async () => {
      await render();
      await sendWithoutReceipt();
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });

      await reloadPage();
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      await act(() => latest.buy(0));
      expect(purchaseGold).toHaveBeenCalledTimes(1);
    });

    it('locks only the account that paid', async () => {
      await render();
      await sendWithoutReceipt();
      testState.account = SECOND_ACCOUNT;
      await render();
      expect(latest.purchase).toEqual({ status: 'idle' });
      await act(() => latest.buy(0));
      expect(purchaseGold).toHaveBeenCalledTimes(2);
    });

    it('is confirmed by a later check, and stays unconfirmed while the check cannot tell', async () => {
      await render();
      await sendWithoutReceipt();
      await reloadPage();

      vi.mocked(confirmGoldPurchase).mockRejectedValueOnce(new GoldPurchaseUnconfirmedError(SENT, new Error('still pending')));
      await act(() => latest.checkPayment());
      expect(confirmGoldPurchase).toHaveBeenCalledWith({ deployment, holder: HOLDER, ...SENT });
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });

      vi.mocked(confirmGoldPurchase).mockResolvedValueOnce(PAID);
      await act(() => latest.checkPayment());
      expect(latest.purchase).toEqual({ status: 'purchased', ...PAID });
      await reloadPage();
      expect(latest.purchase).toEqual({ status: 'idle' });
    });

    it('lets the account pay again once it is known to have reverted or been cancelled, or is given up on', async () => {
      await render();
      const reverted = new GoldPurchaseRevertedError(HASH);
      for (const [error, status] of [
        [reverted, { status: 'failed', error: reverted }],
        [new GoldPurchaseCancelledError(HASH), { status: 'rejected' }],
      ] as const) {
        await sendWithoutReceipt();
        vi.mocked(confirmGoldPurchase).mockRejectedValueOnce(error);
        await act(() => latest.checkPayment());
        expect(latest.purchase).toEqual(status);
      }

      await sendWithoutReceipt();
      await act(async () => latest.forgetPayment());
      expect(latest.purchase).toEqual({ status: 'idle' });
      await act(() => latest.buy(0));
      expect(latest.purchase).toEqual({ status: 'purchased', ...PAID });
    });

    it('cannot be given up on once the contract shows that it landed under another hash', async () => {
      await render();
      await sendWithoutReceipt();
      vi.mocked(findLandedGoldPayment).mockResolvedValueOnce({ expiresAt: PAID_EXPIRY });
      await act(() => latest.forgetPayment());
      expect(findLandedGoldPayment).toHaveBeenCalledWith({ deployment, holder: HOLDER, ...SENT });
      expect(latest.purchase).toEqual({ status: 'purchased', expiresAt: PAID_EXPIRY });
      expect(latest.gold?.expiresAt).toBe(PAID_EXPIRY);
      await reloadPage();
      expect(latest.purchase).toEqual({ status: 'idle' });
    });

    it('stays locked when it is given up on while the contract cannot be read', async () => {
      await render();
      await sendWithoutReceipt();
      vi.mocked(findLandedGoldPayment).mockRejectedValueOnce(new Error('HTTP request failed'));
      await act(() => latest.forgetPayment());
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      await act(() => latest.buy(0));
      expect(purchaseGold).toHaveBeenCalledTimes(1);
    });

    it('cannot be given up on, and is not paid again where it already was given up on, while its lookup fails', async () => {
      const { findLandedGoldPayment: realFindLanded } = await vi.importActual<typeof import('../lib/gold-contract')>('../lib/gold-contract');
      // The expiry is read and has not moved, so only the failed lookup says that the payment may still be pending.
      const client = {
        readContract: async () => BigInt(0),
        getTransaction: async () => Promise.reject(new Error('The request took too long to respond')),
      } as unknown as PublicClient;
      vi.mocked(findLandedGoldPayment).mockImplementation((options) => realFindLanded({ ...options, client }));
      storeGoldPayment(deployment, HOLDER, SENT);
      await render();
      await act(() => latest.forgetPayment());
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      await act(() => latest.buy(0));

      act(() => storeGoldPayment(deployment, HOLDER, { ...SENT, isGivenUp: true }));
      await reloadPage();
      expect(latest.purchase).toEqual({ status: 'idle' });
      await act(() => latest.buy(0));
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      expect(purchaseGold).not.toHaveBeenCalled();
    });

    describe('that the node still reports as pending', () => {
      // The real contract client: what it makes of the node's answers decides the outcome.
      const pendingClient = (expiresAt: number) =>
        ({
          readContract: async ({ functionName }: { functionName: string }) => BigInt(functionName === 'expiresAt' ? expiresAt : 1),
          getTransaction: async () => ({ blockNumber: null }),
          getTransactionReceipt: async () => Promise.reject(new Error('not found')),
          waitForTransactionReceipt: async () => Promise.reject(new Error('timed out')),
        }) as unknown as PublicClient;

      it('is not called confirmed, nor forgotten, when another payment for the account lands', async () => {
        const { confirmGoldPurchase: realConfirm } = await vi.importActual<typeof import('../lib/gold-contract')>('../lib/gold-contract');
        vi.mocked(purchaseGold).mockImplementationOnce(({ deployment, holder, onSent }) => {
          onSent?.(SENT);
          return realConfirm({ deployment, holder, ...SENT, client: pendingClient(PAID_EXPIRY) });
        });
        await render();
        await act(() => latest.buy(0));
        expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
        await reloadPage();
        expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      });

      it('cannot be given up on in another tab, and is not paid again where it already was given up on', async () => {
        const { findLandedGoldPayment: realFindLanded } = await vi.importActual<typeof import('../lib/gold-contract')>('../lib/gold-contract');
        vi.mocked(findLandedGoldPayment).mockImplementation((options) => realFindLanded({ ...options, client: pendingClient(0) }));
        storeGoldPayment(deployment, HOLDER, SENT);
        await render();
        await act(() => latest.forgetPayment());
        expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
        await reloadPage();
        expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });

        act(() => storeGoldPayment(deployment, HOLDER, { ...SENT, isGivenUp: true }));
        await reloadPage();
        expect(latest.purchase).toEqual({ status: 'idle' });
        await act(() => latest.buy(0));
        expect(purchaseGold).not.toHaveBeenCalled();
        expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      });
    });

    it.each(['stores the payment', 'stores nothing'])(
      'takes no second payment when the one given up on lands before the buyer pays again, where the browser %s',
      async (storage) => {
        if (storage === 'stores nothing') {
          vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('storage is blocked');
          });
        }
        await render();
        await sendWithoutReceipt();
        await act(() => latest.forgetPayment());
        if (storage === 'stores the payment') await reloadPage();
        expect(latest.purchase).toEqual({ status: 'idle' });

        // Declining the next payment does not make the first one any less able to land.
        vi.mocked(purchaseGold).mockRejectedValueOnce({ code: 4001 });
        await act(() => latest.buy(0));
        expect(purchaseGold).toHaveBeenCalledTimes(2);

        vi.mocked(findLandedGoldPayment).mockResolvedValueOnce({ expiresAt: PAID_EXPIRY });
        await act(() => latest.buy(0));
        expect(findLandedGoldPayment).toHaveBeenLastCalledWith(expect.objectContaining({ holder: HOLDER, ...SENT }));
        expect(purchaseGold).toHaveBeenCalledTimes(2);
        // A later expiry is all the page can see, whether the payment given up on landed after all or the account
        // was renewed from another device. Either way this click paid nothing, and it used to be reported as a
        // confirmed payment.
        expect(latest.purchase).toEqual({ status: 'purchased', expiresAt: PAID_EXPIRY, isEarlier: true });

        // That payment is settled, so the next one is a renewal, and this click's own.
        await act(() => latest.buy(0));
        expect(purchaseGold).toHaveBeenCalledTimes(3);
        expect(latest.purchase).not.toHaveProperty('isEarlier');
      },
    );

    it('takes no second payment while the contract cannot say whether the one given up on landed', async () => {
      await render();
      await sendWithoutReceipt();
      await act(() => latest.forgetPayment());
      vi.mocked(findLandedGoldPayment).mockRejectedValueOnce(new Error('HTTP request failed'));
      await act(() => latest.buy(0));
      expect(purchaseGold).toHaveBeenCalledTimes(1);
      expect(latest.purchase).toMatchObject({ status: 'failed', error: { message: 'HTTP request failed' } });
    });

    it('does not give up on the newer payment of another tab', async () => {
      await render();
      await sendWithoutReceipt();
      let answer!: (landed: undefined) => void;
      vi.mocked(findLandedGoldPayment).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      await act(async () => void latest.forgetPayment());
      storeGoldPayment(deployment, HOLDER, { ...SENT, hash: NEWER_HASH });
      await act(async () => answer(undefined));
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT, hash: NEWER_HASH });
    });

    it('is not forgotten when a payment another tab started meanwhile is declined in the wallet', async () => {
      await render();
      let decline!: (error: unknown) => void;
      vi.mocked(purchaseGold).mockReturnValueOnce(new Promise((_resolve, reject) => (decline = reject)));
      await act(async () => void latest.buy(0));
      // The other tab, as this one sees it: the same storage.
      storeGoldPayment(deployment, HOLDER, SENT);
      await act(async () => decline({ code: 4001 }));
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
    });

    it('is not forgotten when an older payment turns out to have been cancelled after another tab paid again', async () => {
      await render();
      await sendWithoutReceipt();
      let settle!: (error: unknown) => void;
      vi.mocked(confirmGoldPurchase).mockReturnValueOnce(new Promise((_resolve, reject) => (settle = reject)));
      await act(async () => void latest.checkPayment());
      storeGoldPayment(deployment, HOLDER, { ...SENT, hash: NEWER_HASH });
      await act(async () => settle(new GoldPurchaseCancelledError(HASH)));
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT, hash: NEWER_HASH });
    });

    it('is not forgotten when the payment before it is confirmed after another tab paid again', async () => {
      await render();
      let confirm!: (paid: typeof PAID) => void;
      vi.mocked(purchaseGold).mockImplementationOnce(({ onSent }) => {
        onSent?.(SENT);
        return new Promise((resolve) => (confirm = resolve));
      });
      await act(async () => void latest.buy(0));
      storeGoldPayment(deployment, HOLDER, { ...SENT, hash: NEWER_HASH });
      await act(async () => confirm(PAID));
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT, hash: NEWER_HASH });
    });

    it('is not forgotten where the browser refused to store it and another tab gives up on an older payment', async () => {
      const key = `seedit-gold-payment:${sepolia.id}:${deployment.address}:${HOLDER}`;
      // What another tab does: it writes the shared storage, and this tab is sent the event.
      const writeInOtherTab = (newValue: string) => {
        localStorage.setItem(key, newValue);
        act(() => void window.dispatchEvent(new StorageEvent('storage', { key, newValue })));
      };
      await render();
      let send!: () => void;
      vi.mocked(purchaseGold).mockImplementationOnce(async ({ onSent }) => {
        await new Promise<void>((resolve) => (send = resolve));
        onSent?.(SENT);
        throw new GoldPurchaseUnconfirmedError(SENT, new Error('timed out'));
      });
      await act(async () => void latest.buy(0));
      writeInOtherTab(`${NEWER_HASH}:0`);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
        throw new Error('storage is full');
      });
      await act(async () => send());
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });

      writeInOtherTab(`${NEWER_HASH}:0:given-up`);
      await reloadPage();
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      await act(() => latest.buy(0));
      expect(purchaseGold).toHaveBeenCalledTimes(1);
    });

    it('is still tracked where the browser stores nothing', async () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('storage is blocked');
      });
      await render();
      await sendWithoutReceipt();
      expect(latest.purchase).toEqual({ status: 'unconfirmed', ...SENT });
    });
  });

  describe('with a second tab open', () => {
    let otherRoot: Root;
    let other: GoldPurchaseState;
    const OtherTab = () => {
      other = useGoldPurchase(deployment);
      return null;
    };

    beforeEach(async () => {
      // Web Locks as browsers have them and jsdom does not: one holder per name, the next request waits for it, and a
      // request that must not wait gets no lock.
      const queues = new Map<string, Promise<void>>();
      const request = (name: string, ...rest: unknown[]) => {
        const callback = rest.at(-1) as (lock: { name: string } | null) => unknown;
        const { ifAvailable } = (rest.length > 1 ? rest[0] : {}) as LockOptions;
        const held = queues.get(name);
        if (held && ifAvailable) return Promise.resolve(callback(null));
        const result = (held ?? Promise.resolve()).then(() => callback({ name }));
        const released = result.then(
          () => {},
          () => {},
        );
        queues.set(name, released);
        void released.then(() => queues.get(name) === released && queues.delete(name));
        return result;
      };
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
      await render();
      otherRoot = createRoot(document.createElement('div'));
      await act(async () => otherRoot.render(createElement(OtherTab)));
    });

    afterEach(() => {
      act(() => otherRoot.unmount());
      delete (navigator as { locks?: unknown }).locks;
    });

    it('takes one payment when the second tab is asked to pay while the wallet is still asking for the first, and shows it there', async () => {
      let send!: () => void;
      let finish!: (payment: typeof PAID) => void;
      // Until the wallet has sent the payment, no record of it is there for the second tab to see.
      vi.mocked(purchaseGold).mockImplementationOnce(async ({ onSent }) => {
        await new Promise<void>((resolve) => (send = resolve));
        onSent?.(SENT);
        return new Promise((resolve) => (finish = resolve));
      });
      let buying!: Promise<void>;
      let otherBuying!: Promise<void>;
      await act(async () => {
        buying = latest.buy(0);
      });
      await act(async () => {
        otherBuying = other.buy(0);
      });
      expect(purchaseGold).toHaveBeenCalledTimes(1);
      // The wallet is asking, whichever tab asked it: a click that did nothing would look like a broken button.
      expect(other.purchase).toEqual({ status: 'pending', step: 'confirming' });

      await act(async () => {
        send();
        await otherBuying;
      });
      expect(other.purchase).toEqual({ status: 'unconfirmed', ...SENT });
      expect(purchaseGold).toHaveBeenCalledTimes(1);

      await act(async () => {
        finish(PAID);
        await buying;
      });
      expect(latest.purchase).toEqual({ status: 'purchased', ...PAID });
      // Once the first payment is over, the second tab can pay for a renewal.
      await act(() => other.buy(0));
      expect(purchaseGold).toHaveBeenCalledTimes(2);
    });

    it('lets the second tab pay when the payment was declined in the wallet of the first', async () => {
      let decline!: (error: Error) => void;
      vi.mocked(purchaseGold).mockImplementationOnce(() => new Promise((_resolve, reject) => (decline = reject)));
      let buying!: Promise<void>;
      let otherBuying!: Promise<void>;
      await act(async () => {
        buying = latest.buy(0);
      });
      await act(async () => {
        otherBuying = other.buy(0);
      });
      await act(async () => {
        decline(Object.assign(new Error('User rejected the request'), { code: 4001 }));
        await Promise.all([buying, otherBuying]);
      });
      expect(latest.purchase).toEqual({ status: 'rejected' });
      // Nothing is paid by having waited: the buyer asks again.
      expect(other.purchase).toEqual({ status: 'idle' });
      expect(purchaseGold).toHaveBeenCalledTimes(1);
      await act(() => other.buy(0));
      expect(purchaseGold).toHaveBeenCalledTimes(2);
      expect(other.purchase).toEqual({ status: 'purchased', ...PAID });
    });

    it('says that it failed, asks for no payment and can try again when the browser refuses the lock', async () => {
      const refuse = vi.fn(async () => {
        throw new Error('The operation is insecure.');
      });
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: refuse } });
      await act(() => latest.buy(0));
      expect(latest.purchase).toMatchObject({ status: 'failed', error: expect.objectContaining({ message: 'The operation is insecure.' }) });
      expect(purchaseGold).not.toHaveBeenCalled();

      delete (navigator as { locks?: unknown }).locks;
      await act(() => latest.buy(0));
      expect(latest.purchase).toEqual({ status: 'purchased', ...PAID });
    });
  });

  it("shows a payment's result only to the account that paid", async () => {
    await render();
    await act(() => latest.buy(0));
    expect(latest.purchase).toEqual({ status: 'purchased', ...PAID });

    // Logging out and in as another account keeps the gold page mounted.
    testState.account = SECOND_ACCOUNT;
    await render();
    expect(latest.holder).toBeDefined();
    expect(latest.holder).not.toBe(HOLDER);
    expect(latest.purchase).toEqual({ status: 'idle' });
  });

  it("keeps one account's payment locked when another account's payment ends", async () => {
    const finish: Record<string, (paid: typeof PAID) => void> = {};
    vi.mocked(purchaseGold).mockImplementation(({ holder, onStep }) => {
      onStep?.('mining');
      return new Promise((resolve) => (finish[holder] = resolve));
    });
    await render();
    await act(async () => void latest.buy(0));

    testState.account = SECOND_ACCOUNT;
    await render();
    await act(async () => void latest.buy(0));
    await act(async () => finish[HOLDER](PAID));

    expect(latest.purchase).toEqual({ status: 'pending', step: 'mining' });
    await act(async () => void latest.buy(0));
    expect(purchaseGold).toHaveBeenCalledTimes(2);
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
