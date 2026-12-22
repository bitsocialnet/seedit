import { matchesLegacyEthAddress } from '@bitsocial/bitsocial-react-hooks/author-wallet-proof';
import { describe, expect, it } from 'vitest';
import { getGoldHolderAddress } from './gold-holder';

// 31 zero bytes then 0x01: the secp256k1 private key `1`, whose Ethereum address is well known.
const PRIVATE_KEY_ONE_BASE64 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
const PRIVATE_KEY_ONE_ADDRESS = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
// The same value 5chan's directory-vote-signer test pins for this key.
const HKDF_ADDRESS = '0xdBfdca8C361C5C77B654feb98faa3F52Ec6732Ac';
const legacy = { ethWalletDerivation: 'legacy', signerSeedExposed: true } as const;
const signer = { privateKey: PRIVATE_KEY_ONE_BASE64 };

describe('getGoldHolderAddress', () => {
  it("is the address of the wallet derived from the account's key, also when the generation is missing", () => {
    expect(getGoldHolderAddress({ signer })).toBe(HKDF_ADDRESS);
    expect(getGoldHolderAddress({ signer, ethWalletDerivation: 'hkdf-v1', signerSeedExposed: false })).toBe(HKDF_ADDRESS);
  });

  it('only uses the legacy key for a migrated legacy account', () => {
    expect(getGoldHolderAddress({ signer, ...legacy })).toBe(PRIVATE_KEY_ONE_ADDRESS);
    // The check bitsocial-react-hooks uses to tell that an account's wallet is the legacy one.
    expect(matchesLegacyEthAddress(PRIVATE_KEY_ONE_BASE64, getGoldHolderAddress({ signer, ...legacy }))).toBe(true);
    expect(getGoldHolderAddress({ signer, ethWalletDerivation: 'hkdf-v1', signerSeedExposed: true })).toBe(HKDF_ADDRESS);
    expect(getGoldHolderAddress({ signer, ethWalletDerivation: 'legacy', signerSeedExposed: false })).toBe(HKDF_ADDRESS);
  });

  it('comes from the key, not from author.wallets.eth, which an external wallet can replace', () => {
    const account = { signer, author: { wallets: { eth: { address: '0x0000000000000000000000000000000000000001' } } } };
    expect(getGoldHolderAddress(account)).toBe(HKDF_ADDRESS);
  });

  it('is undefined for missing or malformed keys', () => {
    expect(getGoldHolderAddress(undefined)).toBeUndefined();
    expect(getGoldHolderAddress({ signer: {} })).toBeUndefined();
    expect(getGoldHolderAddress({ signer: { privateKey: 'private key' } })).toBeUndefined();
    expect(getGoldHolderAddress({ signer: { privateKey: 'AAAA' } })).toBeUndefined();
    // 32 bytes, but zero is not a valid secp256k1 scalar.
    expect(getGoldHolderAddress({ ...legacy, signer: { privateKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' } })).toBeUndefined();
  });
});
