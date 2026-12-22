import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { Address, Hex } from 'viem';
import {
  confirmGoldPurchase,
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
import { getGoldHolderAddress } from '../lib/gold-holder';
import { readGoldPayment, removeGoldPayment, storeGoldPayment, subscribeToGoldPayments } from '../lib/gold-payment';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import { useSignIn } from './use-sign-in';

export type GoldPurchaseStatus =
  | { status: 'idle' }
  | { status: 'pending'; step: GoldPurchaseStep }
  | ({ status: 'purchased' } & GoldPayment)
  /** Sent, but its receipt could not be read. It can still be included, so it must not be paid a second time. */
  | { status: 'unconfirmed'; hash: Hex }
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
  /** Drops an unconfirmed payment that the buyer knows will never be included, so that they can pay again. */
  forgetPayment: () => void;
}

const IDLE: GoldPurchaseStatus = { status: 'idle' };

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/** How a payment ended. */
const settlePayment = async (payment: Promise<GoldPayment>): Promise<GoldPurchaseStatus> => {
  try {
    return { status: 'purchased', ...(await payment) };
  } catch (error) {
    if (error instanceof GoldWalletMissingError) return { status: 'no-wallet' };
    if (isUserRejection(error) || error instanceof GoldPurchaseCancelledError) return { status: 'rejected' };
    if (error instanceof GoldPurchaseUnconfirmedError) {
      console.warn('Could not confirm the seedit gold payment', error.hash, error.receiptError);
      return { status: 'unconfirmed', hash: error.hash };
    }
    console.error('Failed to purchase seedit gold', error);
    return { status: 'failed', error: asError(error) };
  }
};

/** Reads what the gold contract sells and what this account holds, and pays for a plan with the browser wallet. */
export const useGoldPurchase = (deployment: GoldDeployment | undefined): GoldPurchaseState => {
  const account = useAccount();
  const { available, signedIn } = useSignIn();
  const openSignIn = useSignInModalStore((state) => state.open);
  const needsSignIn = available && !signedIn;
  const holder = needsSignIn ? undefined : getGoldHolderAddress(account);
  const [loaded, setLoaded] = useState<{ key: string; gold?: GoldState; valid?: boolean; error?: Error }>();
  const [reloadCount, setReloadCount] = useState(0);
  // A payment's steps and result belong to the account that paid: another account on the same page starts idle, and
  // may pay for itself while the first payment is still on its way.
  const [payments, setPayments] = useState<Partial<Record<Address, GoldPurchaseStatus>>>({});
  const payment = (holder && payments[holder]) ?? IDLE;
  // A payment sent before a reload, or by another tab, is still to be confirmed.
  const sentHash = useSyncExternalStore(subscribeToGoldPayments, () => readGoldPayment(deployment, holder));
  const purchase: GoldPurchaseStatus = sentHash && payment.status !== 'pending' ? { status: 'unconfirmed', hash: sentHash } : payment;

  // A result read for another account or an earlier reload is stale, so it reads as still loading.
  const key = `${holder}:${reloadCount}`;
  const current = loaded?.key === key ? loaded : undefined;

  // Contract state is outside the Bitsocial protocol, so no bitsocial-react-hooks hook supplies it.
  useEffect(() => {
    if (!deployment) return;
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
  const run = async (payer: Address, pay: (onStatus: (status: GoldPurchaseStatus) => void) => Promise<GoldPayment>) => {
    if (paying.current.has(payer)) return;
    paying.current.add(payer);
    const onStatus = (status: GoldPurchaseStatus) => setPayments((current) => ({ ...current, [payer]: status }));
    const result = await settlePayment(pay(onStatus));
    paying.current.delete(payer);
    onStatus(result);
    if (result.status === 'purchased') reload();
    return result;
  };

  const buy = async (planId: number) => {
    if (needsSignIn) return openSignIn('signup');
    if (!deployment || !holder || purchase.status === 'unconfirmed') return;
    let sent = false;
    const result = await run(holder, (onStatus) =>
      purchaseGold({
        deployment,
        holder,
        planId,
        onStep: (step) => onStatus({ status: 'pending', step }),
        onSent: (hash) => {
          sent = true;
          storeGoldPayment(deployment, holder, hash);
        },
      }),
    );
    // Only this payment's own record: one that was never sent must not clear a payment from another tab.
    if (sent && result && result.status !== 'unconfirmed') removeGoldPayment(deployment, holder);
  };

  const checkPayment = async () => {
    if (!deployment || !holder || purchase.status !== 'unconfirmed') return;
    const { hash } = purchase;
    const result = await run(holder, (onStatus) => {
      onStatus({ status: 'pending', step: 'mining' });
      return confirmGoldPurchase({ deployment, holder, hash });
    });
    if (result && result.status !== 'unconfirmed') removeGoldPayment(deployment, holder);
  };

  const forgetPayment = () => {
    if (!deployment || !holder) return;
    setPayments((current) => ({ ...current, [holder]: IDLE }));
    removeGoldPayment(deployment, holder);
  };

  // The payment's own event says what it bought. The read after it can be answered by a node that is a block behind.
  const isPurchased = purchase.status === 'purchased';
  const gold = current?.gold && isPurchased ? { ...current.gold, expiresAt: Math.max(current.gold.expiresAt ?? 0, purchase.expiresAt) } : current?.gold;

  return {
    needsSignIn,
    holder,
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
