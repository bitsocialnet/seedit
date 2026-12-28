import { useParams } from 'react-router-dom';
import { getDirectoryCodes, isDirectoryCode, isWellFormedDirectoryCode, type KnownDirectoryCodes, type SeeditDirectoryCode } from '../lib/utils/directory-codes';
import { pickDirectoryWinner, pickRouteWinner, type DirectoryList, type DirectoryListCommunity } from '../lib/utils/directory-list-utils';
import { resolveCommunityRouteAddress } from '../lib/utils/community-route-utils';
import useVotedWinnersStore, { type VotedWinner } from '../stores/use-voted-winners-store';
import { useDirectoryList } from './use-directory-list';
import { useDirectoryRegistry } from './use-directory-registry';

export interface ResolvedCommunityRoute {
  routeIdentifier: string | undefined;
  communityAddress: string | undefined;
  directoryCode: SeeditDirectoryCode | undefined;
  directoryList: DirectoryList | null;
  /** The published revision that names this community, for joining it as the directory's choice; none for one that only the votes chose. */
  directoryRevision: number | undefined;
  winner: DirectoryListCommunity | undefined;
  isDirectory: boolean;
  isResolving: boolean;
  error: Error | null;
}

export const resolveCommunityRouteSnapshot = (
  routeIdentifier: string | undefined,
  directoryList: DirectoryList | null,
  loading: boolean,
  error: Error | null,
  { codes, settled }: KnownDirectoryCodes = { codes: getDirectoryCodes(), settled: true },
  votedWinner?: VotedWinner,
): ResolvedCommunityRoute => {
  const directoryCode = isDirectoryCode(routeIdentifier, codes) ? routeIdentifier : undefined;
  // Until the published directories load, a well-formed code may still name a directory added after this build.
  const awaitingDirectoryCodes = !directoryCode && !settled && isWellFormedDirectoryCode(routeIdentifier);
  const winner = directoryCode ? pickRouteWinner(directoryList, votedWinner) : undefined;
  const isPublishedWinner = Boolean(winner && directoryList && winner === pickDirectoryWinner(directoryList.communities));

  return {
    routeIdentifier,
    communityAddress: directoryCode ? winner?.address : awaitingDirectoryCodes ? undefined : resolveCommunityRouteAddress(routeIdentifier),
    directoryCode,
    directoryList: directoryCode ? directoryList : null,
    directoryRevision: isPublishedWinner ? directoryList?.revision : undefined,
    winner,
    isDirectory: Boolean(directoryCode),
    isResolving: Boolean((directoryCode && loading && !winner) || awaitingDirectoryCodes),
    error: directoryCode ? error : null,
  };
};

/** Resolve only the current route. Account subscriptions and home feeds must not use this hook. */
const useResolvedCommunityRoute = (routeIdentifierOverride?: string): ResolvedCommunityRoute => {
  const params = useParams<{ communityAddress?: string }>();
  const routeIdentifier = routeIdentifierOverride ?? params.communityAddress;
  // Re-resolve when directories published after this build become known.
  const { codes, settled } = useDirectoryRegistry();
  const directoryCode = isDirectoryCode(routeIdentifier, codes) ? routeIdentifier : undefined;
  const { list, loading, error } = useDirectoryList(directoryCode);
  const votedWinner = useVotedWinnersStore(({ winners }) => (directoryCode ? winners[directoryCode] : undefined));

  return resolveCommunityRouteSnapshot(routeIdentifier, list, loading, error, { codes, settled }, votedWinner);
};

export default useResolvedCommunityRoute;
