import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  decodeFunctionData,
  encodeAbiParameters,
  encodeErrorResult,
  encodeEventTopics,
  InsufficientFundsError,
  parseAbi,
  TransactionNotFoundError,
  type EIP1193Provider,
  type PublicClient,
} from 'viem';
import { hardhat, mainnet, sepolia } from 'viem/chains';
import { describe, expect, it, vi } from 'vitest';
import {
  confirmGoldPurchase,
  findLandedGoldPayment,
  getGoldErrorMessage,
  getGoldPaymentWei,
  getGoldPurchaseProblem,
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

// As MintPass.sol declares them.
const purchasedAbi = parseAbi([
  'event Purchased(address indexed payer, address indexed to, uint256 indexed tokenId, uint256 planId, uint256 paidWei, uint256 expiresAt)',
]);
const errorsAbi = parseAbi([
  'error InsufficientPayment(uint256 required, uint256 sent)',
  'error InvalidPrice(int256 answer)',
  'error StalePrice(uint256 updatedAt)',
  'error PrepaidLimitExceeded(uint256 expiresAt, uint256 limit)',
]);
const PAID_EXPIRY = 1_900_000_000;
const purchasedLog = ({ address = GOLD, to = HOLDER }: { address?: string; to?: `0x${string}` } = {}) => ({
  address,
  topics: encodeEventTopics({ abi: purchasedAbi, eventName: 'Purchased', args: { payer: PAYER, to, tokenId: BigInt(1) } }),
  data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }], [BigInt(0), BigInt(1000), BigInt(PAID_EXPIRY)]),
});

// What viem throws for a read or a simulation the contract reverts.
const contractError = (errorName: 'InsufficientPayment' | 'InvalidPrice' | 'StalePrice' | 'PrepaidLimitExceeded', args: readonly bigint[]) =>
  new ContractFunctionExecutionError(
    new ContractFunctionRevertedError({ abi: goldAbi, functionName: 'purchase', data: encodeErrorResult({ abi: errorsAbi, errorName, args } as never) }),
    { abi: goldAbi, args: [HOLDER, BigInt(0)], functionName: 'purchase' },
  );

