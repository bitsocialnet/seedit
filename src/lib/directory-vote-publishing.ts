import {
  CommunitySchema,
  republishIntervalBuckets,
  type Community,
  type Contest,
  type Criteria,
  type NameResolver,
  type PubsubVoter,
  type VoteSigner,
} from '@bitsocial/pubsub-voting';
import PKCLogger from '@pkcprotocol/pkc-logger';
import { resolveCommunityRouteAddress } from './utils/community-route-utils';
import { waitForVotePeers } from './vote-peers';

const log = PKCLogger({ namespace: 'seedit:directory-vote' });

type DirectoryVotePublishResult = { status: 'published'; topic: string; blockNumber: number } | { status: 'ineligible' } | { status: 'cancelled' };

interface PublishDirectoryVoteOptions {
  voter: PubsubVoter;
  criteria: Criteria;
  signer: VoteSigner;
  address: string;
  /** The community to vote for; `undefined` publishes an empty ballot, which withdraws the vote. */
  community: Community | undefined;
  /** Asked once the slow checks are done, and again right before the ballot is signed; true signs and broadcasts nothing. */
  isCancelled?: () => boolean;
}

const publishesByContest = new WeakMap<Contest, Promise<unknown>>();
const contestsWithBallot = new WeakSet<Contest>();

/**
 * Whether this tab sent a ballot to the contest. A peer that could not check the ballot drops it without a word, and
 * only a tab still on the topic offers it again.
 */
export const hasPublishedDirectoryVote = (contest: Contest): boolean => contestsWithBallot.has(contest);

/**
 * Settles once every ballot being published to this contest has; undefined when there is none. Stopping the contest
 * before that loses the ballot: the page that cast it and the publish share one contest, and a stopped one sends nothing.
 */
export const getPendingDirectoryVotePublishes = (contest: Contest): Promise<unknown> | undefined => publishesByContest.get(contest);

const trackDirectoryVotePublish = <T>(contest: Contest, publishing: Promise<T>): Promise<T> => {
  const settled = Promise.allSettled([publishesByContest.get(contest), publishing]).then(() => {
    if (publishesByContest.get(contest) === settled) publishesByContest.delete(contest);
  });
  publishesByContest.set(contest, settled);
  return publishing;
};

const publishToContest = async (
  contest: Contest,
  { voter, criteria, signer, address, community, isCancelled }: PublishDirectoryVoteOptions,
): Promise<DirectoryVotePublishResult> => {
  if (community) {
    const eligibility = await contest.checkEligibility({ address });
    if (!eligibility.eligible) return { status: 'ineligible' };
  }

  await waitForVotePeers(voter, contest.topic);
  if (isCancelled?.()) return { status: 'cancelled' };
  // publish() still joins the topic and reads the chain head before it asks for the signature.
  let isSigningCancelled = false;
  const cancellableSigner: VoteSigner = {
    address: () => signer.address(),
    signBallot: (typedData) => {
      if (isCancelled?.()) {
        isSigningCancelled = true;
        throw new Error('The vote was cancelled before it was signed');
      }
      return signer.signBallot(typedData);
    },
  };
  try {
    const vote = await voter.createContestVote({ criteria, votes: community ? [{ community, vote: 1 }] : [], signer: isCancelled ? cancellableSigner : signer });
    const { bundle } = await vote.publish();
    contestsWithBallot.add(contest);
    return { status: 'published', topic: contest.topic, blockNumber: bundle.blockNumber };
  } catch (error) {
    if (isSigningCancelled) return { status: 'cancelled' };
    throw error;
  }
};

/**
 * Sign and broadcast one directory ballot. Eligibility is checked first because gossipsub gives
 * no acceptance feedback: a vote from a wallet without Seedit Gold would look published and never count.
 */
export const publishDirectoryVote = async (options: PublishDirectoryVoteOptions): Promise<DirectoryVotePublishResult> => {
  const contest = await options.voter.createContest({ criteria: options.criteria });
  return trackDirectoryVotePublish(contest, publishToContest(contest, options));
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

/** Whether a ballot was signed in a later bucket than another, the only order in which it is sure to replace it. */
export const isLaterDirectoryVoteBucket = (criteria: Criteria, block: number, previousBlock: number): boolean =>
  Math.floor(block / criteria.blocksPerBucket) > Math.floor(previousBlock / criteria.blocksPerBucket);

/**
 * A vote expires `voteExpiryBuckets` after it was signed; re-sign it once half of that has passed.
 * A ballot that replaced another in its own bucket is re-signed as soon as the next bucket starts,
 * because only a higher block number is guaranteed to win.
 */
export const isDirectoryVoteRefreshDue = (criteria: Criteria, blockNumber: number, headBlock: number, resignNextBucket: boolean): boolean => {
  const signedBucket = Math.floor(blockNumber / criteria.blocksPerBucket);
  const headBucket = Math.floor(headBlock / criteria.blocksPerBucket);
  return resignNextBucket ? headBucket > signedBucket : headBucket >= signedBucket + republishIntervalBuckets(criteria);
};

/** A vote stops counting once the head's bucket is more than `voteExpiryBuckets` past the one it was signed in. */
export const isDirectoryVoteExpired = (criteria: Criteria, blockNumber: number, headBlock: number): boolean =>
  Math.floor(headBlock / criteria.blocksPerBucket) > Math.floor(blockNumber / criteria.blocksPerBucket) + criteria.voteExpiryBuckets;

/**
 * Turn a typed community address into a vote target: `name.bso`, `s/name.bso`, a raw public key, or the
 * `s/name` shorthand Seedit shows and links for a .bso name. Undefined for an address that names no community.
 */
export const resolveDirectoryCommunity = async (
  input: string,
  nameResolvers: readonly NameResolver[] | undefined,
  abortSignal?: AbortSignal,
): Promise<Community | undefined> => {
  const address = resolveCommunityRouteAddress(input.trim().replace(/^\/*(?:s\/)?|\/+$/g, ''));
  if (!address) return undefined;

  if (!address.includes('.')) {
    return CommunitySchema.safeParse({ publicKey: address }).data;
  }

  const name = address.toLowerCase();
  const resolver = nameResolvers?.find((candidate) => candidate.canResolve({ name }));
  if (!resolver) return undefined;

  const record = await resolver.resolve({ name, abortSignal, log });
  if (!record?.publicKey) return undefined;

  return CommunitySchema.safeParse({ name, publicKey: record.publicKey }).data;
};
