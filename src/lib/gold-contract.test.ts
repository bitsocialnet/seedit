import { ContractFunctionExecutionError, decodeFunctionData, InsufficientFundsError, type EIP1193Provider, type PublicClient } from 'viem';
import { hardhat, mainnet, sepolia } from 'viem/chains';
import { describe, expect, it, vi } from 'vitest';
import {
  getGoldErrorMessage,
  getGoldPaymentWei,
  getGoldTransactionUrl,
  goldAbi,
  GoldPurchaseCancelledError,
  GoldPurchaseRevertedError,
  GoldPurchaseUnconfirmedError,
  GoldWalletMissingError,
  isTestnetGoldDeployment,
  isUserRejection,
  parseGoldDeployment,
  purchaseGold,
  readGoldState,
  type GoldDeployment,
} from './gold-contract';
import { DEFAULT_GOLD_DEPLOYMENT_ID } from './gold-deployment-id';

const GOLD = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512';
const HOLDER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const PAYER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const HASH = `0x${'ab'.repeat(32)}` as const;
const REPLACEMENT_HASH = `0x${'cd'.repeat(32)}` as const;
const YEAR = 365 * 24 * 60 * 60;

const deployment: GoldDeployment = { chain: sepolia, address: GOLD, rpcUrls: ['http://rpc.invalid'] };

type Replacement = 'cancelled' | 'replaced' | 'repriced';

const createClient = ({
  tokenId = BigInt(0),
  expiresAt = BigInt(0),
  receiptStatus = 'success' as 'success' | 'reverted',
  receiptError = undefined as Error | undefined,
  replacement = undefined as Replacement | undefined,
} = {}) => {
  const readContract = vi.fn(async ({ functionName, args }: { functionName: string; args?: readonly bigint[] }) => {
    if (functionName === 'plans')
      return [
        { duration: BigInt(YEAR), priceUsdCents: BigInt(3000) },
        { duration: BigInt(3 * YEAR), priceUsdCents: BigInt(6000) },
      ];
    if (functionName === 'quote') return BigInt(1000) * (args![0] + BigInt(1));
    if (functionName === 'tokenOf') return tokenId;
    if (functionName === 'expiresAt') return expiresAt;
    throw new Error(`unexpected read ${functionName}`);
  });
  // Like viem: a transaction replaced in the wallet resolves with the receipt of whatever took its nonce.
  const waitForTransactionReceipt = vi.fn(async ({ onReplaced }: { onReplaced?: (replaced: { reason: Replacement }) => void }) => {
    if (receiptError) throw receiptError;
    if (replacement) onReplaced?.({ reason: replacement });
    return { status: receiptStatus, transactionHash: replacement ? REPLACEMENT_HASH : HASH };
  });
  return { client: { readContract, waitForTransactionReceipt } as unknown as PublicClient, readContract, waitForTransactionReceipt };
};

const createProvider = ({ chainId = sepolia.id, switchError, sendError }: { chainId?: number; switchError?: unknown; sendError?: unknown } = {}) => {
  let currentChainId = chainId;
  let switchFailed = false;
  const calls: { method: string; params?: unknown }[] = [];
  const request = vi.fn(async ({ method, params }: { method: string; params?: unknown }) => {
    calls.push({ method, params });
    if (method === 'eth_requestAccounts') return [PAYER];
    if (method === 'eth_chainId') return `0x${currentChainId.toString(16)}`;
    if (method === 'wallet_switchEthereumChain') {
      if (switchError && !switchFailed) {
        switchFailed = true;
        throw switchError;
      }
      currentChainId = Number((params as [{ chainId: string }])[0].chainId);
      return null;
    }
    if (method === 'wallet_addEthereumChain') return null;
    if (method === 'eth_sendTransaction') {
      if (sendError) throw sendError;
      return HASH;
    }
    throw new Error(`unexpected wallet call ${method}`);
  });
  return { provider: { request } as unknown as EIP1193Provider, calls };
};

