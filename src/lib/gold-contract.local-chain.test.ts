/*
  Drives the gold client against the real MintPass contract on a local chain. Opt-in: the default run skips it.

    anvil --port 18645
    GOLD_LOCAL_CHAIN_RPC_URL=http://127.0.0.1:18645 \
    GOLD_LOCAL_CHAIN_ARTIFACTS=<mintpass checkout>/artifacts \
    corepack yarn exec vitest run --maxWorkers=2 src/lib/gold-contract.local-chain.test.ts

  The artifacts are MintPass's compiled contracts (https://github.com/bitsocialnet/mintpass, `yarn compile`). The chain
  must be a fresh anvil or Hardhat node: its unlocked accounts deploy and pay, so no key is handled here.
*/

import { readFileSync } from 'node:fs';
import path from 'node:path';
// The global `process` is the browser shim the Vite config injects; this is Node's.
import { env } from 'node:process';
import { createPublicClient, createWalletClient, http, parseEther, parseUnits, type Abi, type Address, type EIP1193Provider, type Hex } from 'viem';
import { hardhat } from 'viem/chains';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  confirmGoldPurchase,
  findLandedGoldPayment,
  getGoldPaymentWei,
  getGoldPurchaseProblem,
  GoldPurchaseCancelledError,
  GoldPurchaseUnconfirmedError,
  purchaseGold,
  readGoldState,
  type GoldDeployment,
  type GoldPurchaseStep,
} from './gold-contract';
import { getGoldHolderAddress } from './gold-holder';
import type { SentGoldPayment } from './gold-payment';

const RPC_URL = env.GOLD_LOCAL_CHAIN_RPC_URL;
const ARTIFACTS = env.GOLD_LOCAL_CHAIN_ARTIFACTS;

const DAY = 24 * 60 * 60;
const MAX_STALENESS = 3600;
// $3000 per ETH with 8 feed decimals, so $30 is 0.01 ETH and $60 is 0.02 ETH.
const ETH_USD_ANSWER = parseUnits('3000', 8);
const YEAR_QUOTE = parseEther('0.01');

const mintPassAbi = [
  { type: 'function', name: 'ownerOf', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'tokenOf', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'isValid', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }], outputs: [{ type: 'uint256' }] },
] as const;

const readArtifact = (file: string): { abi: Abi; bytecode: Hex } => JSON.parse(readFileSync(path.join(ARTIFACTS!, file), 'utf8'));

