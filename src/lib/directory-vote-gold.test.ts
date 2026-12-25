import { zeroAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { getVendoredDirectoryVoteCriteria } from './directory-vote-criteria';
import { DEFAULT_GOLD_DEPLOYMENT_ID } from './gold-deployment-id';

const { criteria } = getVendoredDirectoryVoteCriteria();
/** `<chainId>:<address>` of every contract that admits voters, in the form of the gold deployment id. */
const gates = [...new Set(criteria.map(({ bucketChainId, gate }) => `${bucketChainId}:${(gate as { rule?: { contract?: string } }).rule?.contract}`))];

describe('the gate of the bundled vote manifest', () => {
  // Fails on purpose until Seedit Gold is deployed and its address replaces the placeholder: a zero-address gate admits
  // nobody. Fix it by mirroring the merged manifest (yarn sync:directories), never by editing this test.
  it('is one deployed contract on Ethereum mainnet, not the zero-address placeholder', () => {
    expect(gates).toEqual([expect.stringMatching(/^1:0x[0-9a-fA-F]{40}$/)]);
    expect(gates).not.toContain(`1:${zeroAddress}`);
  });

  it.skipIf(!DEFAULT_GOLD_DEPLOYMENT_ID)('is the gold that Seedit sells', () => {
    expect(gates).toEqual([DEFAULT_GOLD_DEPLOYMENT_ID]);
  });
});
