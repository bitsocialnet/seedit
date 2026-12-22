import { useEffect, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { Address, Hex } from 'viem';
import { GoldWalletMissingError, isUserRejection, purchaseGold, readGoldState, type GoldDeployment, type GoldPurchaseStep, type GoldState } from '../lib/gold-contract';
import { getGoldHolderAddress } from '../lib/gold-holder';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import { useSignIn } from './use-sign-in';

export type GoldPurchaseStatus =
  | { status: 'idle' }
  | { status: 'pending'; step: GoldPurchaseStep }
  | { status: 'purchased'; hash: Hex }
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
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/** Reads what the gold contract sells and what this account holds, and pays for a plan with the browser wallet. */
export const useGoldPurchase = (deployment: GoldDeployment | undefined): GoldPurchaseState => {
  const account = useAccount();
  const { available, signedIn } = useSignIn();
  const openSignIn = useSignInModalStore((state) => state.open);
  const needsSignIn = available && !signedIn;
  const holder = needsSignIn ? undefined : getGoldHolderAddress(account);
  const [loaded, setLoaded] = useState<{ key: string; gold?: GoldState; valid?: boolean; error?: Error }>();
  const [reloadCount, setReloadCount] = useState(0);
  const [purchase, setPurchase] = useState<GoldPurchaseStatus>({ status: 'idle' });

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

  const buy = async (planId: number) => {
    if (needsSignIn) return openSignIn('signup');
    if (!deployment || !holder || purchase.status === 'pending') return;
    try {
      const hash = await purchaseGold({ deployment, holder, planId, onStep: (step) => setPurchase({ status: 'pending', step }) });
      setPurchase({ status: 'purchased', hash });
      reload();
    } catch (error) {
      if (error instanceof GoldWalletMissingError) setPurchase({ status: 'no-wallet' });
      else if (isUserRejection(error)) setPurchase({ status: 'rejected' });
      else {
        console.error('Failed to purchase seedit gold', error);
        setPurchase({ status: 'failed', error: asError(error) });
      }
    }
  };

  return { needsSignIn, holder, gold: current?.gold, goldIsValid: current?.valid ?? false, loadError: current?.error, reload, purchase, buy };
};