describe.skipIf(!RPC_URL || !ARTIFACTS)('gold contract client on a local chain', () => {
  const client = createPublicClient({ chain: hardhat, transport: http(RPC_URL) });
  // The account a Seedit user buys for: the built-in wallet of an account key, not the wallet that pays.
  const holder = getGoldHolderAddress({ signer: { privateKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=' } })!;
  let deployer: Address;
  let payer: Address;
  let payout: Address;
  let deployment: GoldDeployment;

  const rpc = async (method: string, params: unknown[] = []) => {
    const response = await fetch(RPC_URL!, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const { result, error } = (await response.json()) as { result?: unknown; error?: { code: number; message: string } };
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    return result;
  };

  /**
   * A browser wallet holding one of the chain's unlocked accounts: it answers the account and chain requests itself,
   * as an extension does, and leaves signing and sending to the node.
   */
  const createWallet = (chainId: number = hardhat.id) => {
    const requests: string[] = [];
    const provider = {
      request: async ({ method, params }: { method: string; params?: unknown[] }) => {
        requests.push(method);
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [payer];
        if (method === 'eth_chainId') return `0x${chainId.toString(16)}`;
        if (method === 'wallet_switchEthereumChain') {
          chainId = Number((params as [{ chainId: string }])[0].chainId);
          return null;
        }
        return rpc(method, params);
      },
    } as EIP1193Provider;
    return { provider, requests };
  };

  const deploy = async (artifact: { abi: Abi; bytecode: Hex }, args: unknown[]) => {
    const wallet = createWalletClient({ chain: hardhat, transport: http(RPC_URL) });
    const hash = await wallet.deployContract({ account: deployer, abi: artifact.abi, bytecode: artifact.bytecode, args });
    const receipt = await client.waitForTransactionReceipt({ hash });
    return receipt.contractAddress!;
  };

  beforeAll(async () => {
    [deployer, payer, payout] = (await rpc('eth_accounts')) as Address[];
    const feed = await deploy(readArtifact('contracts/test/MockAggregator.sol/MockAggregator.json'), [8, ETH_USD_ANSWER]);
    const address = await deploy(readArtifact('contracts/MintPass.sol/MintPass.json'), [
      'Seedit Gold',
      'SGOLD',
      payout,
      feed,
      BigInt(MAX_STALENESS),
      [
        { duration: BigInt(365 * DAY), priceUsdCents: BigInt(3000) },
        { duration: BigInt(1095 * DAY), priceUsdCents: BigInt(6000) },
      ],
    ]);
    deployment = { chain: hardhat, address, rpcUrls: [RPC_URL!] };
  });

  it('reads the plans with their price in wei, and no expiry for an account that never had gold', async () => {
    expect(await readGoldState(deployment, holder)).toEqual({
      plans: [
        { id: 0, durationSeconds: 365 * DAY, priceUsdCents: 3000, quoteWei: YEAR_QUOTE },
        { id: 1, durationSeconds: 1095 * DAY, priceUsdCents: 6000, quoteWei: YEAR_QUOTE * BigInt(2) },
      ],
      expiresAt: undefined,
    });
  });

  it('buys gold for the account: the account holds it, the payout gets exactly the quote and the buffer comes back', async () => {
    const { provider } = createWallet();
    const steps: GoldPurchaseStep[] = [];
    const [payoutBefore, payerBefore] = await Promise.all([client.getBalance({ address: payout }), client.getBalance({ address: payer })]);

    const { hash, expiresAt } = await purchaseGold({ deployment, holder, planId: 0, provider, onStep: (step) => steps.push(step) });

    expect(steps).toEqual(['connecting', 'confirming', 'mining']);
    const [transaction, receipt] = await Promise.all([client.getTransaction({ hash: hash! }), client.getTransactionReceipt({ hash: hash! })]);
    expect(receipt.status).toBe('success');
    expect(transaction.from.toLowerCase()).toBe(payer.toLowerCase());
    // Sent: the quote plus the 2% buffer.
    expect(transaction.value).toBe(getGoldPaymentWei(YEAR_QUOTE));
    expect(transaction.value).toBe(YEAR_QUOTE + YEAR_QUOTE / BigInt(50));

    const contract = { address: deployment.address, abi: mintPassAbi } as const;
    const tokenId = await client.readContract({ ...contract, functionName: 'tokenOf', args: [holder] });
    expect(tokenId).toBe(BigInt(1));
    expect(await client.readContract({ ...contract, functionName: 'ownerOf', args: [tokenId] })).toBe(holder);
    expect(await client.readContract({ ...contract, functionName: 'isValid', args: [holder] })).toBe(true);
    // The wallet that paid holds nothing.
    expect(await client.readContract({ ...contract, functionName: 'tokenOf', args: [payer] })).toBe(BigInt(0));
    expect(await client.readContract({ ...contract, functionName: 'balanceOf', args: [payer] })).toBe(BigInt(0));

    const [payoutAfter, payerAfter, contractBalance, block] = await Promise.all([
      client.getBalance({ address: payout }),
      client.getBalance({ address: payer }),
      client.getBalance({ address: deployment.address }),
      client.getBlock({ blockNumber: receipt.blockNumber }),
    ]);
    expect(payoutAfter - payoutBefore).toBe(YEAR_QUOTE);
    // The payer is out the quote and the gas, nothing else: the excess was refunded, and the contract kept none.
    expect(payerBefore - payerAfter).toBe(YEAR_QUOTE + receipt.gasUsed * receipt.effectiveGasPrice);
    expect(contractBalance).toBe(BigInt(0));

    expect((await readGoldState(deployment, holder)).expiresAt).toBe(Number(block.timestamp) + 365 * DAY);
    // The expiry reported with the payment, from its event, is the one the contract keeps.
    expect(expiresAt).toBe(Number(block.timestamp) + 365 * DAY);
  });

  it('renews the same gold: buying again adds the plan to the expiry', async () => {
    const before = (await readGoldState(deployment, holder)).expiresAt!;

    await purchaseGold({ deployment, holder, planId: 1, provider: createWallet().provider });

    expect((await readGoldState(deployment, holder)).expiresAt).toBe(before + 1095 * DAY);
    expect(await client.readContract({ address: deployment.address, abi: mintPassAbi, functionName: 'tokenOf', args: [holder] })).toBe(BigInt(1));
  });

  it("asks a wallet on another network to switch to gold's chain before it sends anything", async () => {
    const { provider, requests } = createWallet(1);

    await purchaseGold({ deployment, holder, planId: 0, provider });

    const switched = requests.indexOf('wallet_switchEthereumChain');
    expect(switched).toBeGreaterThan(-1);
    expect(requests.indexOf('eth_sendTransaction')).toBeGreaterThan(switched);
  });

  it("explains the contract's 10 year limit instead of sending a renewal that would revert and cost its gas", async () => {
    // The account has 5 years by now, so one more 3 year plan fits and the next does not.
    await purchaseGold({ deployment, holder, planId: 1, provider: createWallet().provider });
    const { provider, requests } = createWallet();
    const [payerBefore, before] = await Promise.all([client.getBalance({ address: payer }), readGoldState(deployment, holder)]);

    const error = await purchaseGold({ deployment, holder, planId: 1, provider }).catch((caught) => caught);

    expect(getGoldPurchaseProblem(error)).toBe('prepaid-limit');
    expect(requests).not.toContain('eth_sendTransaction');
    expect(await client.getBalance({ address: payer })).toBe(payerBefore);
    expect((await readGoldState(deployment, holder)).expiresAt).toBe(before.expiresAt);
  });

  it('does not take the transaction a wallet cancels a payment with for a purchase, and confirms a payment by its hash alone', async () => {
    const wallet = createWalletClient({ chain: hardhat, transport: http(RPC_URL) });
    // What a wallet's Cancel button sends: nothing, to the payer itself.
    const cancellation = await wallet.sendTransaction({ account: payer, to: payer, value: BigInt(0) });
    await expect(confirmGoldPurchase({ deployment, holder, hash: cancellation, expiryBefore: 0 })).rejects.toBeInstanceOf(GoldPurchaseCancelledError);

    const paid = await purchaseGold({ deployment, holder: payout, planId: 0, provider: createWallet().provider });
    expect(await confirmGoldPurchase({ deployment, holder: payout, hash: paid.hash!, expiryBefore: 0 })).toEqual(paid);
  });

  // The wallet's Speed up button, pressed after the page stopped waiting: the same payment, nonce included, for more gas.
  it('confirms a payment sped up before the check starts by the gold it bought, and cannot tell while it is pending', async () => {
    const buyer = payer;
    let sent: SentGoldPayment | undefined;
    // Nothing is mined, so the page's own wait goes on; the check below starts as it would after a reload.
    await rpc('evm_setAutomine', [false]);
    try {
      void purchaseGold({ deployment, holder: buyer, planId: 0, provider: createWallet().provider, onSent: (payment) => (sent = payment) }).catch(() => {});
      await vi.waitFor(() => expect(sent).toBeDefined(), { timeout: 5000 });
      const { nonce, maxFeePerGas, maxPriorityFeePerGas, gas, value, input } = await client.getTransaction({ hash: sent!.hash });
      await expect(findLandedGoldPayment({ deployment, holder: buyer, ...sent! })).rejects.toBeInstanceOf(GoldPurchaseUnconfirmedError);

      const wallet = createWalletClient({ chain: hardhat, transport: http(RPC_URL) });
      const spedUp = await wallet.sendTransaction({
        account: payer,
        to: deployment.address,
        data: input,
        value,
        gas,
        nonce,
        maxFeePerGas: maxFeePerGas! * BigInt(2),
        maxPriorityFeePerGas: maxPriorityFeePerGas! * BigInt(2),
      });
      await rpc('evm_mine');
      expect((await client.getTransactionReceipt({ hash: spedUp })).status).toBe('success');
      await expect(client.getTransactionReceipt({ hash: sent!.hash })).rejects.toThrow();
    } finally {
      await rpc('evm_setAutomine', [true]);
    }

    const { expiresAt } = await readGoldState(deployment, buyer);
    expect(sent!.expiryBefore).toBe(0);
    // Well under viem's 180 s wait, which would end without the replacement.
    expect(await confirmGoldPurchase({ deployment, holder: buyer, ...sent! })).toEqual({ expiresAt });
    expect(await findLandedGoldPayment({ deployment, holder: buyer, ...sent! })).toEqual({ expiresAt });
  });

  // Last: it moves the chain's clock past the price feed's staleness limit.
  it('fails without sending a transaction when the contract cannot quote', async () => {
    await rpc('evm_increaseTime', [MAX_STALENESS + 1]);
    await rpc('evm_mine');
    const { provider, requests } = createWallet();
    const payoutBefore = await client.getBalance({ address: payout });

    await expect(purchaseGold({ deployment, holder, planId: 0, provider })).rejects.toSatisfy((error) => getGoldPurchaseProblem(error) === 'price-unavailable');

    expect(requests).not.toContain('eth_sendTransaction');
    expect(await client.getBalance({ address: payout })).toBe(payoutBefore);
  });
});
