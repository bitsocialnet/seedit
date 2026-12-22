import { EIP712_SIGNATURE_TYPE, type VoteSigner } from '@bitsocial/pubsub-voting';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getGoldHolderPrivateKey, type GoldAccount } from './gold-holder';

export interface AccountVoteSigner {
  /** The voting wallet; Seedit Gold must be held by this address. */
  address: string;
  signer: VoteSigner;
}

const signersByKey = new Map<Hex, AccountVoteSigner>();

/**
 * Signs ballots with the account's built-in ETH wallet, the one its gold is issued to (see gold-holder.ts). The key is
 * on the device, so voting needs no browser wallet and refreshes need no prompt.
 */
export const getAccountVoteSigner = (account: GoldAccount | undefined): AccountVoteSigner | undefined => {
  const privateKey = getGoldHolderPrivateKey(account);
  if (!privateKey) return undefined;
  // Memoized so the result is referentially stable.
  const cached = signersByKey.get(privateKey);
  if (cached) return cached;

  let wallet: ReturnType<typeof privateKeyToAccount>;
  try {
    wallet = privateKeyToAccount(privateKey);
  } catch {
    // An out-of-range key, such as all zeros, disables voting instead of crashing the render.
    return undefined;
  }
  const accountVoteSigner: AccountVoteSigner = {
    address: wallet.address,
    signer: {
      address: () => wallet.address,
      signBallot: async (typedData) => ({ signature: await wallet.signTypedData(typedData), type: EIP712_SIGNATURE_TYPE }),
    },
  };
  signersByKey.set(privateKey, accountVoteSigner);
  return accountVoteSigner;
};
