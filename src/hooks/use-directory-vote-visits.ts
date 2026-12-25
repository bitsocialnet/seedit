import { useEffect, useMemo, useRef } from 'react';
import type { Community } from '@bitsocial/bitsocial-react-hooks';
import useCommunitiesStore from '@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js';
import { getVisitedDirectoryCodes } from '../lib/directory-vote-engagement';
import { recordDirectoryVoteVisits } from '../lib/directory-vote-visits';
import { resolveCommunityRouteAddress } from '../lib/utils/community-route-utils';
import { isDirectoryCode } from '../lib/utils/directory-codes';
import { vendoredDirectoryLists } from '../lib/utils/vendored-directory-lists';
import useDirectoryVotesStore from '../stores/use-directory-votes-store';
import { useDirectoryRegistry } from './use-directory-registry';

/** The directory whose bundled list names this community, the only lists known without fetching every directory. */
const getListedDirectoryCode = (address: string): string | undefined =>
  Object.values(vendoredDirectoryLists).find(({ communities }) => communities.some((community) => community.address.toLowerCase() === address.toLowerCase()))
    ?.directoryCode;

/**
 * Records a visit to each directory the user votes in that this route belongs to, on arrival and whenever the tab comes
 * back into view, so those votes keep being refreshed (see refreshDueDirectoryVotes). `routeSegment` is a
 * directory code or a community as its /s/ route names it.
 */
export const useDirectoryVoteVisits = (routeSegment: string | undefined): void => {
  const { codes: directoryCodes } = useDirectoryRegistry();
  const isDirectory = isDirectoryCode(routeSegment, directoryCodes);
  const routeIdentifier = isDirectory ? routeSegment : resolveCommunityRouteAddress(routeSegment);
  const votes = useDirectoryVotesStore((state) => state.votes);
  const hasVotes = Object.keys(votes).length > 0;
  // The key of the record the community view loads, read from the store without fetching, so a vote cast by key alone
  // still counts visits to the community's name route.
  const communityPublicKey = useCommunitiesStore(({ communities }: { communities: Record<string, Community> }) =>
    hasVotes && routeIdentifier ? Object.values(communities).find((community) => community?.address === routeIdentifier)?.publicKey : undefined,
  );
  // Joined into a string so a vote refresh, which leaves the codes unchanged, does not record again.
  const visitedCodes = useMemo(() => {
    if (!routeIdentifier) return '';
    const routeDirectoryCode = isDirectory ? routeIdentifier : getListedDirectoryCode(routeIdentifier);
    return getVisitedDirectoryCodes(routeIdentifier, routeDirectoryCode, Object.values(votes), communityPublicKey).join(' ');
  }, [routeIdentifier, isDirectory, communityPublicKey, votes]);
  const arrival = useRef<{ routeIdentifier?: string; codes: string[] }>({ codes: [] });

  useEffect(() => {
    const codes = visitedCodes ? visitedCodes.split(' ') : [];
    // Arriving on a route visits its directories once. A code that starts matching while the user stays, as the
    // community's record loads or a vote is cast, records only itself, so a vote refreshed since the arrival is not
    // counted as visited again.
    const previous = arrival.current;
    const newCodes = previous.routeIdentifier === routeIdentifier ? codes.filter((code) => !previous.codes.includes(code)) : codes;
    arrival.current = { routeIdentifier, codes };
    if (codes.length === 0) return;
    const recordWhenVisible = () => {
      if (document.visibilityState === 'visible') recordDirectoryVoteVisits(codes);
    };
    recordDirectoryVoteVisits(newCodes);
    document.addEventListener('visibilitychange', recordWhenVisible);
    return () => document.removeEventListener('visibilitychange', recordWhenVisible);
  }, [routeIdentifier, visitedCodes]);
};
