import { useParams, useSearchParams } from 'react-router-dom';
import { useCommunities, type Community } from '@bitsocial/bitsocial-react-hooks';
import { isDirectoryCode, isWellFormedDirectoryCode, type SeeditDirectoryCode } from '../lib/utils/directory-codes';
import type { ContestTally } from '@bitsocial/pubsub-voting';
import { isVoteCountPending, pickVoteWinner, rankDirectoryCommunitiesByVoteTally } from '../lib/directory-vote-ranking';
import { pickDirectoryWinner, type DirectoryListCommunity } from '../lib/utils/directory-list-utils';
import { communityMatchesSearch, directoryMatchesSearch, getDirectoryMetadata, getDirectorySearchTags } from '../lib/utils/directory-search-utils';
import { getCommunityIdentifiers } from './use-community-identifier';
import { useDirectoryList } from './use-directory-list';
import { useDirectoryRegistry } from './use-directory-registry';

// Directories are the reserved /s/ routes communities compete for; both interfaces' directory pages use these hooks.

/** The ?q search text of a directory page, replaced in place so typing does not stack history entries. */
export const useDirectorySearchQuery = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const setQuery = (nextQuery: string) => {
    const nextSearchParams = new URLSearchParams(searchParams);
    if (nextQuery) nextSearchParams.set('q', nextQuery);
    else nextSearchParams.delete('q');
    setSearchParams(nextSearchParams, { replace: true });
  };
  return { query, setQuery };
};

/** The route's directory code, the directory it names once known, and whether it names none. */
export const useDirectoryRoute = () => {
  const { directoryCode } = useParams();
  const { codes, settled } = useDirectoryRegistry();
  const isKnownDirectory = isDirectoryCode(directoryCode, codes);
  // A code may belong to a directory published after this build; wait for the published codes before calling it unknown.
  const isUnknownDirectory = Boolean(directoryCode) && !isKnownDirectory && (settled || !isWellFormedDirectoryCode(directoryCode));
  return { directoryCode, knownDirectoryCode: isKnownDirectory ? (directoryCode as SeeditDirectoryCode) : undefined, isUnknownDirectory };
};

/** Every directory, and whether any matches the search text. */
export const useDirectoryIndex = (query: string) => {
  const { codes, defaults } = useDirectoryRegistry();
  const hasMatch = codes.some((directoryCode) =>
    directoryMatchesSearch(query, directoryCode, getDirectoryMetadata(directoryCode, defaults), getDirectorySearchTags(directoryCode, defaults)),
  );
  return { codes, hasMatch };
};

/** One directory's title, description, tags, current list and winner, and whether it matches the search text. */
export const useDirectoryEntry = (directoryCode: SeeditDirectoryCode, query = '') => {
  const { list, error } = useDirectoryList(directoryCode);
  const { defaults } = useDirectoryRegistry();
  const metadata = getDirectoryMetadata(directoryCode, defaults);
  const tags = getDirectorySearchTags(directoryCode, defaults);
  return {
    list,
    error,
    title: metadata.title,
    description: metadata.description,
    tags,
    winner: list ? pickDirectoryWinner(list.communities) : undefined,
    matchesSearch: directoryMatchesSearch(query, directoryCode, metadata, tags),
  };
};

export interface DirectoryCandidate {
  candidate: DirectoryListCommunity;
  community: Community;
  /** Position in the ranking, counting candidates the search hides. */
  rankIndex: number;
  isWinner: boolean;
  /** Votes for the candidate; undefined while the directory has no live tally. */
  votes?: bigint;
  /** The network has not confirmed the candidate's votes yet. */
  isVoteCountPending: boolean;
  /** In the page because someone voted for it, not in the published list. */
  nominated: boolean;
}

interface DirectoryVotes {
  tally?: ContestTally;
  /** Whether votes order the candidates and pick the winner. Testnet votes are only shown. */
  orderByVotes: boolean;
}

/**
 * A directory's candidates in rank order, loaded as communities, with those matching the search text. `winner` is the
 * vote's winner where votes decide, undefined until the leading votes are confirmed; `listedWinner` is the published
 * list's, which the /s/ route and subscriptions keep following until a new list revision names another (see
 * docs/architecture/directory-routes.md).
 */
export const useDirectoryCandidates = (directoryCode: SeeditDirectoryCode, query: string, { tally, orderByVotes }: DirectoryVotes) => {
  const { list, error, winner: listedWinner } = useDirectoryEntry(directoryCode);
  const rows = list ? rankDirectoryCommunitiesByVoteTally(list.communities, tally, { orderByVotes }) : [];
  const ranked = rows.map(({ community }) => community);
  const hasVotes = tally?.ranking.some(({ weight }) => weight > BigInt(0));
  const winner = orderByVotes && hasVotes ? pickVoteWinner(rows, tally) : listedWinner;
  const { communities } = useCommunities({ communities: getCommunityIdentifiers(ranked.map(({ address }) => address)) });
  // Index by address rather than by request position: a candidate that has not loaded yet must keep
  // its rank instead of dropping out of the competition, and must never inherit a neighbour's data.
  const loadedCommunities = new Map(
    Object.values(communities ?? {})
      .filter((community): community is Community => Boolean(community?.address))
      .map((community) => [community.address, community]),
  );
  const visibleCandidates = rows.reduce<DirectoryCandidate[]>((matches, row, rankIndex) => {
    const candidate = row.community;
    const community = loadedCommunities.get(candidate.address) ?? ({ address: candidate.address } as Community);
    if (communityMatchesSearch(query, candidate, community)) {
      matches.push({
        candidate,
        community,
        rankIndex,
        isWinner: candidate.address === winner?.address,
        votes: row.weight,
        isVoteCountPending: isVoteCountPending(row),
        nominated: Boolean(row.nominated),
      });
    }
    return matches;
  }, []);
  return { list, error, ranked, winner, listedWinner, visibleCandidates };
};
