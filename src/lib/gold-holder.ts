// The proof code has its own entry point, so its curves load with the gold purchase box and not with the app.
import { deriveEthPrivateKey } from '@bitsocial/bitsocial-react-hooks/author-wallet-proof';
import { toHex, type Address } from 'viem';
import { privateKeyToAddress } from 'viem/accounts';

interface GoldAccount {
  signer?: { privateKey?: string };
  ethWalletDerivation?: 'legacy' | 'hkdf-v1';
  signerSeedExposed?: boolean;
}

/**
 * The account still has the wallet from before the current derivation. Every way to restore an account, a key import
 * or an email log-in on another device, gives it the current one, which is another address. Gold can never be moved,
 * so none is sold to such an account.
 */
export const isLegacyWalletAccount = (account: GoldAccount | undefined): boolean => account?.ethWalletDerivation === 'legacy';

const holders = new Map<string, Address | undefined>();

/**
 * The address seedit gold is issued to: the account's built-in ETH wallet, with the derivation
 * bitsocial-react-hooks uses for the default `author.wallets.eth` (`getAccountEthWallet`) and 5chan uses for its
 * pass and its directory votes. The address comes from the account key, not from `author.wallets.eth`, which an
 * external wallet can replace, so the same key that holds the gold can sign for it without a browser wallet.
 */
export const getGoldHolderAddress = (account: GoldAccount | undefined): Address | undefined => {
  const privateKey = account?.signer?.privateKey;
  if (typeof privateKey !== 'string' || !privateKey) return undefined;
  // Only a migrated legacy account still has the account key itself as its wallet key.
  const legacy = account?.ethWalletDerivation === 'legacy' && account.signerSeedExposed === true;
  const cacheKey = `${legacy}:${privateKey}`;
  if (holders.has(cacheKey)) return holders.get(cacheKey);

  let holder: Address | undefined;
  try {
    const key = legacy ? toHex(Uint8Array.from(atob(privateKey), (char) => char.charCodeAt(0))) : deriveEthPrivateKey(privateKey);
    if (key.length === 66) holder = privateKeyToAddress(key);
  } catch {
    // A malformed key from a hand-edited account has no address to issue gold to.
  }
  holders.set(cacheKey, holder);
  return holder;
};