describe('parseGoldDeployment', () => {
  it('reads a chain id and address, with public RPCs for known chains', () => {
    expect(parseGoldDeployment(`1:${GOLD}`)).toMatchObject({ chain: mainnet, address: GOLD });
    expect(parseGoldDeployment(` 11155111:${GOLD} `)?.rpcUrls.length).toBeGreaterThan(0);
  });

  it('needs an RPC URL for a local chain', () => {
    expect(parseGoldDeployment(`31337:${GOLD}`)).toBeUndefined();
    expect(parseGoldDeployment(`31337:${GOLD}`, 'http://127.0.0.1:8545')).toEqual({ chain: hardhat, address: GOLD, rpcUrls: ['http://127.0.0.1:8545'] });
  });

  it('leaves gold off sale for anything unusable', () => {
    // The last one is GOLD with a wrong checksum: one mistyped letter must not point buyers at another contract.
    for (const value of [undefined, '', GOLD, `1:${GOLD}:extra`, '1:0x1234', `8453:${GOLD}`, `x:${GOLD}`, `1:${GOLD.replace('E7734', 'e7734')}`]) {
      expect(parseGoldDeployment(value)).toBeUndefined();
    }
  });

  // Seedit-specific: the gold page shows its on-sale copy for any configured id, so the id this build ships must be usable.
  it('ships a default deployment that is either unset or usable without an RPC override', () => {
    if (DEFAULT_GOLD_DEPLOYMENT_ID !== undefined) expect(parseGoldDeployment(DEFAULT_GOLD_DEPLOYMENT_ID)).toBeDefined();
  });
});

describe('readGoldState', () => {
  it('returns the plans with their quotes and no expiry for a holder without gold', async () => {
    const { client, readContract } = createClient();
    expect(await readGoldState(deployment, HOLDER, client)).toEqual({
      plans: [
        { id: 0, durationSeconds: YEAR, priceUsdCents: 3000, quoteWei: BigInt(1000) },
        { id: 1, durationSeconds: 3 * YEAR, priceUsdCents: 6000, quoteWei: BigInt(2000) },
      ],
      expiresAt: undefined,
    });
    expect(readContract.mock.calls.some(([call]) => call.functionName === 'expiresAt')).toBe(false);
  });

  it("returns the holder's expiry, and skips holder reads without an account", async () => {
    const withGold = createClient({ tokenId: BigInt(7), expiresAt: BigInt(1_900_000_000) });
    expect((await readGoldState(deployment, HOLDER, withGold.client)).expiresAt).toBe(1_900_000_000);

    const noHolder = createClient({ tokenId: BigInt(7) });
    expect((await readGoldState(deployment, undefined, noHolder.client)).expiresAt).toBeUndefined();
    expect(noHolder.readContract.mock.calls.some(([call]) => call.functionName === 'tokenOf')).toBe(false);
  });
});

