// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EIP712_SIGNATURE_TYPE, PubsubVoter, topicFor, type ChainClient, type PubsubVoterOptions } from '@bitsocial/pubsub-voting';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { getVendoredDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import type { AccountVoteSigner } from '../lib/directory-vote-signer';
import useDirectoryVotesStore, { getDirectoryVoteKey } from '../stores/use-directory-votes-store';
import { refreshDueDirectoryVotes, useDirectoryVote, type DirectoryVoteState } from './use-directory-vote';
import { useVoteTally, type VoteTallyState } from './use-vote-tally';

// Runs the real voting library, tally, hook, refresh, publishing helpers and store. The stand-ins are the account,
// the gossipsub, fetch and block services of the node, and the chain, whose head read can be held while a ballot is signed.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => Promise<void>) => Promise<void> }).act as (cb: () => Promise<void>) => Promise<void>;

const mocks = vi.hoisted(() => {
  // jsdom brings a Uint8Array of its own, which Node's Buffers, and so the ballots the library encodes, are no instance of.
  globalThis.Uint8Array = Object.getPrototypeOf(globalThis.Buffer);
  return {
    voter: undefined as unknown,
    voteSigner: undefined as unknown,
    chain: undefined as unknown,
    account: { id: 'account' },
    helia: {},
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => mocks.account }));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({ default: { getState: () => ({ activeAccountId: 'account' }) } }));
vi.mock('../lib/directory-vote-signer', () => ({ getAccountVoteSigner: () => mocks.voteSigner }));
vi.mock('../lib/browser-libp2p-account', () => ({ getBrowserHeliaNode: () => mocks.helia, getBrowserNameResolvers: () => undefined }));
vi.mock('../lib/directory-vote-criteria', async (importOriginal) => {
  const original = await importOriginal<typeof import('../lib/directory-vote-criteria')>();
  return { ...original, loadDirectoryVoteCriteria: async () => original.getVendoredDirectoryVoteCriteria() };
});
vi.mock('./use-directory-vote-criteria', () => ({ useDirectoryVoteCriteria: () => criteria }));
vi.mock('../lib/pubsub-voter', () => ({
  isTestnetVotingChain: () => true,
  getVotingChainClient: () => mocks.chain,
  getOrCreateBrowserPubsubVoter: () => mocks.voter,
}));

const criteria = getVendoredDirectoryVoteCriteria().criteriaByDirectoryCode.get('memes')!;
const community = { publicKey: '12D3KooWR7nTdKZqZ1twGWMfVsXYDGp1XAKUrnYznKP651jFrizE' };
const HEAD_BLOCK = 1000 * criteria.blocksPerBucket + 5;

/** Every topic change and broadcast the node was asked for, oldest first. */
let network: string[];
let holdNextSigning: boolean;
/** Answers the head read that the ballot being signed waits for. */
let finishSigning: (() => void) | undefined;
let voter: PubsubVoter;
let voteSigner: AccountVoteSigner;
let root: Root;
let tally: VoteTallyState;
let directory: DirectoryVoteState;

const Directory = () => {
  tally = useVoteTally('memes');
  directory = useDirectoryVote(tally);
  return null;
};

const openDirectory = async () => {
  await act(async () => root.render(createElement(Directory)));
  await act(() => vi.waitFor(() => expect(tally.state).toBe('ready')));
};

const leaveDirectory = async () => {
  await act(async () => root.render(null));
  // Long enough for the contest to leave its topic, if the page's departure made it.
  await new Promise((resolve) => setTimeout(resolve, 50));
};

const waitUntilSigning = () => act(() => vi.waitFor(() => expect(finishSigning).toBeDefined()));

const createHeliaNode = () => {
  const blocks = new Map<string, Uint8Array>();
  return {
    libp2p: {
      getConnections: () => [],
      getPeers: () => [],
      services: {
        pubsub: {
          topicValidators: new Map(),
          getSubscribers: () => [],
          subscribe: () => network.push('join'),
          unsubscribe: () => network.push('leave'),
          publish: async () => {
            network.push('broadcast');
            return { recipients: ['peer'] };
          },
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        },
        fetch: { fetch: async () => undefined, registerLookupFunction: () => undefined, unregisterLookupFunction: () => undefined },
      },
    },
    blockstore: {
      get: async (cid: object) => {
        const block = blocks.get(cid.toString());
        if (!block) throw new Error('block not found');
        return block;
      },
      put: async (cid: object, block: Uint8Array) => blocks.set(cid.toString(), block),
      has: async (cid: object) => blocks.has(cid.toString()),
    },
  } as unknown as PubsubVoterOptions['helia'];
};

