import { useCallback } from 'react';
import { vendoredDirectoryLists } from '../lib/utils/vendored-directory-lists';
import { getShortDisplayAddress } from '../lib/utils/address-utils';
import { pickDirectoryWinner } from '../lib/utils/directory-list-utils';
import useResolvedCommunityRoute from './use-resolved-community-route';

/**
 * The winner of each vendored directory, keyed by lowercased address. Built once:
 * the vendored lists are static, and this only ever answers "is this address the
 * community a /s/<code> route currently resolves to".
 */
const vendoredWinnersByAddress: ReadonlyMap<string, string> = new Map(
  Object.entries(vendoredDirectoryLists).flatMap(([directoryCode, list]) => {
    const winner = pickDirectoryWinner(list.communities);
    return winner ? [[winner.address.toLowerCase(), directoryCode] as [string, string]] : [];
  }),
);

/**
 * How a community is named in the UI, without the `s/`: its directory code when the address is the community that
 * directory route currently resolves to, and its short address otherwise — including for a community that sits in a
 * directory but is not its winner, whose identity is its address.
 *
 * The active route is the authoritative source, because it has already resolved its directory against the live list;
 * the vendored winners only answer for a community named somewhere other than the route being viewed.
 */
export const useCommunityName = (): ((address: string | undefined) => string) => {
  const { communityAddress: routeAddress, directoryCode: routeDirectoryCode } = useResolvedCommunityRoute();

  return useCallback(
    (address) => {
      if (!address) return '';
      if (routeDirectoryCode && routeAddress && routeAddress.toLowerCase() === address.toLowerCase()) return routeDirectoryCode;
      return vendoredWinnersByAddress.get(address.toLowerCase()) ?? getShortDisplayAddress(address);
    },
    [routeAddress, routeDirectoryCode],
  );
};

/** The community's name as `s/<name>`; see useCommunityName. */
export const useCommunityDisplayName = (): ((address: string | undefined) => string) => {
  const getCommunityName = useCommunityName();
  return useCallback((address) => (address ? `s/${getCommunityName(address)}` : ''), [getCommunityName]);
};

export default useCommunityDisplayName;