describe('purchaseGold', () => {
  it('pays a fresh quote plus 2% for the holder from the connected wallet', async () => {
    const { client, waitForTransactionReceipt } = createClient();
    const { provider, calls } = createProvider();
    const steps: string[] = [];

    expect(await purchaseGold({ deployment, holder: HOLDER, planId: 1, provider, client, onStep: (step) => steps.push(step) })).toBe(HASH);

    const [transaction] = calls.find((call) => call.method === 'eth_sendTransaction')!.params as [{ from: string; to: string; value: string; data: `0x${string}` }];
    expect(transaction.from.toLowerCase()).toBe(PAYER.toLowerCase());
    expect(transaction.to.toLowerCase()).toBe(GOLD.toLowerCase());
    expect(BigInt(transaction.value)).toBe(BigInt(2040));
    expect(decodeFunctionData({ abi: goldAbi, data: transaction.data })).toEqual({ functionName: 'purchase', args: [HOLDER, BigInt(1)] });
    // The wait now also passes a replacement callback, covered by its own test below.
    expect(waitForTransactionReceipt).toHaveBeenCalledWith(expect.objectContaining({ hash: HASH }));
    expect(steps).toEqual(['connecting', 'confirming', 'mining']);
    expect(calls.some((call) => call.method === 'wallet_switchEthereumChain')).toBe(false);
  });

  it('switches the wallet to the gold chain, adding it when the wallet does not know it', async () => {
    const known = createProvider({ chainId: mainnet.id });
    await purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: known.provider, client: createClient().client });
    expect(known.calls.map((call) => call.method)).toContain('wallet_switchEthereumChain');
    expect(known.calls.map((call) => call.method)).not.toContain('wallet_addEthereumChain');

    const unknown = createProvider({ chainId: mainnet.id, switchError: Object.assign(new Error('Unrecognized chain'), { code: 4902 }) });
    await purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: unknown.provider, client: createClient().client });
    const methods = unknown.calls.map((call) => call.method);
    expect(methods.indexOf('wallet_addEthereumChain')).toBeGreaterThan(methods.indexOf('wallet_switchEthereumChain'));
    expect(methods).toContain('eth_sendTransaction');
  });

  it('does not add the chain or pay when the switch is declined', async () => {
    const { provider, calls } = createProvider({ chainId: mainnet.id, switchError: Object.assign(new Error('User rejected'), { code: 4001 }) });
    const error = await purchaseGold({ deployment, holder: HOLDER, planId: 0, provider, client: createClient().client }).catch((caught) => caught);
    expect(isUserRejection(error)).toBe(true);
    expect(calls.map((call) => call.method)).not.toContain('wallet_addEthereumChain');
    expect(calls.map((call) => call.method)).not.toContain('eth_sendTransaction');
  });

  it('reports a declined payment as a user rejection', async () => {
    const { provider } = createProvider({ sendError: Object.assign(new Error('User rejected the request'), { code: 4001 }) });
    const error = await purchaseGold({ deployment, holder: HOLDER, planId: 0, provider, client: createClient().client }).catch((caught) => caught);
    expect(isUserRejection(error)).toBe(true);
  });

  it('fails without a wallet and when the transaction reverts', async () => {
    await expect(purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: undefined, client: createClient().client })).rejects.toBeInstanceOf(
      GoldWalletMissingError,
    );
    await expect(
      purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client: createClient({ receiptStatus: 'reverted' }).client }),
    ).rejects.toBeInstanceOf(GoldPurchaseRevertedError);
  });

  it('does not call a payment that was sent failed when its receipt cannot be read: it can still be included', async () => {
    const client = createClient({ receiptError: new Error('Timed out while waiting for transaction') }).client;
    const error = await purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client }).catch((caught) => caught);
    expect(error).toBeInstanceOf(GoldPurchaseUnconfirmedError);
    expect(error.hash).toBe(HASH);
  });

  it('follows a payment replaced in the wallet: a speed-up is the purchase under its new hash, a cancellation is no purchase', async () => {
    const purchase = (replacement: Replacement) =>
      purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client: createClient({ replacement }).client });
    await expect(purchase('repriced')).resolves.toBe(REPLACEMENT_HASH);
    // The replacement's receipt is a success, but it is the wallet's cancel transaction or an unrelated one.
    await expect(purchase('cancelled')).rejects.toBeInstanceOf(GoldPurchaseCancelledError);
    await expect(purchase('replaced')).rejects.toBeInstanceOf(GoldPurchaseCancelledError);
  });
});

describe('helpers', () => {
  it('adds a 2% buffer to the quote', () => {
    expect(getGoldPaymentWei(BigInt(10_000))).toBe(BigInt(10_200));
  });

  it('finds a user rejection nested in causes only', () => {
    expect(isUserRejection({ cause: { cause: { code: 4001 } } })).toBe(true);
    expect(isUserRejection(new Error('boom'))).toBe(false);
    expect(isUserRejection(undefined)).toBe(false);
  });

  it("gives a failed payment's reason as viem's one sentence, without the request and calldata viem appends", () => {
    const error = new ContractFunctionExecutionError(new InsufficientFundsError(), {
      abi: goldAbi,
      functionName: 'purchase',
      args: [HOLDER, BigInt(0)],
      contractAddress: GOLD,
      sender: PAYER,
    });
    // What the buyer would otherwise be shown.
    expect(error.message).toContain('Contract Call:');
    expect(error.message).toContain('Version: viem@');
    expect(getGoldErrorMessage(error)).toBe('The total cost (gas * gas fee + value) of executing this transaction exceeds the balance of the account.');
    // Errors that are not viem's keep their own message: a reverted purchase names its transaction.
    expect(getGoldErrorMessage(new GoldPurchaseRevertedError(HASH))).toBe(`The purchase transaction ${HASH} reverted`);
    expect(getGoldErrorMessage(new Error('boom'))).toBe('boom');
  });

  it('treats every chain but mainnet as a testnet and links transactions where an explorer exists', () => {
    expect(isTestnetGoldDeployment(deployment)).toBe(true);
    expect(isTestnetGoldDeployment({ ...deployment, chain: mainnet })).toBe(false);
    expect(getGoldTransactionUrl(deployment, HASH)).toBe(`https://sepolia.etherscan.io/tx/${HASH}`);
    expect(getGoldTransactionUrl({ ...deployment, chain: hardhat }, HASH)).toBeUndefined();
  });
});