const createChain = () => {
  let isSigning = false;
  return {
    getBlockNumber: async () => {
      if (isSigning) {
        isSigning = false;
        await new Promise<void>((resolve) => (finishSigning = resolve));
      }
      return BigInt(HEAD_BLOCK);
    },
    getBlock: async () => ({ hash: `0x${'11'.repeat(32)}` }),
    readContract: async ({ functionName }: { functionName: string }) => {
      if (functionName === 'supportsInterface') return true;
      // The balance is the last read of the eligibility check; the next head read is the one the ballot is signed for.
      if (holdNextSigning) isSigning = true;
      holdNextSigning = false;
      return BigInt(1);
    },
  } as unknown as ChainClient;
};

beforeEach(() => {
  localStorage.clear();
  useDirectoryVotesStore.setState({ votes: {} });
  network = [];
  holdNextSigning = true;
  finishSigning = undefined;
  const wallet = privateKeyToAccount(generatePrivateKey());
  voteSigner = {
    address: wallet.address,
    signer: { address: () => wallet.address, signBallot: async (typedData) => ({ signature: await wallet.signTypedData(typedData), type: EIP712_SIGNATURE_TYPE }) },
  };
  const chain = createChain();
  voter = new PubsubVoter({ helia: createHeliaNode(), chains: () => chain, dataPath: false });
  Object.assign(mocks, { voter, voteSigner, chain });
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
  finishSigning?.();
  await act(async () => root.unmount());
  await voter.destroy();
});

describe('the row marked busy while a vote is being signed', () => {
  it('is the one the caller names: a community listed without a public key is a row keyed by its address', async () => {
    await openDirectory();
    let voting!: Promise<unknown>;
    await act(async () => {
      voting = directory.toggleVote(community, 'listed-by-address.bso');
      await waitUntilSigning();
    });

    expect(directory.pendingVote).toEqual({ source: 'row', key: 'listed-by-address.bso' });
    await act(async () => finishSigning!());
    await voting;
  });
});

describe('leaving the directory while a vote is being signed', () => {
  const voteKey = () => getDirectoryVoteKey(voteSigner.address, criteria.contestId);

  // A peer that could not check the ballot drops it silently, and only a tab on the topic offers it again.
  it('still broadcasts and stores the vote, and stays on the topic', async () => {
    await openDirectory();
    const voting = directory.toggleVote(community);
    await waitUntilSigning();

    await leaveDirectory();
    await act(async () => finishSigning!());

    await expect(voting).resolves.toEqual({ status: 'voted' });
    expect(useDirectoryVotesStore.getState().votes[voteKey()]).toMatchObject({ community });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(network).toEqual(['join', 'broadcast']);
  });

  it('still broadcasts and stores a vote the background refresh was re-signing, and stays on the topic', async () => {
    const dueVote = { address: voteSigner.address, contestId: criteria.contestId, topic: await topicFor(criteria), community, blockNumber: criteria.blocksPerBucket };
    useDirectoryVotesStore.getState().setVote(dueVote);
    await openDirectory();
    const refreshing = refreshDueDirectoryVotes({ voteSigner, helia: mocks.helia as PubsubVoterOptions['helia'], nameResolvers: undefined });
    await waitUntilSigning();

    await leaveDirectory();
    finishSigning!();
    await refreshing;

    expect(useDirectoryVotesStore.getState().votes[voteKey()].blockNumber).toBeGreaterThan(dueVote.blockNumber);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(network).toEqual(['join', 'broadcast']);
  });

  it('joins a contest no page has open to re-sign its vote, and leaves it again when that fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    voteSigner.signer.signBallot = async () => {
      throw new Error('wallet refused');
    };
    useDirectoryVotesStore
      .getState()
      .setVote({ address: voteSigner.address, contestId: criteria.contestId, topic: await topicFor(criteria), community, blockNumber: criteria.blocksPerBucket });
    const refreshing = refreshDueDirectoryVotes({ voteSigner, helia: mocks.helia as PubsubVoterOptions['helia'], nameResolvers: undefined });
    await waitUntilSigning();
    finishSigning!();
    await refreshing;

    await vi.waitFor(() => expect(network).toEqual(['join', 'leave']));
    vi.restoreAllMocks();
  });

  it('leaves the topic when signing fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    voteSigner.signer.signBallot = async () => {
      throw new Error('wallet refused');
    };
    await openDirectory();
    const voting = directory.toggleVote(community);
    await waitUntilSigning();

    await leaveDirectory();
    expect(network).toEqual(['join']);
    finishSigning!();

    await expect(voting).resolves.toMatchObject({ status: 'failed', error: new Error('wallet refused') });
    await vi.waitFor(() => expect(network).toEqual(['join', 'leave']));
    vi.restoreAllMocks();
  });

  it('stays on the topic when the directory is open again by the time the vote is sent', async () => {
    await openDirectory();
    const voting = directory.toggleVote(community);
    await waitUntilSigning();

    await leaveDirectory();
    // Showing the votes again does not wait for the ballot.
    await openDirectory();
    await act(async () => {
      finishSigning!();
      await voting;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(network).toEqual(['join', 'broadcast']);
  });
});
