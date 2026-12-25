import type { Community } from '@bitsocial/pubsub-voting';
import { getDirectoryCodeFromContestId } from './directory-vote-contest-id';

interface DirectoryVoteRecord {
  contestId: string;
  community?: Community;
  refreshedAt?: number;
}

const isVotedCommunity = (community: Community | undefined, routeIdentifier: string, communityPublicKey: string | undefined): boolean =>
  !!community &&
  (community.publicKey === routeIdentifier ||
    (!!communityPublicKey && community.publicKey === communityPublicKey) ||
    community.name?.toLowerCase() === routeIdentifier.toLowerCase());

/**
 * The directories, among those the user votes in, that a route visits: the directory it belongs to
 * (`routeDirectoryCode`: the code itself, or the directory whose list names the community), and the
 * directory of a vote for this very community, since a challenger's supporters browse the challenger
 * rather than the community the directory resolves to. `communityPublicKey`, the key of the
 * community's loaded record, matches a vote cast by pasting the key, which has no name.
 */
export const getVisitedDirectoryCodes = (
  routeIdentifier: string,
  routeDirectoryCode: string | undefined,
  votes: Iterable<DirectoryVoteRecord>,
  communityPublicKey?: string,
): string[] => {
  const codes = new Set<string>();
  for (const vote of votes) {
    const code = getDirectoryCodeFromContestId(vote.contestId);
    if (code && (code === routeDirectoryCode || isVotedCommunity(vote.community, routeIdentifier, communityPublicKey))) codes.add(code);
  }
  return [...codes].sort();
};

/**
 * Whether a standing vote may be re-signed: the user cast it after the last refresh, or visited its
 * directory since. Refreshing on app activity alone would keep a community on top with the votes of
 * people who no longer visit it, however it changes, until they think to withdraw them.
 */
export const isDirectoryVoteEngaged = (vote: DirectoryVoteRecord, directoryVisits: Readonly<Record<string, number>>): boolean => {
  if (vote.refreshedAt === undefined) return true;
  const code = getDirectoryCodeFromContestId(vote.contestId);
  const visitedAt = code === undefined ? undefined : directoryVisits[code];
  return visitedAt !== undefined && visitedAt > vote.refreshedAt;
};
