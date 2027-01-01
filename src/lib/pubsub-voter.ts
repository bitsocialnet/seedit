import { PubsubVoter, type ChainClient, type ChainClientFactory, type NameResolver, type PubsubVoterOptions } from '@bitsocial/pubsub-voting';
import { createPublicClient, fallback, http } from 'viem';
import { baseSepolia, mainnet } from 'viem/chains';
import { setVoterNode } from './vote-peers';

// Each voting endpoint must serve state a full vote-expiry window behind head (30 days) and allow
// browser CORS, because joining a contest re-verifies every live ballot at its bucket block.
// fallback() tries them in order, so the most reliable archive endpoint goes first.
// Base Sepolia's 200 ms blocks make that 12.96M blocks. Checked 2026-11-09: drpc, publicnode and
// pocket.network prune or route to pruned nodes before that, nodies.app fails the CORS preflight,
// and sepolia-preconf.base.org answers every request with 401, so they are deliberately absent.
const BASE_SEPOLIA_VOTING_RPC_URLS = [
  'https://sepolia.base.org',
  'https://base-sepolia.rpc.sentio.xyz',
  'https://base-sepolia.gateway.tenderly.co',
  'https://84532.rpc.thirdweb.com',
] as const;
// On Ethereum the window is 216,300 blocks. Checked 2026-12-22 at that depth with balanceOf calls and 200-read
// multicalls: blastapi answered every one; tenderly answered all at a visitor's pace and 429 to some of a burst;
// mevblocker answered about nine in ten and timed out on the rest; drpc serves the state but soon answers 429, so it is
// the last resort. All four pass the CORS preflight. 1rpc.io/eth and publicnode refuse state that old, so they are
// deliberately absent.
const ETHEREUM_VOTING_RPC_URLS = [
  'https://eth-mainnet.public.blastapi.io',
  'https://mainnet.gateway.tenderly.co',
  'https://rpc.mevblocker.io',
  'https://eth.drpc.org',
] as const;

const createVotingChainClient = (chain: typeof baseSepolia | typeof mainnet, urls: readonly string[]) =>
  createPublicClient({
    chain,
    transport: fallback(
      urls.map((url) => http(url, { retryCount: 0, timeout: 10_000 })),
      { retryCount: 1 },
    ),
  }) as ChainClient;

const votingChainClients = new Map<number, ChainClient>([
  [baseSepolia.id, createVotingChainClient(baseSepolia, BASE_SEPOLIA_VOTING_RPC_URLS)],
  [mainnet.id, createVotingChainClient(mainnet, ETHEREUM_VOTING_RPC_URLS)],
]);

/** Return the one shared client for a supported voting chain; unknown chains recuse. */
export const getVotingChainClient: ChainClientFactory = ({ chainId }) => votingChainClients.get(chainId);

/** Testnet contests show their votes but must not reorder directories or pick winners. */
export const isTestnetVotingChain = (chainId: number): boolean => chainId !== mainnet.id;

type BrowserPubsubVoterOptions = Pick<PubsubVoterOptions, 'helia' | 'nameResolvers'>;

/** Browser storage is persistent IndexedDB whenever dataPath is left enabled. */
export const createBrowserPubsubVoter = ({ helia, nameResolvers }: BrowserPubsubVoterOptions): PubsubVoter =>
  new PubsubVoter({
    helia,
    chains: getVotingChainClient,
    nameResolvers,
  });

const votersByHelia = new WeakMap<PubsubVoterOptions['helia'], Map<NameResolver[] | undefined, PubsubVoter>>();

/** Share one long-lived voter across every view using the same PKC node and resolvers. */
export const getOrCreateBrowserPubsubVoter = ({ helia, nameResolvers }: BrowserPubsubVoterOptions): PubsubVoter => {
  let votersByResolvers = votersByHelia.get(helia);
  if (!votersByResolvers) {
    votersByResolvers = new Map();
    votersByHelia.set(helia, votersByResolvers);
  }

  const existing = votersByResolvers.get(nameResolvers);
  if (existing) return existing;

  const voter = createBrowserPubsubVoter({ helia, nameResolvers });
  votersByResolvers.set(nameResolvers, voter);
  setVoterNode(voter, helia);
  return voter;
};
