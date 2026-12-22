// A payment the wallet has sent and nothing has confirmed yet. It can still be included, so it is kept in the browser:
// a reload must not offer to pay a second time. One entry per contract and holder, so that neither another account nor
// another tab overwrites it, and a hash of one chain is never looked for on another.
import { isHash, type Address, type Hex } from 'viem';

interface PaymentTarget {
  chain: { id: number };
  address: Address;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const getPaymentKey = ({ chain, address }: PaymentTarget, holder: Address) => `seedit-gold-payment:${chain.id}:${address}:${holder}`;

/** For useSyncExternalStore. The storage event is how another tab's payment shows up. */
export const subscribeToGoldPayments = (listener: () => void): (() => void) => {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
};

export const readGoldPayment = (deployment: PaymentTarget | undefined, holder: Address | undefined): Hex | undefined => {
  if (!deployment || !holder) return undefined;
  try {
    const stored = localStorage.getItem(getPaymentKey(deployment, holder));
    return stored && isHash(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
};

export const storeGoldPayment = (deployment: PaymentTarget, holder: Address, hash: Hex): void => {
  try {
    localStorage.setItem(getPaymentKey(deployment, holder), hash);
  } catch {
    // Storage can be full or blocked; the page still tracks the payment until it is closed.
  }
  notify();
};

/** Drops this payment's record only: another tab may have stored a newer payment since. */
export const removeGoldPayment = (deployment: PaymentTarget, holder: Address, hash: Hex): void => {
  if (readGoldPayment(deployment, holder) !== hash) return;
  try {
    localStorage.removeItem(getPaymentKey(deployment, holder));
  } catch {
    // Blocked storage never kept it.
  }
  notify();
};
