import type { ContestTally } from '@bitsocial/pubsub-voting';
import { type DirectoryListCommunity, sortDirectoryCommunitiesByRank } from './utils/directory-list-utils';

interface RankedDirectoryVoteCommunity {
  community: DirectoryListCommunity;
  chainVerified?: boolean;
  nameResolved?: boolean;
  weight?: bigint;
  /** Submitted by a vote from Seedit rather than listed in the directory file. */
  nominated?: boolean;
}

const compareWeight = (first: RankedDirectoryVoteCommunity, second: RankedDirectoryVoteCommunity) =>
  first.weight! === second.weight! ? 0 : first.weight! > second.weight! ? -1 : 1;

/** Whether anybody has voted in a directory; until then its published list decides. */
export const hasVotes = (tally: ContestTally): boolean => tally.ranking.some(({ weight }) => weight > BigInt(0));

/**
 * Rank a directory by its vote tally; a tally row is identified by its public key. Voted communities
 * missing from the directory file are appended as nominations, which is how communities are submitted
 * from Seedit. With `orderByVotes` false (testnet contests), listed communities keep the file's order.
 */
export const rankDirectoryCommunitiesByVoteTally = (
  communities: DirectoryListCommunity[],
  tally: ContestTally | undefined,
  { orderByVotes }: { orderByVotes: boolean },
): RankedDirectoryVoteCommunity[] => {
  if (!tally) return sortDirectoryCommunitiesByRank(communities).map((community) => ({ community }));

  // Live ties ignore the file's manual scores; without votes or vote ordering the file's full ranking applies.
  const fallbackOrder =
    orderByVotes && hasVotes(tally)
      ? sortDirectoryCommunitiesByRank(communities.map((community) => ({ ...community, score: undefined })))
      : sortDirectoryCommunitiesByRank(communities);
  const fallbackIndex = new Map(fallbackOrder.map(({ address }, index) => [address, index]));
  const tallyByPublicKey = new Map(tally.ranking.map((row) => [row.community.publicKey, row]));
  // A community listed without a public key is matched by its address, a name or the key itself; the tally
  // already drops rows whose name resolves to a different key.
  const tallyByName = new Map(tally.ranking.filter((row) => row.community.name && row.nameResolved !== false).map((row) => [row.community.name!, row]));
  const findRow = (community: DirectoryListCommunity) =>
    community.publicKey ? tallyByPublicKey.get(community.publicKey) : (tallyByName.get(community.address) ?? tallyByPublicKey.get(community.address));
  const listedRows = new Set(communities.map(findRow).filter(Boolean));

  const listed = communities
    .map<RankedDirectoryVoteCommunity>((community) => {
      const row = findRow(community);
      return row
        ? { community, weight: row.weight, chainVerified: row.chainVerified, nameResolved: row.nameResolved }
        : { community, weight: BigInt(0), chainVerified: true };
    })
    .sort(
      (first, second) => (orderByVotes && compareWeight(first, second)) || fallbackIndex.get(first.community.address)! - fallbackIndex.get(second.community.address)!,
    );

  // The tally already dropped votes whose name resolves to another key; hide the rest until resolved.
  const nominated = tally.ranking
    .filter((row) => !listedRows.has(row) && row.weight > BigInt(0) && row.nameResolved !== false)
    .map<RankedDirectoryVoteCommunity>((row) => ({
      community: { address: row.community.name ?? row.community.publicKey, publicKey: row.community.publicKey },
      weight: row.weight,
      chainVerified: row.chainVerified,
      nameResolved: row.nameResolved,
      nominated: true,
    }));

  if (!orderByVotes) return [...listed, ...nominated];
  return [...listed, ...nominated].sort((first, second) => compareWeight(first, second) || Number(!!first.nominated) - Number(!!second.nominated));
};

/** Whether the network still has to confirm a row's votes: their voters' holdings, or the name they were cast with. */
export const isVoteCountPending = ({ weight, chainVerified, nameResolved }: RankedDirectoryVoteCommunity): boolean =>
  weight !== undefined && (!chainVerified || nameResolved === false);

/**
 * The community that wins a directory ranked by votes: the first, once its votes are confirmed and no submitted community
 * with more votes still waits for its name, which keeps it off the page.
 */
export const pickVoteWinner = (ranked: readonly RankedDirectoryVoteCommunity[], tally: ContestTally | undefined): DirectoryListCommunity | undefined => {
  const leader = ranked[0];
  if (!leader?.weight || isVoteCountPending(leader)) return undefined;
  const { nominated, weight } = leader;
  // Listed communities win ties; two submitted ones are in the tally's order, where the waiting one can be first.
  const isAhead = (row: ContestTally['ranking'][number]) => row.weight > weight || (nominated && row.weight === weight);
  return tally?.ranking.some((row) => row.nameResolved === false && isAhead(row)) ? undefined : leader.community;
};
