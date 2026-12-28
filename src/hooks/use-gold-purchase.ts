import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { Address } from 'viem';
import {
  confirmGoldPurchase,
  findLandedGoldPayment,
  GoldPurchaseCancelledError,
  GoldPurchaseUnconfirmedError,
  GoldWalletMissingError,
  isUserRejection,
  purchaseGold,
  readGoldState,
  type GoldDeployment,
  type GoldPayment,
  type GoldPurchaseStep,
  type GoldState,
} from '../lib/gold-contract';
import { getGoldHolderAddress, isLegacyWalletAccount } from '../lib/gold-holder';
import {
  giveUpGoldPayment,
  parseGoldPayment,
  readGoldPayment,
  removeGoldPayment,
  storeGoldPayment,
  subscribeToGoldPayments,
  withGoldPaymentLock,
  type SentGoldPayment,
} from '../lib/gold-payment';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import { useSignIn } from './use-sign-in';

/**
 * The expiry each confirmed payment bought. Kept apart from the status, which a later payment replaces, and outside
 * the hook, so that leaving the page and coming back does not forget it.
 */
const confirmedExpiries = new Map<string, number>();
const getConfirmedExpiryKey = ({ chain, address }: GoldDeployment, holder: Address) => `${chain.id}:${address}:${holder}`;

export type GoldPurchaseStatus =
  | { status: 'idle' }
  | { status: 'pending'; step: GoldPurchaseStep }
  /** `isEarlier` when a click on Pay found the gold already paid for and asked the wallet for nothing. */
  | ({ status: 'purchased'; isEarlier?: true } & GoldPayment)
  /** Sent, but its receipt could not be read. It can still be included, so it must not be paid a second time. */
  | ({ status: 'unconfirmed' } & SentGoldPayment)
  | { status: 'no-wallet' }
  | { status: 'rejected' }
  | { status: 'failed'; error: Error };

export interface GoldPurchaseState {
  /**
   * Signed out on the default host, the device only has a guest key that logging in replaces, and nothing can be
   * published with it. Gold is not issued to it: paying asks for an account first.
   */
  needsSignIn: boolean;
  /** The address that receives the gold: the account's built-in wallet. Undefined while `needsSignIn`. */
  holder?: Address;
  /** Restoring this account elsewhere would lose its gold, so no payment is taken from it. False while `needsSignIn`. */
  isLegacyWallet: boolean;
  /** Undefined while the first read is in flight. */
  gold?: GoldState;
  /** The account's gold had not expired when it was read. */
  goldIsValid: boolean;
  loadError?: Error;
  reload: () => void;
  purchase: GoldPurchaseStatus;
  buy: (planId: number) => Promise<void>;
  /** Looks again for an unconfirmed payment. */
  checkPayment: () => Promise<void>;
  /** Gives up on an unconfirmed payment that the buyer says will never be included, so that they can pay again unless their gold shows that it was. */
  forgetPayment: () => Promise<void>;
}

const IDLE: GoldPurchaseStatus = { status: 'idle' };

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/** How a payment ended. */
const settlePayment = async (payment: Promise<GoldPayment & { isEarlier?: true }>): Promise<GoldPurchaseStatus> => {
  try {
    return { status: 'purchased', ...(await payment) };
  } catch (error) {
    if (error instanceof GoldWalletMissingError) return { status: 'no-wallet' };
    if (isUserRejection(error) || error instanceof GoldPurchaseCancelledError) return { status: 'rejected' };
    if (error instanceof GoldPurchaseUnconfirmedError) {
      console.warn('Could not confirm the seedit gold payment', error.payment.hash, error.receiptError);
      return { status: 'unconfirmed', ...error.payment };
    }
    console.error('Failed to purchase seedit gold', error);
    return { status: 'failed', error: asError(error) };
  }
};

