import { CommunitySchema, republishIntervalBuckets, type Criteria, type NameResolver, type PubsubVoter, type VoteSigner } from '@bitsocial/pubsub-voting';
import PKCLogger from '@pkcprotocol/pkc-logger';
import { resolveCommunityRouteAddress } from './utils/community-route-utils';

const log = PKCLogger({ namespace: 'seedit:directory-vote' });

export interface DirectoryVoteTarget {
  name?: string;
  publicKey: string;
}

export type DirectoryVotePublishResult = { status: 'published'; topic: string; blockNumber: number } | { status: 'ineligible'; error: string } | { status: 'cancelled' };

interface PublishDirectoryVoteOptions {
  voter: PubsubVoter;
  criteria: Criteria;
  signer: VoteSigner;
  address: string;
  /** The community to vote for; `undefined` publishes an empty ballot, which withdraws the vote. */
  community: DirectoryVoteTarget | undefined;
  /** Asked once the slow checks are done; true signs and broadcasts nothing. */
  isCancelled?: () => boolean;
}

/**
 * Sign and broadcast one directory ballot. Eligibility is checked first because gossipsub gives
 * no acceptance feedback: a vote from a wallet without Seedit Gold would look published and never count.
 */
export const publishDirectoryVote = async ({
  voter,
  criteria,
  signer,
  address,
  community,
  isCancelled,
}: PublishDirectoryVoteOptions): Promise<DirectoryVotePublishResult> => {
  const contest = await voter.createContest({ criteria });
  if (community) {
    const eligibility = await contest.checkEligibility({ address });
    if (!eligibility.eligible) return { status: 'ineligible', error: eligibility.error };
  }

  if (isCancelled?.()) return { status: 'cancelled' };
  const vote = await voter.createContestVote({ criteria, votes: community ? [{ community, vote: 1 }] : [], signer });
  const { bundle } = await vote.publish();
  return { status: 'published', topic: contest.topic, blockNumber: bundle.blockNumber };
};

const directoryVoteLocks = new Map<string, Promise<unknown>>();

/**
 * Run one ballot operation at a time per voting wallet and contest, so a background refresh can
 * never sign a stale choice after (or between) the user's own vote changes. Every tab shares the
 * stored votes, so the lock is a Web Lock where the API exists; the in-tab queue covers older WebViews.
 */
export const withDirectoryVoteLock = <T>(key: string, operation: () => Promise<T>): Promise<T> => {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(`seedit-directory-vote:${key}`, operation);
  }
  const previous = directoryVoteLocks.get(key) ?? Promise.resolve();
  const result = previous.catch(() => undefined).then(operation);
  const settled = result.catch(() => undefined);
  directoryVoteLocks.set(key, settled);
  void settled.then(() => {
    if (directoryVoteLocks.get(key) === settled) directoryVoteLocks.delete(key);
  });
  return result;
};

/**
 * Let one tab at a time re-read and write the stored votes. Each write saves the whole map, and tabs handling
 * different contests hold different locks above, so one could erase what the other just saved.
 * Never hold it across a publish. This narrows the race and does not close it: a browser can show another tab's
 * write a moment after it grants the lock, and without Web Locks the tabs cannot exclude each other at all.
 */
export const withStoredDirectoryVotesLock = <T>(operation: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('seedit-directory-votes', operation) : operation();

export const isSameDirectoryVoteBucket = (criteria: Criteria, firstBlock: number, secondBlock: number): boolean =>
  Math.floor(firstBlock / criteria.blocksPerBucket) === Math.floor(secondBlock / criteria.blocksPerBucket);

/**
 * A vote expires `voteExpiryBuckets` after it was signed; re-sign it once half of that has passed.
 * A ballot that replaced another in its own bucket is re-signed as soon as the next bucket starts,
 * because only a higher block number is guaranteed to win.
 */
export const isDirectoryVoteRefreshDue = (criteria: Criteria, blockNumber: number, headBlock: number, resignNextBucket = false): boolean => {
  const signedBucket = Math.floor(blockNumber / criteria.blocksPerBucket);
  const headBucket = Math.floor(headBlock / criteria.blocksPerBucket);
  return resignNextBucket ? headBucket > signedBucket : headBucket >= signedBucket + republishIntervalBuckets(criteria);
};

/** A vote stops counting once the head's bucket is more than `voteExpiryBuckets` past the one it was signed in. */
export const isDirectoryVoteExpired = (criteria: Criteria, blockNumber: number, headBlock: number): boolean =>
  Math.floor(headBlock / criteria.blocksPerBucket) > Math.floor(blockNumber / criteria.blocksPerBucket) + criteria.voteExpiryBuckets;

export type DirectoryCommunityResolution = { status: 'resolved'; target: DirectoryVoteTarget } | { status: 'invalid' | 'not-found' };

/**
 * Turn a typed community address into a vote target: `name.bso`, `s/name.bso`, a raw public key, or the
 * `s/name` shorthand Seedit shows and links for a .bso name.
 */
export const resolveDirectoryCommunity = async (input: string, nameResolvers: readonly NameResolver[] | undefined): Promise<DirectoryCommunityResolution> => {
  const address = resolveCommunityRouteAddress(input.trim().replace(/^\/*(?:s\/)?|\/+$/g, ''));
  if (!address) return { status: 'invalid' };

  if (!address.includes('.')) {
    return CommunitySchema.safeParse({ publicKey: address }).success ? { status: 'resolved', target: { publicKey: address } } : { status: 'invalid' };
  }

  const name = address.toLowerCase();
  const resolver = nameResolvers?.find((candidate) => candidate.canResolve({ name }));
  if (!resolver) return { status: 'invalid' };

  const record = await resolver.resolve({ name, log });
  if (!record?.publicKey) return { status: 'not-found' };

  const target = { name, publicKey: record.publicKey };
  return CommunitySchema.safeParse(target).success ? { status: 'resolved', target } : { status: 'invalid' };
};
