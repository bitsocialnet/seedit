import { useSyncExternalStore } from 'react';
import type { Contest, ContestTally, Criteria, PubsubVoter } from '@bitsocial/pubsub-voting';
import { getCachedDirectoryVoteCriteria, subscribeDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import { getPendingDirectoryVotePublishes, hasPublishedDirectoryVote } from '../lib/directory-vote-publishing';
import { hasVotes, pickVoteWinner, rankDirectoryCommunitiesByVoteTally } from '../lib/directory-vote-ranking';
import { getOrCreateBrowserPubsubVoter, isTestnetVotingChain } from '../lib/pubsub-voter';
import { isDirectoryCode } from '../lib/utils/directory-codes';
import { hangUpVotePeers } from '../lib/vote-peers';
import useVotedWinnersStore, { type VotedWinner } from '../stores/use-voted-winners-store';
import { getDirectoryListSnapshot } from './use-directory-list';
import { useDirectoryVoteCriteria } from './use-directory-vote-criteria';
import { usePubsubVoter } from './use-pubsub-voter';

type VoteTallySnapshot = { state: 'idle' } | { state: 'ready'; contest: Contest; tally: ContestTally } | { state: 'failed'; contest?: Contest; error: Error };

export type VoteTallyState =
  | { state: 'unavailable'; reason: 'no-contest' | 'no-voter'; criteria?: undefined; contest?: undefined; tally?: undefined; error?: undefined }
  | { state: 'joining'; criteria: Criteria; contest?: undefined; tally?: undefined; error?: undefined }
  | { state: 'ready'; criteria: Criteria; contest: Contest; tally: ContestTally; error?: undefined }
  | { state: 'failed'; criteria: Criteria; contest?: Contest; tally?: undefined; error: Error };

const IDLE_SNAPSHOT: VoteTallySnapshot = { state: 'idle' };
const getIdleSnapshot = () => IDLE_SNAPSHOT;
const subscribeIdle = () => () => {};
const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

const JOIN_RETRY_DELAY_MS = 60_000;

class VoteTallyEntry {
  readonly #criteria: Criteria;
  readonly #listeners = new Set<() => void>();
  readonly #observers = new Set<() => void>();
  readonly #voter: PubsubVoter;
  #contest: Contest | undefined;
  #contestPromise: Promise<Contest> | undefined;
  #desiredActive = false;
  #listenersAttached = false;
  #operation = Promise.resolve();
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #snapshot: VoteTallySnapshot = IDLE_SNAPSHOT;

  constructor(voter: PubsubVoter, criteria: Criteria) {
    this.#voter = voter;
    this.#criteria = criteria;
  }

  getSnapshot = (): VoteTallySnapshot => this.#snapshot;

  subscribe = (listener: () => void) => {
    const shouldStart = this.#listeners.size === 0 || this.#snapshot.state === 'failed';
    this.#listeners.add(listener);
    if (shouldStart) {
      this.#desiredActive = true;
      this.#setSnapshot(IDLE_SNAPSHOT);
      this.#queueStart();
    }

    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size > 0) return;

      this.#desiredActive = false;
      this.#snapshot = IDLE_SNAPSHOT;
      clearTimeout(this.#retryTimer);
      this.#queueStop();
    };
  };

  /** Hear every tally, like a subscriber, without keeping the contest joined. */
  observe = (listener: () => void) => {
    this.#observers.add(listener);
    return () => {
      this.#observers.delete(listener);
    };
  };

  #setSnapshot(snapshot: VoteTallySnapshot) {
    this.#snapshot = snapshot;
    clearTimeout(this.#retryTimer);
    if (snapshot.state === 'failed') this.#retryTimer = setTimeout(() => this.#queueStart(), JOIN_RETRY_DELAY_MS);
    for (const listener of [...this.#listeners, ...this.#observers]) listener();
  }

  #attachContestListeners(contest: Contest) {
    if (this.#listenersAttached) return;
    this.#listenersAttached = true;

    contest.on('update', () => {
      if (!this.#desiredActive || !contest.tally) return;
      this.#setSnapshot({ state: 'ready', contest, tally: contest.tally });
    });
    contest.on('error', (error) => {
      if (!this.#desiredActive) return;
      // Votes the contest still holds stay on the page, also when the error arrives while a returning visitor rejoins.
      if (contest.tally) this.#setSnapshot({ state: 'ready', contest, tally: contest.tally });
      else this.#setSnapshot({ state: 'failed', contest, error: asError(error) });
    });
  }

  #queueStart() {
    this.#operation = this.#operation.then(async () => {
      if (!this.#desiredActive) return;

      try {
        this.#contestPromise ??= this.#voter.createContest({ criteria: this.#criteria });
        const contest = await this.#contestPromise;
        this.#contest = contest;
        this.#attachContestListeners(contest);
        if (!this.#desiredActive) return;

        await contest.update();
        if (!this.#desiredActive) return;
        if (!contest.tally) throw new Error(`Contest '${this.#criteria.contestId}' updated without a tally`);
        this.#setSnapshot({ state: 'ready', contest, tally: contest.tally });
      } catch (error) {
        if (!this.#contest) this.#contestPromise = undefined;
        if (!this.#desiredActive) return;

        if (this.#contest?.tally) {
          this.#setSnapshot({ state: 'ready', contest: this.#contest, tally: this.#contest.tally });
        } else {
          this.#setSnapshot({ state: 'failed', contest: this.#contest, error: asError(error) });
        }
      }
    });
  }

  #queueStop() {
    this.#operation = this.#operation.then(async () => {
      if (this.#desiredActive || !this.#contest) return;
      const publishes = getPendingDirectoryVotePublishes(this.#contest);
      if (publishes) {
        // Not awaited here: a page opened meanwhile must not wait for the ballot to show the votes.
        void publishes.then(() => this.#queueStop());
        return;
      }
      if (hasPublishedDirectoryVote(this.#contest)) return;
      try {
        await this.#contest.stop();
        hangUpVotePeers(this.#voter, this.#contest.topic);
      } catch (error) {
        console.error(`Failed to stop vote tally for '${this.#criteria.contestId}'`, error);
      }
    });
  }
}

const entriesByVoter = new WeakMap<PubsubVoter, WeakMap<Criteria, VoteTallyEntry>>();

const getVoteTallyEntry = (voter: PubsubVoter, criteria: Criteria): VoteTallyEntry => {
  let entriesByCriteria = entriesByVoter.get(voter);
  if (!entriesByCriteria) {
    entriesByCriteria = new WeakMap();
    entriesByVoter.set(voter, entriesByCriteria);
  }

  let entry = entriesByCriteria.get(criteria);
  if (!entry) {
    entry = new VoteTallyEntry(voter, criteria);
    entriesByCriteria.set(criteria, entry);
  }
  return entry;
};

/** Keep a contest joined, for a ballot sent without its directory page open, until the returned function is called. */
export const holdVoteContest = (voter: PubsubVoter, criteria: Criteria): (() => void) => getVoteTallyEntry(voter, criteria).subscribe(() => {});

const TALLY_SETTLE_MS = 60_000;
const PEER_CHECK_MS = 10_000;
/** How long votes that the network has not confirmed can keep a contest joined. */
const MAX_READ_MS = 3 * 60_000;

interface WatchedContest {
  entry: VoteTallyEntry;
  /** The last tally of votes that were checked on chain. */
  tally?: ContestTally;
  /** The contest was joined a minute ago, so votes nobody has checked are no longer waited for. */
  isSettled?: boolean;
  /** Peers had a minute to answer, so a tally without votes is believed. */
  isAnswered?: boolean;
  settleTimer?: ReturnType<typeof setInterval>;
  unsubscribe?: () => void;
}

/**
 * Read the votes of every directory and save the community they choose for it. Each contest is left once it is read,
 * because a votes node has room for a few hundred tabs; while a directory page has one joined again, its votes still change
 * the saved winner. Only votes that count on Ethereum mainnet choose one. A directory without votes opens its published
 * list's winner.
 */
export const watchVotedWinners = (options: Parameters<typeof getOrCreateBrowserPubsubVoter>[0]): (() => void) => {
  const voter = getOrCreateBrowserPubsubVoter(options);
  let watched = new Map<string, WatchedContest>();

  const saveWinner = (directoryCode: string, winner: VotedWinner | undefined) => {
    const { winners } = useVotedWinnersStore.getState();
    const saved = winners[directoryCode];
    // Every community link reads this object, so votes that changed no winner must not replace it.
    if (saved?.address === winner?.address && saved?.publicKey === winner?.publicKey) return;
    const { [directoryCode]: _previous, ...others } = winners;
    try {
      useVotedWinnersStore.setState({ winners: winner ? { ...others, [directoryCode]: winner } : others });
    } catch (error) {
      console.warn('Failed to save what the directory votes chose, keeping it for this session', error);
    }
  };

  const chooseWinner = (directoryCode: string, tally: ContestTally) => {
    if (!isDirectoryCode(directoryCode)) return;
    if (!hasVotes(tally)) return saveWinner(directoryCode, undefined);
    const communities = getDirectoryListSnapshot(directoryCode).list?.communities ?? [];
    const winner = pickVoteWinner(rankDirectoryCommunitiesByVoteTally(communities, tally, { orderByVotes: true }), tally);
    // None while the name of the leading community does not resolve.
    if (winner) saveWinner(directoryCode, { address: winner.address, publicKey: winner.publicKey });
  };

  const hasPeers = (topic: string) => {
    const pubsub = options.helia.libp2p.services.pubsub as { getSubscribers: (topic: string) => unknown[] };
    return pubsub.getSubscribers(topic).length > 0;
  };

  const settle = (directoryCode: string, contest: WatchedContest, topic: string) => {
    const joinedAt = Date.now();
    let checkedAt = joinedAt;
    let peersSince = joinedAt;
    contest.settleTimer = setInterval(() => {
      const now = Date.now();
      // A late check means the device slept, and nobody could answer it then.
      if (!hasPeers(topic) || now - checkedAt > 2 * PEER_CHECK_MS) peersSince = now;
      checkedAt = now;
      if (now - joinedAt < TALLY_SETTLE_MS) return;
      contest.isSettled = true;
      contest.isAnswered = now - peersSince >= TALLY_SETTLE_MS;
      readTally(directoryCode, contest);
      const snapshot = contest.entry.getSnapshot();
      // A name counts too: it is no longer looked up once the contest is left, and a leader without one is not saved.
      const isConfirmed = snapshot.state === 'ready' && snapshot.tally.ranking.every(({ chainVerified, nameResolved }) => chainVerified && nameResolved !== false);
      if (!contest.isAnswered || (!isConfirmed && now - joinedAt < MAX_READ_MS)) return;
      stopContest(contest);
      contest.unsubscribe = contest.entry.observe(() => readTally(directoryCode, contest));
    }, PEER_CHECK_MS);
  };

  const readTally = (directoryCode: string, contest: WatchedContest) => {
    const snapshot = contest.entry.getSnapshot();
    if (snapshot.state !== 'ready') return;
    if (!contest.settleTimer) settle(directoryCode, contest, snapshot.contest.topic);
    const { contestId, ranking } = snapshot.tally;

    // A vote counts here only once its Seedit Gold is checked on chain. Anyone can keep sending votes without Gold, so
    // after a while unchecked communities are judged by their last checked votes instead of awaited.
    const unchecked = ranking.filter((row) => !row.chainVerified);
    if (unchecked.length && !contest.isSettled) return;
    const checked = new Map(contest.tally?.ranking.map((row) => [row.community.publicKey, row]));
    // Only the community that votes last chose is awaited longer: awaiting any other would let votes without Gold for it stop
    // the directory from following the checked votes.
    const winner = useVotedWinnersStore.getState().winners[directoryCode]?.publicKey;
    if (unchecked.some(({ community }) => community.publicKey === winner && !checked.has(winner))) return;

    const counted = ranking.flatMap((row) => (row.chainVerified ? row : (checked.get(row.community.publicKey) ?? [])));
    // The first tally comes before any peer has answered, so without checked votes it says nothing yet.
    if (!counted.length && !contest.tally && !contest.isAnswered) return;
    contest.tally = { contestId, ranking: counted };
    chooseWinner(directoryCode, contest.tally);
  };

  const stopContest = ({ settleTimer, unsubscribe }: WatchedContest) => {
    clearInterval(settleTimer);
    unsubscribe?.();
  };

  const watchContests = () => {
    const previous = watched;
    watched = new Map();
    for (const [directoryCode, criteria] of getCachedDirectoryVoteCriteria().criteriaByDirectoryCode) {
      if (isTestnetVotingChain(criteria.bucketChainId)) continue;
      const entry = getVoteTallyEntry(voter, criteria);
      const current = previous.get(directoryCode);
      if (current?.entry === entry) {
        watched.set(directoryCode, current);
        previous.delete(directoryCode);
        continue;
      }
      const contest: WatchedContest = { entry };
      contest.unsubscribe = entry.subscribe(() => readTally(directoryCode, contest));
      watched.set(directoryCode, contest);
      // An open directory page may have joined this contest already.
      readTally(directoryCode, contest);
    }
    previous.forEach(stopContest);
    for (const directoryCode of Object.keys(useVotedWinnersStore.getState().winners)) {
      if (!watched.has(directoryCode)) saveWinner(directoryCode, undefined);
    }
  };

  const unsubscribeCriteria = subscribeDirectoryVoteCriteria(watchContests);
  watchContests();
  return () => {
    unsubscribeCriteria();
    watched.forEach(stopContest);
  };
};

export const useVoteTally = (directoryCode: string): VoteTallyState => {
  const voterState = usePubsubVoter();
  const criteria = useDirectoryVoteCriteria(directoryCode);
  const entry = voterState.state === 'ready' && criteria ? getVoteTallyEntry(voterState.voter, criteria) : undefined;
  const snapshot = useSyncExternalStore(entry?.subscribe ?? subscribeIdle, entry?.getSnapshot ?? getIdleSnapshot, getIdleSnapshot);

  if (!criteria) return { state: 'unavailable', reason: 'no-contest' };
  if (voterState.state === 'unavailable') return { state: 'unavailable', reason: 'no-voter' };
  if (voterState.state === 'failed') return { state: 'failed', criteria, error: voterState.error };
  if (snapshot.state === 'idle') return { state: 'joining', criteria };
  if (snapshot.state === 'failed') return { state: 'failed', criteria, contest: snapshot.contest, error: snapshot.error };
  return { state: 'ready', criteria, contest: snapshot.contest, tally: snapshot.tally };
};
