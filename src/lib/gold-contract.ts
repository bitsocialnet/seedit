import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  custom,
  fallback,
  http,
  isAddress,
  isAddressEqual,
  parseEventLogs,
  TransactionNotFoundError,
  type Address,
  type Chain,
  type EIP1193Provider,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from 'viem';
import { hardhat, mainnet, sepolia } from 'viem/chains';
import { GOLD_DEPLOYMENT_ID } from './gold-deployment-id';
import type { SentGoldPayment } from './gold-payment';

/** Where seedit gold (a MintPass contract, https://github.com/bitsocialnet/mintpass) is on sale. */
export interface GoldDeployment {
  chain: Chain;
  address: Address;
  rpcUrls: readonly string[];
}

export interface GoldPlan {
  id: number;
  durationSeconds: number;
  priceUsdCents: number;
  /** What the contract charges right now; it moves with the ETH/USD feed. */
  quoteWei: bigint;
}

export interface GoldState {
  plans: GoldPlan[];
  /** Unix seconds; undefined when the holder never had gold. A past value is expired gold. */
  expiresAt?: number;
}

export type GoldPurchaseStep = 'connecting' | 'confirming' | 'mining';

/** Only the parts of MintPass.sol the purchase box calls. */
export const goldAbi = [
  {
    type: 'function',
    name: 'plans',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'tuple[]',
        components: [
          { name: 'duration', type: 'uint64' },
          { name: 'priceUsdCents', type: 'uint128' },
        ],
      },
    ],
  },
  { type: 'function', name: 'quote', stateMutability: 'view', inputs: [{ name: 'planId', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'tokenOf', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'expiresAt', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'purchase',
    stateMutability: 'payable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'planId', type: 'uint256' },
    ],
    outputs: [{ name: 'tokenId', type: 'uint256' }],
  },
  {
    type: 'event',
    name: 'Purchased',
    inputs: [
      { name: 'payer', type: 'address', indexed: true },
      { name: 'to', type: 'address', indexed: true },
      { name: 'tokenId', type: 'uint256', indexed: true },
      { name: 'planId', type: 'uint256' },
      { name: 'paidWei', type: 'uint256' },
      { name: 'expiresAt', type: 'uint256' },
    ],
  },
  { type: 'error', name: 'InvalidPrice', inputs: [{ name: 'answer', type: 'int256' }] },
  { type: 'error', name: 'StalePrice', inputs: [{ name: 'updatedAt', type: 'uint256' }] },
  {
    type: 'error',
    name: 'PrepaidLimitExceeded',
    inputs: [
      { name: 'expiresAt', type: 'uint256' },
      { name: 'limit', type: 'uint256' },
    ],
  },
] as const;

