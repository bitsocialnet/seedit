import { useEffect, useRef, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { topicFor, type Community, type Criteria, type NameResolver, type PubsubVoterOptions } from '@bitsocial/pubsub-voting';
import { loadDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import { getAccountVoteSigner, type AccountVoteSigner } from '../lib/directory-vote-signer';
import type { GoldAccount } from '../lib/gold-holder';
import { isDirectoryVoteEngaged } from '../lib/directory-vote-engagement';
import { getDirectoryVoteVisits } from '../lib/directory-vote-visits';
import {
  isDirectoryVoteExpired,
  isDirectoryVoteRefreshDue,
  isLaterDirectoryVoteBucket,
  publishDirectoryVote,
  resolveDirectoryCommunity,
  withDirectoryVoteLock,
  withStoredDirectoryVotesLock,
} from '../lib/directory-vote-publishing';
import { getOrCreateBrowserPubsubVoter, getVotingChainClient, isTestnetVotingChain } from '../lib/pubsub-voter';
import useDirectoryVotesStore, { getDirectoryVoteKey, type StoredDirectoryVote } from '../stores/use-directory-votes-store';
import { getBrowserHeliaNode, getBrowserNameResolvers } from '../lib/browser-libp2p-account';
import type { VoteTallyState } from './use-vote-tally';

export type DirectoryVoteOutcome =
  | { status: 'voted' }
  | { status: 'withdrawn' }
  | { status: 'unavailable' }
  /** The address names no community, or its record could not be loaded and a vote would list a community nobody can open. */
  | { status: 'community-not-found' }
  /**
   * The account was left before the ballot was signed, or the directory while the community was resolving or its record
   * loading, or another tab changed the vote to withdraw, so nothing was published.
   */
  | { status: 'cancelled' }
  | { status: 'ineligible'; address: string; testnet: boolean }
  | { status: 'failed'; error: Error };

/**
 * The ballot being resolved, signed, and broadcast: from a directory row (keyed by its public key,
 * or its address when the list has no key) or from the submit form.
 */
type PendingDirectoryVote = { source: 'row'; key: string } | { source: 'form' };

export interface DirectoryVoteState {
  /** The community this account's voting wallet currently votes for in this directory. */
  votedCommunity?: Community;
  pendingVote?: PendingDirectoryVote;
  /** Vote for a community, or withdraw when it is already this account's vote. */
  /** `key` names the row to mark busy; a row listed without a public key is keyed by its address. */
  toggleVote: (target: Community, key?: string) => Promise<DirectoryVoteOutcome>;
  /** Resolve a community address, then vote for it; covers listed communities without a key. */
  voteForAddress: (address: string, pending: PendingDirectoryVote) => Promise<DirectoryVoteOutcome>;
  /** Resolve a typed community address and vote for it only once its record loads. */
  submitCommunity: (address: string) => Promise<DirectoryVoteOutcome>;
}

interface AccountWithPkc {
  pkc?: { getCommunity: (args: Community & { abortSignal?: AbortSignal }) => Promise<unknown> };
}

// pkc-js keeps retrying an unreachable community for minutes, and the form and every vote button wait on it.
const COMMUNITY_LOAD_TIMEOUT_MS = 60_000;

const getAccountPkc = (account: unknown) => (account && typeof account === 'object' ? (account as AccountWithPkc).pkc : undefined);

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/**
 * The vote as last saved by any tab; this tab's storage event for another tab's save can still be on its way.
 * The store has no `persist` when the browser blocks site data: the votes are then this tab's, in memory.
 */
const readStoredDirectoryVote = async (key: string): Promise<StoredDirectoryVote | undefined> => {
  await useDirectoryVotesStore.persist?.rehydrate();
  return useDirectoryVotesStore.getState().votes[key];
};

/** Compared by value: rehydrating from storage replaces every record object. */
const isSameDirectoryVote = (stored: StoredDirectoryVote | undefined, expected: StoredDirectoryVote): boolean =>
  !!stored &&
  stored.topic === expected.topic &&
  stored.blockNumber === expected.blockNumber &&
  stored.community?.publicKey === expected.community?.publicKey &&
  // Ballots of one bucket share a block number, so only the flag tells a repeated choice from the first.
  !stored.resignNextBucket === !expected.resignNextBucket;

/**
 * The record to keep after a ballot is published. A ballot that replaces another in the same bucket
 * may lose the lowest-CID tie-break, and one signed through a node that lags a bucket behind loses, so it
 * stays flagged (a withdrawal included) until it is re-signed in a bucket after both. An unflagged
 * withdrawal is kept for its bucket only, so that a vote cast in that bucket is flagged.
 */
export const nextDirectoryVoteRecord = (
  previous: StoredDirectoryVote | undefined,
  published: Omit<StoredDirectoryVote, 'resignNextBucket'>,
  criteria: Criteria,
): StoredDirectoryVote => {
  if (previous?.topic !== published.topic || isLaterDirectoryVoteBucket(criteria, published.blockNumber, previous.blockNumber)) return published;
  return { ...published, blockNumber: Math.max(previous.blockNumber, published.blockNumber), resignNextBucket: true };
};

export const useDirectoryVote = (voteTally: VoteTallyState): DirectoryVoteState => {
  const account = useAccount();
  const voteSigner = getAccountVoteSigner(account);
  const helia = getBrowserHeliaNode(account);
  const nameResolvers = getBrowserNameResolvers(account);
  const pkc = getAccountPkc(account);
  const { criteria, contest } = voteTally;
  // By wallet and contest: the page stays open when the user switches accounts, and that account can vote meanwhile.
  const [pendingVotes, setPendingVotes] = useState<Record<string, PendingDirectoryVote | undefined>>({});
  const voteKey = voteSigner && criteria ? getDirectoryVoteKey(voteSigner.address, criteria.contestId) : undefined;
  const pendingVote = voteKey ? pendingVotes[voteKey] : undefined;
  const storedVote = useDirectoryVotesStore((state) => (voteKey ? state.votes[voteKey] : undefined));
  const setVote = useDirectoryVotesStore((state) => state.setVote);
  const directoryScopeRef = useRef<AbortController>(undefined);

  // Leaving the directory, moving to another one, or switching accounts cancels a vote still resolving its
  // community or checking its record. Past that, publish() goes on without the page but not without the account.
  useEffect(() => {
    const scope = new AbortController();
    directoryScopeRef.current = scope;
    return () => scope.abort();
  }, [criteria?.contestId, voteSigner?.address]);

  // A vote stored for an older manifest revision lives on a dead topic, so it is not this contest's vote.
  const votedCommunity = storedVote && contest && storedVote.topic === contest.topic ? storedVote.community : undefined;

  /** Marks the vote as pending for the account that casts it until `send` settles. */
  const withPendingVote = async (pending: PendingDirectoryVote, send: () => Promise<DirectoryVoteOutcome>): Promise<DirectoryVoteOutcome> => {
    if (!voteKey) return { status: 'unavailable' };
    setPendingVotes((votes) => ({ ...votes, [voteKey]: pending }));
    try {
      return await send();
    } finally {
      // A vote sent meanwhile has its own mark.
      setPendingVotes((votes) => (votes[voteKey] === pending ? { ...votes, [voteKey]: undefined } : votes));
    }
  };

  const publish = async (target: Community | undefined): Promise<DirectoryVoteOutcome> => {
    if (!criteria || !voteSigner || !helia) return { status: 'unavailable' };

    try {
      const voter = getOrCreateBrowserPubsubVoter({ helia, nameResolvers });
      const lockKey = getDirectoryVoteKey(voteSigner.address, criteria.contestId);
      return await withDirectoryVoteLock(lockKey, async (): Promise<DirectoryVoteOutcome> => {
        // The click withdraws the vote this page showed, not one another tab has cast since.
        if (!target && (await readStoredDirectoryVote(lockKey))?.community?.publicKey !== votedCommunity?.publicKey) return { status: 'cancelled' };
        const result = await publishDirectoryVote({
          voter,
          criteria,
          signer: voteSigner.signer,
          address: voteSigner.address,
          community: target,
          // Read from the store, because the account can also change after this page was left.
          isCancelled: () => accountsStore.getState().activeAccountId !== account?.id,
        });
        if (result.status === 'cancelled') return result;
        if (result.status === 'ineligible') {
          return { status: 'ineligible', address: voteSigner.address, testnet: isTestnetVotingChain(criteria.bucketChainId) };
        }
        const published = { address: voteSigner.address, contestId: criteria.contestId, topic: result.topic, community: target, blockNumber: result.blockNumber };
        await withStoredDirectoryVotesLock(async () => {
          // Read after publishing: without Web Locks, another tab may have re-signed this vote meanwhile.
          const previous = await readStoredDirectoryVote(lockKey);
          setVote(nextDirectoryVoteRecord(previous, published, criteria));
        });
        return { status: target ? 'voted' : 'withdrawn' };
      });
    } catch (error) {
      console.error(`Failed to publish directory vote for '${criteria.contestId}'`, error);
      return { status: 'failed', error: asError(error) };
    }
  };

  const toggleVote = (target: Community, key = target.publicKey) =>
    withPendingVote({ source: 'row', key }, () => publish(target.publicKey === votedCommunity?.publicKey ? undefined : target));

  const resolveAndVote = async (address: string, { mustLoad }: { mustLoad: boolean }): Promise<DirectoryVoteOutcome> => {
    if (!criteria || !voteSigner || !helia || (mustLoad && !pkc)) return { status: 'unavailable' };

    // Taken before the first await: the ref moves on to the next directory's scope.
    const scope = directoryScopeRef.current?.signal;
    let target: Community | undefined;
    try {
      target = await resolveDirectoryCommunity(address, nameResolvers);
    } catch (error) {
      return { status: 'failed', error: asError(error) };
    }
    if (scope?.aborted) return { status: 'cancelled' };
    if (!target) return { status: 'community-not-found' };
    if (mustLoad && pkc) {
      const controller = new AbortController();
      const cancel = () => controller.abort();
      scope?.addEventListener('abort', cancel);
      const timeout = setTimeout(cancel, COMMUNITY_LOAD_TIMEOUT_MS);
      let record: unknown;
      try {
        record = await pkc.getCommunity({ ...target, abortSignal: controller.signal });
      } catch (error) {
        if (!scope?.aborted) console.warn(`Failed to load '${address}' to vote for it`, error);
      } finally {
        clearTimeout(timeout);
        scope?.removeEventListener('abort', cancel);
      }
      if (scope?.aborted) return { status: 'cancelled' };
      if (!record) return { status: 'community-not-found' };
    }
    return publish(target);
  };

  const voteForAddress = (address: string, pending: PendingDirectoryVote) => withPendingVote(pending, () => resolveAndVote(address, { mustLoad: false }));

  const submitCommunity = (address: string) => withPendingVote({ source: 'form' }, () => resolveAndVote(address, { mustLoad: true }));

  return { votedCommunity, pendingVote, toggleVote, voteForAddress, submitCommunity };
};

interface RefreshOptions {
  voteSigner: AccountVoteSigner;
  helia: PubsubVoterOptions['helia'];
  nameResolvers: NameResolver[] | undefined;
}

/**
 * Re-sign this wallet's standing directory votes once they pass half their expiry window, if the
 * user cast them or visited their directory since the last refresh. Any other vote is left to lapse
 * and forgotten once it has. Nothing is joined or constructed unless the wallet has a stored vote.
 */
export const refreshDueDirectoryVotes = async ({ voteSigner, helia, nameResolvers }: RefreshOptions): Promise<void> => {
  const address = voteSigner.address.toLowerCase();
  const storedVotes = Object.values(useDirectoryVotesStore.getState().votes).filter((vote) => vote.address.toLowerCase() === address);
  if (storedVotes.length === 0) return;

  const { criteria: allCriteria } = await loadDirectoryVoteCriteria();
  const criteriaByContestId = new Map(allCriteria.map((criteria) => [criteria.contestId, criteria]));
  const headBlocks = new Map<number, Promise<bigint>>();

  for (const storedVote of storedVotes) {
    try {
      const criteria = criteriaByContestId.get(storedVote.contestId);
      // A retired contest or a regenerated manifest (new topic) cannot count the old vote. Skip it
      // rather than delete it: an offline start falls back to an older vendored manifest.
      if (!criteria || (await topicFor(criteria)) !== storedVote.topic) continue;

      const chain = getVotingChainClient({ chainId: criteria.bucketChainId });
      if (!chain) continue;
      let headBlock = headBlocks.get(criteria.bucketChainId);
      if (!headBlock) {
        headBlock = chain.getBlockNumber();
        headBlocks.set(criteria.bucketChainId, headBlock);
      }
      const head = Number(await headBlock);
      const isSettledWithdrawal = !storedVote.community && !storedVote.resignNextBucket;
      if (!isDirectoryVoteRefreshDue(criteria, storedVote.blockNumber, head, storedVote.resignNextBucket || isSettledWithdrawal)) continue;

      const key = getDirectoryVoteKey(storedVote.address, storedVote.contestId);
      // Stamped before the visits are read, so a visit made while the vote publishes counts for the next refresh.
      const checkedAt = Date.now();
      const isExpired = isDirectoryVoteExpired(criteria, storedVote.blockNumber, head);
      const forgetVote = () =>
        withStoredDirectoryVotesLock(async () => {
          if (isSameDirectoryVote(await readStoredDirectoryVote(key), storedVote)) useDirectoryVotesStore.getState().removeVote(storedVote.address, storedVote.contestId);
        });
      // A same-bucket change is the user's own choice still settling, so it is re-signed regardless.
      if (isSettledWithdrawal || (!storedVote.resignNextBucket && !isDirectoryVoteEngaged(storedVote, getDirectoryVoteVisits()))) {
        if (isSettledWithdrawal || isExpired) await withDirectoryVoteLock(key, forgetVote);
        continue;
      }

      await withDirectoryVoteLock(key, async () => {
        // The user may have changed or withdrawn this vote, in this tab or another, while the checks above awaited.
        if (!isSameDirectoryVote(await readStoredDirectoryVote(key), storedVote)) return;
        const voter = getOrCreateBrowserPubsubVoter({ helia, nameResolvers });
        // A record without a community is a withdrawal that still had to win against a same-bucket vote.
        const result = await publishDirectoryVote({ voter, criteria, signer: voteSigner.signer, address: voteSigner.address, community: storedVote.community });
        // An ineligible wallet (expired gold) keeps its intent, so the vote resumes after a renewal. Once the ballot
        // has expired too, the network has dropped it, and the page must not go on showing it as standing.
        if (result.status !== 'published') return isExpired ? forgetVote() : undefined;
        const { address, contestId, community } = storedVote;
        // Settling a same-bucket change is not a refresh: the user's cast still counts as their visit.
        const refreshedAt = storedVote.resignNextBucket ? storedVote.refreshedAt : checkedAt;
        const published = { address, contestId, topic: result.topic, community, blockNumber: result.blockNumber };
        // Still flagged when the ballot landed in the bucket of the change it settles, which the head read above had passed.
        const refreshed = nextDirectoryVoteRecord(storedVote, refreshedAt === undefined ? published : { ...published, refreshedAt }, criteria);
        await withStoredDirectoryVotesLock(async () => {
          // Without Web Locks another tab can still change the vote during the publish; its choice wins.
          if (!isSameDirectoryVote(await readStoredDirectoryVote(key), storedVote)) return;
          useDirectoryVotesStore.getState().setVote(refreshed);
        });
      });
    } catch (error) {
      console.warn(`Failed to refresh directory vote for '${storedVote.contestId}'`, error);
    }
  }
};

/** Refreshes the votes of the account's built-in wallet, which is derived from its private key here, not in the caller. */
export const refreshAccountDirectoryVotes = async ({ account, ...options }: Omit<RefreshOptions, 'voteSigner'> & { account: GoldAccount }): Promise<void> => {
  const voteSigner = getAccountVoteSigner(account);
  if (voteSigner) await refreshDueDirectoryVotes({ voteSigner, ...options });
};
