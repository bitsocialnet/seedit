// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { ballotTypedData, EIP712_SIGNATURE_TYPE } from '@bitsocial/pubsub-voting';
import { recoverTypedDataAddress } from 'viem';
import { getAccountVoteSigner } from './directory-vote-signer';
import { getGoldHolderAddress } from './gold-holder';

// 31 zero bytes then 0x01: the secp256k1 private key `1`, whose Ethereum address is well known.
const PRIVATE_KEY_ONE_BASE64 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
const PRIVATE_KEY_ONE_ADDRESS = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';

const HKDF_ADDRESS = '0xdBfdca8C361C5C77B654feb98faa3F52Ec6732Ac';
const legacy = { ethWalletDerivation: 'legacy', signerSeedExposed: true } as const;

describe('getAccountVoteSigner', () => {
  it('only uses the legacy key for a migrated legacy account, even with the same seed cached', () => {
    const signer = { privateKey: PRIVATE_KEY_ONE_BASE64 };
    const old = getAccountVoteSigner({ signer, ...legacy });
    expect(old?.address).toBe(PRIVATE_KEY_ONE_ADDRESS);
    expect(getAccountVoteSigner({ signer, ethWalletDerivation: 'hkdf-v1', signerSeedExposed: true })?.address).toBe(HKDF_ADDRESS);
    expect(getAccountVoteSigner({ signer, ethWalletDerivation: 'legacy', signerSeedExposed: false })?.address).toBe(HKDF_ADDRESS);
    expect(getAccountVoteSigner({ signer, ...legacy })).toBe(old);
  });

  it('defaults to the derived wallet when the generation is missing', () => {
    const accountVoteSigner = getAccountVoteSigner({ signer: { privateKey: PRIVATE_KEY_ONE_BASE64 } });

    expect(accountVoteSigner?.address).toBe(HKDF_ADDRESS);
    expect(accountVoteSigner?.signer.address()).toBe(HKDF_ADDRESS);
  });

  it('ignores a replaced author.wallets.eth and memoizes per key', () => {
    const account = { signer: { privateKey: PRIVATE_KEY_ONE_BASE64 }, author: { wallets: { eth: { address: '0x0000000000000000000000000000000000000001' } } } };

    expect(getAccountVoteSigner(account)?.address).toBe(HKDF_ADDRESS);
    expect(getAccountVoteSigner(account)).toBe(getAccountVoteSigner({ signer: { privateKey: PRIVATE_KEY_ONE_BASE64 } }));
  });

  it('returns undefined for missing or malformed keys', () => {
    expect(getAccountVoteSigner(undefined)).toBeUndefined();
    expect(getAccountVoteSigner({ signer: {} })).toBeUndefined();
    expect(getAccountVoteSigner({ signer: { privateKey: 'private key' } })).toBeUndefined();
    expect(getAccountVoteSigner({ signer: { privateKey: 'AAAA' } })).toBeUndefined();
    // 32 bytes, but zero is not a valid secp256k1 scalar.
    expect(getAccountVoteSigner({ ...legacy, signer: { privateKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' } })).toBeUndefined();
  });

  it.each([
    [legacy, PRIVATE_KEY_ONE_ADDRESS],
    [{ ethWalletDerivation: 'hkdf-v1', signerSeedExposed: false }, HKDF_ADDRESS],
  ] as const)('signs ballots with the matching wallet for %o', async (generation, address) => {
    const accountVoteSigner = getAccountVoteSigner({ ...generation, signer: { privateKey: PRIVATE_KEY_ONE_BASE64 } })!;
    const typedData = ballotTypedData({
      criteriaCid: new Uint8Array(36).fill(7),
      chainId: 84532,
      votes: [{ community: { name: 'community.bso', publicKey: '12D3KooWR7nTdKZqZ1twGWMfVsXYDGp1XAKUrnYznKP651jFrizE' }, vote: 1 }],
      blockNumber: 1800,
    });

    const signature = await accountVoteSigner.signer.signBallot(typedData);

    expect(signature.type).toBe(EIP712_SIGNATURE_TYPE);
    await expect(recoverTypedDataAddress({ ...typedData, signature: signature.signature as `0x${string}` })).resolves.toBe(address);
  });

  it('votes from the address seedit gold is issued to', () => {
    const legacy = { signer: { privateKey: PRIVATE_KEY_ONE_BASE64 }, ethWalletDerivation: 'legacy', signerSeedExposed: true } as const;
    const current = { signer: { privateKey: PRIVATE_KEY_ONE_BASE64 }, ethWalletDerivation: 'hkdf-v1' } as const;
    for (const account of [legacy, current]) expect(getAccountVoteSigner(account)?.address).toBe(getGoldHolderAddress(account));
  });
});