// Tried in order. The page sends its reads as JSON-RPC batches. Checked 2026-12-22 with such batches from a script and
// from Chrome: blastapi and publicnode answered every one, tenderly all but one (429). drpc's free plan refuses batches of
// more than three calls and soon answers 429, so it is the last resort; 1rpc.io/eth failed most calls, so it is absent.
const RPC_URLS: Record<number, readonly string[]> = {
  [mainnet.id]: ['https://eth-mainnet.public.blastapi.io', 'https://mainnet.gateway.tenderly.co', 'https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
  [sepolia.id]: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.drpc.org', 'https://1rpc.io/sepolia'],
};

const CHAINS: Record<number, Chain> = { [mainnet.id]: mainnet, [sepolia.id]: sepolia, [hardhat.id]: hardhat };

/**
 * Parse `<chainId>:<address>`. A local chain (31337, Hardhat's and anvil's) has no public RPC, so it also needs
 * `rpcUrl`; anything unusable yields undefined, which leaves gold off sale rather than pointing buyers at a
 * wrong contract.
 */
export const parseGoldDeployment = (value: string | undefined, rpcUrl?: string): GoldDeployment | undefined => {
  const [chainId, address, ...rest] = (value ?? '').trim().split(':');
  const chain = CHAINS[Number(chainId)];
  if (!chain || rest.length > 0 || !address || !isAddress(address)) return undefined;
  const rpcUrls = rpcUrl?.trim() ? [rpcUrl.trim()] : RPC_URLS[chain.id];
  return rpcUrls ? { chain, address, rpcUrls } : undefined;
};

export const GOLD_DEPLOYMENT: GoldDeployment | undefined = parseGoldDeployment(GOLD_DEPLOYMENT_ID, import.meta.env.VITE_GOLD_RPC_URL);

export const isTestnetGoldDeployment = (deployment: GoldDeployment): boolean => deployment.chain.id !== mainnet.id;

const publicClients = new WeakMap<GoldDeployment, PublicClient>();

const getGoldPublicClient = (deployment: GoldDeployment): PublicClient => {
  let client = publicClients.get(deployment);
  if (!client) {
    client = createPublicClient({
      chain: deployment.chain,
      // One round trip for the page's reads; `multicall3` is not assumed, since a local chain has none.
      batch: { multicall: false },
      transport: fallback(deployment.rpcUrls.map((url) => http(url, { batch: true, retryCount: 0, timeout: 10_000 }))),
    });
    publicClients.set(deployment, client);
  }
  return client;
};

/** Unix seconds; undefined when the holder never had gold. */
const readGoldExpiry = async (deployment: GoldDeployment, holder: Address, client: PublicClient): Promise<number | undefined> => {
  const contract = { address: deployment.address, abi: goldAbi } as const;
  const tokenId = await client.readContract({ ...contract, functionName: 'tokenOf', args: [holder] });
  // Token ids start at 1; 0 means the holder has no gold.
  return tokenId > BigInt(0) ? Number(await client.readContract({ ...contract, functionName: 'expiresAt', args: [tokenId] })) : undefined;
};

/** The plans on sale with their current price, and the holder's expiry when it has gold. */
export const readGoldState = async (deployment: GoldDeployment, holder: Address | undefined, client = getGoldPublicClient(deployment)): Promise<GoldState> => {
  const contract = { address: deployment.address, abi: goldAbi } as const;
  const readPlans = async () => {
    const plans = await client.readContract({ ...contract, functionName: 'plans' });
    const quotes = await Promise.all(plans.map((_plan, id) => client.readContract({ ...contract, functionName: 'quote', args: [BigInt(id)] })));
    return plans.map((plan, id) => ({ id, durationSeconds: Number(plan.duration), priceUsdCents: Number(plan.priceUsdCents), quoteWei: quotes[id] }));
  };
  const [plans, expiresAt] = await Promise.all([readPlans(), holder ? readGoldExpiry(deployment, holder, client) : undefined]);
  return { plans, expiresAt };
};

/**
 * What to send with `purchase`: the quote plus 2%, so a price move between the quote and the
 * block that includes the transaction does not revert it. The contract refunds the excess.
 */
export const getGoldPaymentWei = (quoteWei: bigint): bigint => quoteWei + quoteWei / BigInt(50);

export class GoldWalletMissingError extends Error {
  constructor() {
    super('No browser wallet found');
    this.name = 'GoldWalletMissingError';
  }
}

export class GoldPurchaseRevertedError extends Error {
  constructor(hash: Hex) {
    super(`The purchase transaction ${hash} reverted`);
    this.name = 'GoldPurchaseRevertedError';
  }
}

/**
 * What to tell the buyer about a failed payment. viem's full message appends the request, the calldata, a docs link
 * and its version to the sentence that says what went wrong; the full error still goes to the console.
 */
export const getGoldErrorMessage = (error: Error): string => (error instanceof BaseError ? error.shortMessage : error.message);

/** The transaction that took the payment's place in the wallet (its Cancel button, usually) bought nothing. */
export class GoldPurchaseCancelledError extends Error {
  constructor(hash: Hex) {
    super(`The transaction ${hash} was included instead of the payment`);
    this.name = 'GoldPurchaseCancelledError';
  }
}

/** The payment was sent, but its receipt could not be read. It has not failed: it can still be included. */
export class GoldPurchaseUnconfirmedError extends Error {
  constructor(
    public readonly payment: SentGoldPayment,
    public readonly receiptError: unknown,
  ) {
    super(`The purchase transaction ${payment.hash} was sent but is not confirmed yet`);
    this.name = 'GoldPurchaseUnconfirmedError';
  }
}

const getInjectedWallet = (): EIP1193Provider | undefined => (globalThis as { ethereum?: EIP1193Provider }).ethereum;

/** EIP-1193 code 4001, wherever the wallet or viem nests it. */
export const isUserRejection = (error: unknown): boolean => {
  for (let current = error as { code?: unknown; cause?: unknown } | undefined, depth = 0; current && depth < 5; current = current.cause as typeof current, depth++) {
    if (current.code === 4001) return true;
  }
  return false;
};

/** Why the contract refuses a purchase, when it is something the buyer can be told in plain words. */
export const getGoldPurchaseProblem = (error: unknown): 'prepaid-limit' | 'price-unavailable' | undefined => {
  const reverted = error instanceof BaseError ? error.walk((cause) => cause instanceof ContractFunctionRevertedError) : undefined;
  const errorName = reverted instanceof ContractFunctionRevertedError ? reverted.data?.errorName : undefined;
  if (errorName === 'PrepaidLimitExceeded') return 'prepaid-limit';
  return errorName === 'StalePrice' || errorName === 'InvalidPrice' ? 'price-unavailable' : undefined;
};

export interface GoldPayment {
  /**
   * The transaction that paid; not the one first sent when the wallet sped it up. Undefined when only the holder's
   * gold shows that the payment landed, under a hash this device never saw.
   */
  hash?: Hex;
  /** Unix seconds; when the holder's gold expires after this payment. */
  expiresAt: number;
}

interface PurchaseGoldOptions {
  deployment: GoldDeployment;
  /** Who receives the gold; the paying wallet can be any other address. */
  holder: Address;
  planId: number;
  /** The latest expiry of the holder's gold that the caller has seen, in unix seconds. The read before the payment can be answered by a node that is a block behind. */
  expiryKnown?: number;
  provider?: EIP1193Provider;
  client?: PublicClient;
  onStep?: (step: GoldPurchaseStep) => void;
  /** The wallet has sent the payment: whatever fails after this, it can still be included. */
  onSent?: (payment: SentGoldPayment) => void;
}

type SentGoldPurchase = Pick<PurchaseGoldOptions, 'deployment' | 'holder' | 'client'> & SentGoldPayment;

/** The event of the gold a transaction issued to the holder, if it did. */
const findPurchasedLog = ({ logs }: Pick<TransactionReceipt, 'logs'>, deployment: GoldDeployment, holder: Address) =>
  parseEventLogs({ abi: goldAbi, eventName: 'Purchased', logs }).find((log) => isAddressEqual(log.address, deployment.address) && isAddressEqual(log.args.to, holder));

/**
 * What a sent payment bought. Once it is included, its own receipt says so. When the node does not know it (replaced
 * in the wallet, or dropped), the holder's gold does, whichever transaction paid: it expires later than just before.
 * Rejects while the node still has the payment waiting to be included, or cannot say: a later expiry can then be
 * another payment's, and an unchanged one does not mean that the payment is lost.
 */
export const findLandedGoldPayment = async ({
  deployment,
  holder,
  hash,
  expiryBefore,
  client = getGoldPublicClient(deployment),
}: SentGoldPurchase): Promise<GoldPayment | undefined> => {
  // A node does not know a payment that was replaced in the wallet, or dropped.
  const transaction = await client.getTransaction({ hash }).catch((error: unknown) => {
    if (error instanceof TransactionNotFoundError) return undefined;
    throw new GoldPurchaseUnconfirmedError({ hash, expiryBefore }, error);
  });
  if (transaction?.blockNumber === null) throw new GoldPurchaseUnconfirmedError({ hash, expiryBefore }, new Error('The transaction is still pending'));
  if (transaction) {
    // Included: its own receipt says what it bought. The expiry is a separate read, which a node a block behind can answer.
    const receipt = await client.getTransactionReceipt({ hash }).catch((error: unknown) => {
      throw new GoldPurchaseUnconfirmedError({ hash, expiryBefore }, error);
    });
    const purchased = receipt.status === 'success' ? findPurchasedLog(receipt, deployment, holder) : undefined;
    return purchased && { hash: receipt.transactionHash, expiresAt: Number(purchased.args.expiresAt) };
  }
  const expiresAt = await readGoldExpiry(deployment, holder, client);
  return expiresAt !== undefined && expiresAt > expiryBefore ? { expiresAt } : undefined;
};

/** Wait for a payment the wallet has sent. Resolves once `holder` has been issued its gold. */
export const confirmGoldPurchase = async ({
  deployment,
  holder,
  hash,
  expiryBefore,
  client = getGoldPublicClient(deployment),
}: SentGoldPurchase): Promise<GoldPayment> => {
  // A payment sped up in the wallet lands under another hash. The wait finds that one only when it is included during
  // the wait itself, so a check that starts later would never end without a look at the holder's gold.
  const findLanded = () => findLandedGoldPayment({ deployment, holder, hash, expiryBefore, client }).catch(() => undefined);
  let receipt = await client.getTransactionReceipt({ hash }).catch(() => undefined);
  if (!receipt) {
    const landedBefore = await findLanded();
    if (landedBefore) return landedBefore;
    try {
      // The receipt is of the transaction that took this one's place when the wallet sped the payment up or cancelled it.
      receipt = await client.waitForTransactionReceipt({ hash });
    } catch (error) {
      const landedMeanwhile = await findLanded();
      if (landedMeanwhile) return landedMeanwhile;
      // Sent already: a timeout or an unreachable RPC says nothing about whether it will be included.
      throw new GoldPurchaseUnconfirmedError({ hash, expiryBefore }, error);
    }
  }
  if (receipt.status !== 'success') throw new GoldPurchaseRevertedError(receipt.transactionHash);
  const purchased = findPurchasedLog(receipt, deployment, holder);
  if (!purchased) throw new GoldPurchaseCancelledError(receipt.transactionHash);
  return { hash: receipt.transactionHash, expiresAt: Number(purchased.args.expiresAt) };
};

/**
 * Buy or renew gold for `holder`, paid by the browser wallet. Resolves once the transaction is included; the wallet
 * is asked to switch to gold's chain first.
 */
export const purchaseGold = async ({
  deployment,
  holder,
  planId,
  expiryKnown = 0,
  provider = getInjectedWallet(),
  client = getGoldPublicClient(deployment),
  onStep,
  onSent,
}: PurchaseGoldOptions): Promise<GoldPayment> => {
  if (!provider) throw new GoldWalletMissingError();
  const wallet = createWalletClient({ chain: deployment.chain, transport: custom(provider) });

  onStep?.('connecting');
  const [payer] = await wallet.requestAddresses();
  if ((await wallet.getChainId()) !== deployment.chain.id) {
    try {
      await wallet.switchChain({ id: deployment.chain.id });
    } catch (error) {
      // 4902: the wallet does not know the chain yet. Mainnet is always known.
      if (isUserRejection(error)) throw error;
      await wallet.addChain({ chain: { ...deployment.chain, rpcUrls: { default: { http: deployment.rpcUrls } } } });
      await wallet.switchChain({ id: deployment.chain.id });
    }
  }

  // Quoted again here: the page's quote can be minutes old by the time the buyer pays.
  const [quoteWei, expiryRead = 0] = await Promise.all([
    client.readContract({ address: deployment.address, abi: goldAbi, functionName: 'quote', args: [BigInt(planId)] }),
    readGoldExpiry(deployment, holder, client),
  ]);
  const purchase = {
    account: payer,
    address: deployment.address,
    abi: goldAbi,
    functionName: 'purchase',
    args: [holder, BigInt(planId)],
    value: getGoldPaymentWei(quoteWei),
  } as const;
  // A payment the contract is certain to refuse would still cost its gas, so it never reaches the wallet.
  await client.simulateContract(purchase);
  onStep?.('confirming');
  const hash = await wallet.writeContract(purchase);

  onStep?.('mining');
  const payment: SentGoldPayment = { hash, expiryBefore: Math.max(expiryRead, expiryKnown) };
  onSent?.(payment);
  return confirmGoldPurchase({ deployment, holder, client, ...payment });
};

export const getGoldTransactionUrl = (deployment: GoldDeployment, hash: Hex): string | undefined => {
  const explorer = deployment.chain.blockExplorers?.default.url;
  return explorer ? `${explorer}/tx/${hash}` : undefined;
};