/** Reads what the gold contract sells and what this account holds, and pays for a plan with the browser wallet. */
export const useGoldPurchase = (deployment: GoldDeployment): GoldPurchaseState => {
  const account = useAccount();
  const { available, signedIn } = useSignIn();
  const openSignIn = useSignInModalStore((state) => state.open);
  const needsSignIn = available && !signedIn;
  const holder = needsSignIn ? undefined : getGoldHolderAddress(account);
  const isLegacyWallet = !needsSignIn && isLegacyWalletAccount(account);
  const [loaded, setLoaded] = useState<{ key: string; gold?: GoldState; valid?: boolean; error?: Error }>();
  const [reloadCount, setReloadCount] = useState(0);
  // A payment's steps and result belong to the account that paid: another account on the same page starts idle, and
  // may pay for itself while the first payment is still on its way.
  const [payments, setPayments] = useState<Partial<Record<Address, GoldPurchaseStatus>>>({});
  const payment = (holder && payments[holder]) ?? IDLE;
  // A payment sent before a reload, or by another tab, is still to be confirmed.
  const sentPayment = parseGoldPayment(useSyncExternalStore(subscribeToGoldPayments, () => readGoldPayment(deployment, holder)));
  const purchase: GoldPurchaseStatus = sentPayment && !sentPayment.isGivenUp && payment.status !== 'pending' ? { status: 'unconfirmed', ...sentPayment } : payment;

  // A result read for another account or an earlier reload is stale, so it reads as still loading.
  const key = `${holder}:${reloadCount}`;
  const current = loaded?.key === key ? loaded : undefined;

  // Contract state is outside the Bitsocial protocol, so no bitsocial-react-hooks hook supplies it.
  useEffect(() => {
    let cancelled = false;
    readGoldState(deployment, holder).then(
      (gold) => !cancelled && setLoaded({ key, gold, valid: gold.expiresAt !== undefined && gold.expiresAt > Date.now() / 1000 }),
      (error) => !cancelled && setLoaded({ key, error: asError(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [deployment, holder, key]);

  const reload = () => setReloadCount((count) => count + 1);

  // The status only blocks a second click once it has rendered, so the lock is kept apart from it.
  const paying = useRef(new Set<Address>());
  const run = async (payer: Address, pay: (onStatus: (status: GoldPurchaseStatus) => void) => Promise<GoldPurchaseStatus>) => {
    if (paying.current.has(payer)) return;
    paying.current.add(payer);
    const onStatus = (status: GoldPurchaseStatus) => setPayments((current) => ({ ...current, [payer]: status }));
    const result = await pay(onStatus);
    paying.current.delete(payer);
    onStatus(result);
    if (result.status === 'purchased') {
      // Only ever raised: a payment started before the page was left can be confirmed after a newer one.
      const key = getConfirmedExpiryKey(deployment, payer);
      confirmedExpiries.set(key, Math.max(confirmedExpiries.get(key) ?? 0, result.expiresAt));
      reload();
    }
    return result;
  };

  const buy = async (planId: number) => {
    if (needsSignIn) return openSignIn('signup');
    if (!holder || isLegacyWallet || purchase.status === 'unconfirmed') return;
    let settling: SentGoldPayment | undefined;
    const result = await run(holder, async (onStatus) => {
      let paid: Promise<GoldPurchaseStatus> | undefined;
      const ask = () =>
        new Promise<void>((answered) => {
          // Read under the lock: the tab that held it before can have sent a payment meanwhile. A payment given up on
          // can still have landed since: a replacement may have been pending back then.
          const givenUp = parseGoldPayment(readGoldPayment(deployment, holder));
          if (givenUp && !givenUp.isGivenUp) return answered();
          const pay = async () => {
            if (givenUp) {
              onStatus({ status: 'pending', step: 'connecting' });
              const landed = await findLandedGoldPayment({ deployment, holder, ...givenUp });
              settling = landed && givenUp;
              // A later expiry does not say which payment brought it, so this click is not reported as a payment
              // that was confirmed: it paid nothing.
              if (landed) return { ...landed, isEarlier: true as const };
            }
            return purchaseGold({
              deployment,
              holder,
              planId,
              expiryKnown: Math.max(gold?.expiresAt ?? 0, confirmedExpiries.get(getConfirmedExpiryKey(deployment, holder)) ?? 0),
              onStep: (step) => onStatus({ status: 'pending', step }),
              onSent: (payment) => {
                settling = payment;
                storeGoldPayment(deployment, holder, payment);
                answered();
              },
            });
          };
          paid = settlePayment(pay()).finally(answered);
        });
      try {
        // While another tab is asking the wallet, this one waits for the answer and pays nothing: the buyer sees what
        // came of it, and asks again if it was nothing.
        await withGoldPaymentLock(deployment, holder, ask, () => onStatus({ status: 'pending', step: 'confirming' }));
      } catch (error) {
        return { status: 'failed', error: asError(error) };
      }
      return paid ?? IDLE;
    });
    if (settling && result && result.status !== 'unconfirmed') removeGoldPayment(deployment, holder, settling.hash);
  };

  const checkPayment = async () => {
    if (!holder || purchase.status !== 'unconfirmed') return;
    const { status: _status, ...sent } = purchase;
    const result = await run(holder, (onStatus) => {
      onStatus({ status: 'pending', step: 'mining' });
      return settlePayment(confirmGoldPurchase({ deployment, holder, ...sent }));
    });
    if (result && result.status !== 'unconfirmed') removeGoldPayment(deployment, holder, sent.hash);
  };

  const forgetPayment = async () => {
    if (!holder || purchase.status !== 'unconfirmed') return;
    const { status: _status, ...sent } = purchase;
    const result = await run(holder, async (onStatus) => {
      onStatus({ status: 'pending', step: 'mining' });
      try {
        const landed = await findLandedGoldPayment({ deployment, holder, ...sent });
        return landed ? { status: 'purchased', ...landed } : IDLE;
      } catch (error) {
        // Not known to be unpaid, so there is still no second payment.
        console.warn('Could not give up on the seedit gold payment', sent.hash, error);
        return { status: 'unconfirmed', ...sent };
      }
    });
    if (result?.status === 'purchased') removeGoldPayment(deployment, holder, sent.hash);
    if (result?.status === 'idle') giveUpGoldPayment(deployment, holder, sent);
  };

  // The payment's own event says what it bought. The read after it can be answered by a node that is a block behind.
  const isPurchased = purchase.status === 'purchased';
  const gold = current?.gold && isPurchased ? { ...current.gold, expiresAt: Math.max(current.gold.expiresAt ?? 0, purchase.expiresAt) } : current?.gold;

  return {
    needsSignIn,
    holder,
    isLegacyWallet,
    gold,
    goldIsValid: isPurchased || (current?.valid ?? false),
    loadError: current?.error,
    reload,
    purchase,
    buy,
    checkPayment,
    forgetPayment,
  };
};
