import { getAddress, zeroAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GOLD_DEPLOYMENT_ID } from './gold-deployment-id';

const [chainId, address] = (DEFAULT_GOLD_DEPLOYMENT_ID ?? '').split(':');

describe('DEFAULT_GOLD_DEPLOYMENT_ID', () => {
  it('is a checksummed address on Ethereum mainnet', () => {
    expect(chainId).toBe('1');
    expect(getAddress(address)).toBe(address);
  });

  // Fails on purpose until Seedit Gold is deployed and its address replaces the placeholder, so that a build that would
  // sell gold at the zero address cannot pass CI. Fix it by setting the real address, never by editing this test.
  it('is the deployed Seedit Gold contract, not the zero-address placeholder', () => {
    expect(address).not.toBe(zeroAddress);
  });
});