const createClient = ({ tokenId = BigInt(0), expiresAt = BigInt(0), receipt = {} }: { tokenId?: bigint; expiresAt?: bigint; receipt?: object } = {}) => {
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
  const waitForTransactionReceipt = vi.fn(async () => ({ status: 'success', transactionHash: HASH, logs: [purchasedLog()], ...receipt }));
  // Not included yet when the payment has just been sent, unless a test says otherwise.
  const getTransactionReceipt = vi.fn(async () => {
    throw new Error('The transaction receipt could not be found');
  });
  // Unknown to the node, as a payment replaced in the wallet is, unless a test says otherwise. It has to be the error
  // viem has for that: any other one is a failed lookup, which says nothing about the payment.
  const getTransaction = vi.fn(async (): Promise<{ blockNumber: bigint | null }> => {
    throw new TransactionNotFoundError({ hash: HASH });
  });
  const simulateContract = vi.fn(async (_call: object) => ({}));
  return {
    client: { readContract, simulateContract, getTransaction, getTransactionReceipt, waitForTransactionReceipt } as unknown as PublicClient,
    readContract,
    getTransaction,
    getTransactionReceipt,
    simulateContract,
    waitForTransactionReceipt,
  };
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

    expect(await purchaseGold({ deployment, holder: HOLDER, planId: 1, provider, client, onStep: (step) => steps.push(step) })).toEqual({
      hash: HASH,
      expiresAt: PAID_EXPIRY,
    });

    const [transaction] = calls.find((call) => call.method === 'eth_sendTransaction')!.params as [{ from: string; to: string; value: string; data: `0x${string}` }];
    expect(transaction.from.toLowerCase()).toBe(PAYER.toLowerCase());
    expect(transaction.to.toLowerCase()).toBe(GOLD.toLowerCase());
    expect(BigInt(transaction.value)).toBe(BigInt(2040));
    expect(decodeFunctionData({ abi: goldAbi, data: transaction.data })).toEqual({ functionName: 'purchase', args: [HOLDER, BigInt(1)] });
    expect(waitForTransactionReceipt).toHaveBeenCalledWith({ hash: HASH });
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
    // The wallet is given the RPC gold is read through, which for a local chain is not viem's preset one.
    const [added] = unknown.calls.find((call) => call.method === 'wallet_addEthereumChain')!.params as [{ rpcUrls: string[] }];
    expect(added.rpcUrls).toEqual(deployment.rpcUrls);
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
      purchaseGold({
        deployment,
        holder: HOLDER,
        planId: 0,
        provider: createProvider().provider,
        client: createClient({ receipt: { status: 'reverted', logs: [] } }).client,
      }),
    ).rejects.toBeInstanceOf(GoldPurchaseRevertedError);
  });

  it('tries the payment out first, and does not ask the wallet for one the contract is certain to refuse', async () => {
    const { client, simulateContract } = createClient();
    const { provider, calls } = createProvider();
    const refused = contractError('PrepaidLimitExceeded', [BigInt(2), BigInt(1)]);
    simulateContract.mockRejectedValueOnce(refused);
    await expect(purchaseGold({ deployment, holder: HOLDER, planId: 1, provider, client })).rejects.toBe(refused);
    expect(calls.map((call) => call.method)).not.toContain('eth_sendTransaction');
    expect(simulateContract).toHaveBeenCalledWith(expect.objectContaining({ account: PAYER, functionName: 'purchase', args: [HOLDER, BigInt(1)], value: BigInt(2040) }));
  });

  it('does not call a payment that was sent failed when its receipt cannot be read: it hands over the hash, and can confirm it later', async () => {
    const { client, waitForTransactionReceipt } = createClient();
    waitForTransactionReceipt.mockRejectedValueOnce(new Error('Timed out while waiting for transaction'));
    const onSent = vi.fn();
    const error = await purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client, onSent }).catch((caught) => caught);
    expect(error).toBeInstanceOf(GoldPurchaseUnconfirmedError);
    const payment = { hash: HASH, expiryBefore: 0 } as const;
    expect(error.payment).toEqual(payment);
    expect(onSent).toHaveBeenCalledWith(payment);

    expect(await confirmGoldPurchase({ deployment, holder: HOLDER, client, ...payment })).toEqual({ hash: HASH, expiresAt: PAID_EXPIRY });
  });

  it("hands over the expiry of the holder's gold from before a renewal", async () => {
    const onSent = vi.fn();
    const { client } = createClient({ tokenId: BigInt(7), expiresAt: BigInt(1_800_000_000) });
    // The contract keeps answering 1_800_000_000, so only the receipt can confirm it.
    await purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client, onSent });
    expect(onSent).toHaveBeenCalledWith({ hash: HASH, expiryBefore: 1_800_000_000 });
  });

  it('does not take the gold of the purchase before for a pending renewal when a node that is a block behind is asked just before paying', async () => {
    const { client, readContract, waitForTransactionReceipt } = createClient({ tokenId: BigInt(7), expiresAt: BigInt(PAID_EXPIRY) });
    readContract.mockImplementationOnce(async () => BigInt(1000)); // quote
    readContract.mockImplementationOnce(async () => BigInt(7)); // tokenOf
    readContract.mockImplementationOnce(async () => BigInt(1_800_000_000)); // expiresAt, from before the last purchase
    waitForTransactionReceipt.mockRejectedValue(new Error('Timed out while waiting for transaction'));
    const onSent = vi.fn();
    const renewal = purchaseGold({ deployment, holder: HOLDER, planId: 0, expiryKnown: PAID_EXPIRY, provider: createProvider().provider, client, onSent });
    await expect(renewal).rejects.toBeInstanceOf(GoldPurchaseUnconfirmedError);
    expect(onSent).toHaveBeenCalledWith({ hash: HASH, expiryBefore: PAID_EXPIRY });
  });

  // viem finds a replacement only when it is included during the wait, so the hash alone times out on every check.
  it('confirms a payment whose replacement was included before the check started', async () => {
    const { client, waitForTransactionReceipt } = createClient({ tokenId: BigInt(1), expiresAt: BigInt(PAID_EXPIRY) });
    waitForTransactionReceipt.mockRejectedValue(new Error('Timed out while waiting for transaction'));
    for (const expiryBefore of [0, 1_800_000_000]) {
      expect(await confirmGoldPurchase({ deployment, holder: HOLDER, hash: HASH, expiryBefore, client })).toEqual({ expiresAt: PAID_EXPIRY });
    }
    expect(waitForTransactionReceipt).not.toHaveBeenCalled();
    // The gold the holder already had is no sign of a payment.
    await expect(confirmGoldPurchase({ deployment, holder: HOLDER, hash: HASH, expiryBefore: PAID_EXPIRY, client })).rejects.toBeInstanceOf(GoldPurchaseUnconfirmedError);
  });

  it('confirms a payment whose replacement the wait missed', async () => {
    const { client, readContract, waitForTransactionReceipt } = createClient();
    waitForTransactionReceipt.mockImplementationOnce(async () => {
      readContract.mockResolvedValue(BigInt(PAID_EXPIRY));
      throw new Error('Timed out while waiting for transaction');
    });
    expect(await confirmGoldPurchase({ deployment, holder: HOLDER, hash: HASH, expiryBefore: 0, client })).toEqual({ expiresAt: PAID_EXPIRY });
  });

  // Another payment for the same holder: from another device, or an earlier one that was given up on.
  it('does not take gold another payment bought for a payment the node still reports as pending', async () => {
    const { client, getTransaction, waitForTransactionReceipt } = createClient({ tokenId: BigInt(1), expiresAt: BigInt(PAID_EXPIRY) });
    getTransaction.mockResolvedValue({ blockNumber: null });
    waitForTransactionReceipt.mockRejectedValue(new Error('Timed out while waiting for transaction'));
    const payment = { hash: HASH, expiryBefore: 1_800_000_000 } as const;
    await expect(confirmGoldPurchase({ deployment, holder: HOLDER, client, ...payment })).rejects.toMatchObject({ name: 'GoldPurchaseUnconfirmedError', payment });
    await expect(findLandedGoldPayment({ deployment, holder: HOLDER, client, ...payment })).rejects.toMatchObject({ name: 'GoldPurchaseUnconfirmedError', payment });
  });

  it.each([
    ['has not moved', 1_800_000_000],
    ['is later', PAID_EXPIRY],
  ])('cannot tell whether a payment landed while its lookup fails, when the expiry %s', async (_expiry, expiresAt) => {
    const { client, getTransaction } = createClient({ tokenId: BigInt(1), expiresAt: BigInt(expiresAt) });
    const lookupError = new Error('The request took too long to respond');
    getTransaction.mockRejectedValue(lookupError);
    const payment = { hash: HASH, expiryBefore: 1_800_000_000 } as const;
    await expect(findLandedGoldPayment({ deployment, holder: HOLDER, client, ...payment })).rejects.toMatchObject({
      name: 'GoldPurchaseUnconfirmedError',
      payment,
      receiptError: lookupError,
    });
  });

  // The expiry is a separate read of the latest block, which a node that is a block behind can answer.
  it("goes by an included payment's own receipt, whatever expiry is read", async () => {
    const stale = createClient({ tokenId: BigInt(1), expiresAt: BigInt(1_800_000_000) });
    stale.getTransaction.mockResolvedValue({ blockNumber: BigInt(5) });
    stale.getTransactionReceipt.mockResolvedValue({ status: 'success', transactionHash: HASH, logs: [purchasedLog()] } as never);
    const payment = { hash: HASH, expiryBefore: 1_800_000_000 } as const;
    expect(await findLandedGoldPayment({ deployment, holder: HOLDER, client: stale.client, ...payment })).toEqual({ hash: HASH, expiresAt: PAID_EXPIRY });

    // A reverted payment bought nothing, also when another payment has moved the expiry since.
    const other = createClient({ tokenId: BigInt(1), expiresAt: BigInt(PAID_EXPIRY) });
    other.getTransaction.mockResolvedValue({ blockNumber: BigInt(5) });
    other.getTransactionReceipt.mockResolvedValue({ status: 'reverted', transactionHash: HASH, logs: [] } as never);
    expect(await findLandedGoldPayment({ deployment, holder: HOLDER, client: other.client, ...payment })).toBeUndefined();

    // Included, but the receipt cannot be read: nothing says that it is unpaid.
    other.getTransactionReceipt.mockRejectedValue(new Error('The request took too long to respond'));
    await expect(findLandedGoldPayment({ deployment, holder: HOLDER, client: other.client, ...payment })).rejects.toMatchObject({
      name: 'GoldPurchaseUnconfirmedError',
      payment,
    });
  });

  it('goes by the expiry once the node does not know the payment', async () => {
    const { client } = createClient({ tokenId: BigInt(1), expiresAt: BigInt(PAID_EXPIRY) });
    const payment = { deployment, holder: HOLDER, client, hash: HASH } as const;
    expect(await findLandedGoldPayment({ ...payment, expiryBefore: 1_800_000_000 })).toEqual({ expiresAt: PAID_EXPIRY });
    expect(await findLandedGoldPayment({ ...payment, expiryBefore: PAID_EXPIRY })).toBeUndefined();
  });

  it('leaves a payment unconfirmed when neither its receipt nor the contract can be read', async () => {
    const { client, readContract, waitForTransactionReceipt } = createClient();
    readContract.mockRejectedValue(new Error('HTTP request failed'));
    waitForTransactionReceipt.mockRejectedValue(new Error('HTTP request failed'));
    await expect(confirmGoldPurchase({ deployment, holder: HOLDER, hash: HASH, expiryBefore: 0, client })).rejects.toBeInstanceOf(GoldPurchaseUnconfirmedError);
  });

  // viem resolves with the receipt of whatever transaction took the payment's nonce in the wallet.
  it('returns the transaction that paid when the wallet sped the payment up', async () => {
    const { client } = createClient({ receipt: { transactionHash: REPLACEMENT_HASH } });
    expect((await purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client })).hash).toBe(REPLACEMENT_HASH);
  });

  it('does not take a payment cancelled in the wallet, or replaced by another transaction, for a purchase', async () => {
    // Successful receipts all of them: one without a purchase, one for another account, one of another contract.
    for (const logs of [[], [purchasedLog({ to: PAYER })], [purchasedLog({ address: PAYER })]]) {
      const { client } = createClient({ receipt: { transactionHash: REPLACEMENT_HASH, logs } });
      await expect(purchaseGold({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client })).rejects.toBeInstanceOf(
        GoldPurchaseCancelledError,
      );
    }
  });
});

describe('helpers', () => {
  it("names the contract's reasons a buyer can act on, and leaves the rest to the error's own words", () => {
    expect(getGoldPurchaseProblem(contractError('PrepaidLimitExceeded', [BigInt(2), BigInt(1)]))).toBe('prepaid-limit');
    expect(getGoldPurchaseProblem(contractError('StalePrice', [BigInt(1)]))).toBe('price-unavailable');
    expect(getGoldPurchaseProblem(contractError('InvalidPrice', [BigInt(0)]))).toBe('price-unavailable');
    expect(getGoldPurchaseProblem(contractError('InsufficientPayment', [BigInt(2), BigInt(1)]))).toBeUndefined();
    expect(getGoldPurchaseProblem(new Error('insufficient funds'))).toBeUndefined();
  });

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
