// A payment the wallet has sent and nothing has confirmed yet. It can still be included, so it is kept in the browser:
// a reload must not offer to pay a second time. One entry per contract and holder, so that neither another account nor
// another tab overwrites it, and a hash of one chain is never looked for on another.
import { isHash, type Address, type Hex } from 'viem';

export interface SentGoldPayment {
  /** As the wallet first sent it. Speeding it up in the wallet makes it land under another hash. */
  hash: Hex;
  /** When the holder's gold expired just before the payment, in unix seconds; 0 without gold. A later expiry means that the payment landed. */
  expiryBefore: number;
  /** The buyer said that it will never be included. Kept, because it can still land before they pay again. */
  isGivenUp?: boolean;
}

interface PaymentTarget {
  chain: { id: number };
  address: Address;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

// What the browser refused to store (full or blocked storage), kept until the page is closed.
const unstored = new Map<string, string>();

const getPaymentKey = ({ chain, address }: PaymentTarget, holder: Address) => `seedit-gold-payment:${chain.id}:${address}:${holder}`;

/** For useSyncExternalStore. The storage event is how another tab's payment shows up. */
export const subscribeToGoldPayments = (listener: () => void): (() => void) => {
  const onStorage = ({ key, newValue }: StorageEvent) => {
    // The other tab's payment is the newer one, unless that tab only gives up on it. That, like a removal (no new
    // value), says nothing about the payment kept here.
    if (key && newValue && !parseGoldPayment(newValue)?.isGivenUp) unstored.delete(key);
    listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};

/** The stored text and not the payment it describes, so that useSyncExternalStore sees the same value until it changes. */
export const readGoldPayment = (deployment: PaymentTarget, holder: Address | undefined): string => {
  if (!holder) return '';
  const key = getPaymentKey(deployment, holder);
  try {
    return unstored.get(key) ?? localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

export const parseGoldPayment = (stored: string): SentGoldPayment | undefined => {
  const [hash, expiryBefore, givenUp] = stored.split(':');
  return hash && expiryBefore && isHash(hash) && /^\d+$/.test(expiryBefore)
    ? { hash, expiryBefore: Number(expiryBefore), ...(givenUp && { isGivenUp: true }) }
    : undefined;
};

export const storeGoldPayment = (deployment: PaymentTarget, holder: Address, { hash, expiryBefore, isGivenUp }: SentGoldPayment): void => {
  const key = getPaymentKey(deployment, holder);
  const value = `${hash}:${expiryBefore}${isGivenUp ? ':given-up' : ''}`;
  try {
    localStorage.setItem(key, value);
    unstored.delete(key);
  } catch {
    unstored.set(key, value);
  }
  notify();
};

/**
 * Runs `ask`, which settles once the wallet has answered, unless another tab is asking the wallet to pay for this
 * holder: then `onWait` is called, and this resolves once that tab has its answer. A payment is only recorded once the
 * wallet has sent it, so until then nothing else tells a second tab that the wallet is already asking. A tab whose
 * wallet never answers holds the lock until it is closed or reloaded. A browser without Web Locks asks unguarded.
 */
export const withGoldPaymentLock = async (deployment: PaymentTarget, holder: Address, ask: () => Promise<void>, onWait: () => void): Promise<void> => {
  const locks: LockManager | undefined = navigator.locks;
  if (!locks) return ask();
  const name = getPaymentKey(deployment, holder);
  const isAsking: boolean = await locks.request(name, { ifAvailable: true }, async (lock) => {
    if (lock) await ask();
    return lock !== null;
  });
  if (isAsking) return;
  onWait();
  await locks.request(name, () => {});
};

/** Drops this payment's record only: another tab may have stored a newer payment since. */
export const removeGoldPayment = (deployment: PaymentTarget, holder: Address, hash: Hex): void => {
  if (parseGoldPayment(readGoldPayment(deployment, holder))?.hash !== hash) return;
  const key = getPaymentKey(deployment, holder);
  unstored.delete(key);
  try {
    // The payment kept here may never have been stored: what is stored can then be another tab's older record.
    if (parseGoldPayment(localStorage.getItem(key) ?? '')?.hash === hash) localStorage.removeItem(key);
  } catch {
    // Blocked storage never kept it.
  }
  notify();
};

/** Marks this payment's record only, for the same reason. */
export const giveUpGoldPayment = (deployment: PaymentTarget, holder: Address, payment: SentGoldPayment): void => {
  if (parseGoldPayment(readGoldPayment(deployment, holder))?.hash === payment.hash) storeGoldPayment(deployment, holder, { ...payment, isGivenUp: true });
};
