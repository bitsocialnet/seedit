import { useCallback } from 'react';
import { vendoredDirectoryLists } from '../lib/utils/vendored-directory-lists';
import { getShortDisplayAddress } from '../lib/utils/address-utils';
import { getCommunityPath, getDirectoryPath } from '../lib/utils/community-route-utils';
import type { SeeditDirectoryCode } from '../lib/utils/directory-codes';
import { pickDirectoryWinner, type DirectoryList } from '../lib/utils/directory-list-utils';
import { getDirectoryListSnapshot, useDirectoryList } from './use-directory-list';
import useResolvedCommunityRoute from './use-resolved-community-route';

/**
 * The winner of each vendored directory, keyed by lowercased address. Built once:
 * the vendored lists are static, and this only ever answers "is this address the
 * community a /s/<code> route currently resolves to".
 */
const vendoredWinnersByAddress: ReadonlyMap<string, SeeditDirectoryCode> = new Map(
  Object.entries(vendoredDirectoryLists).flatMap(([directoryCode, list]) => {
    const winner = pickDirectoryWinner(list.communities);
    return winner ? [[winner.address.toLowerCase(), directoryCode as SeeditDirectoryCode] as const] : [];
  }),
);

/**
 * Every community the vendored lists name, with its directory: winners first, then the other candidates, any of which
 * may have won since this build. A link checks the directory's current list before naming a community by it.
 */
const vendoredDirectoryByAddress: ReadonlyMap<string, SeeditDirectoryCode> = new Map([
  ...Object.entries(vendoredDirectoryLists).flatMap(([directoryCode, list]) =>
    list.communities.map(({ address }) => [address.toLowerCase(), directoryCode as SeeditDirectoryCode] as const),
  ),
  ...vendoredWinnersByAddress,
]);

const isDirectoryWinner = (list: DirectoryList | null | undefined, lowercaseAddress: string | undefined): boolean =>
  Boolean(list && lowercaseAddress && pickDirectoryWinner(list.communities)?.address.toLowerCase() === lowercaseAddress);

/**
 * For an event handler, such as a chosen search suggestion: the directory that resolves to this community by the list
 * this page load holds for it, as useCommunityLink decides it during render.
 */
export const getCurrentDirectoryCode = (address: string): SeeditDirectoryCode | undefined => {
  const lowercaseAddress = address.toLowerCase();
  const directoryCode = vendoredDirectoryByAddress.get(lowercaseAddress);
  return directoryCode && isDirectoryWinner(getDirectoryListSnapshot(directoryCode).list, lowercaseAddress) ? directoryCode : undefined;
};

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

/**
 * As useCommunityName, but a community the bundled lists name is named by its directory only while the directory's
 * current list, as this page load holds it, picks it. For names that also decide where a choice leads, such as search
 * suggestions, which cannot subscribe to every directory's list.
 */
export const useCurrentCommunityName = (): ((address: string | undefined) => string) => {
  const { communityAddress: routeAddress, directoryCode: routeDirectoryCode } = useResolvedCommunityRoute();

  return useCallback(
    (address) => {
      if (!address) return '';
      if (routeDirectoryCode && routeAddress && routeAddress.toLowerCase() === address.toLowerCase()) return routeDirectoryCode;
      return getCurrentDirectoryCode(address) ?? getShortDisplayAddress(address);
    },
    [routeAddress, routeDirectoryCode],
  );
};

/** The community's name as `s/<name>`; see useCommunityName. */
export const useCommunityDisplayName = (): ((address: string | undefined) => string) => {
  const getCommunityName = useCommunityName();
  return useCallback((address) => (address ? `s/${getCommunityName(address)}` : ''), [getCommunityName]);
};

/**
 * How one community is named and linked: by its directory, `s/<code>` and its route, while it is the community that
 * directory currently resolves to, as the directory's current list says; by its own address otherwise, including once
 * another community has taken the directory over. Post permalinks keep the exact address (see
 * docs/architecture/directory-routes.md).
 */
export const useCommunityLink = (address: string | undefined): { name: string; path: string } => {
  const { communityAddress: routeAddress, directoryCode: routeDirectoryCode } = useResolvedCommunityRoute();
  const lowercaseAddress = address?.toLowerCase();
  const isRouteWinner = Boolean(routeDirectoryCode && lowercaseAddress && routeAddress?.toLowerCase() === lowercaseAddress);
  // Only a community the bundled lists name is checked against its directory's current list.
  const candidateCode = !isRouteWinner && lowercaseAddress ? vendoredDirectoryByAddress.get(lowercaseAddress) : undefined;
  const { list } = useDirectoryList(candidateCode);
  const isCurrentWinner = isDirectoryWinner(list, lowercaseAddress);
  const directoryCode = isRouteWinner ? routeDirectoryCode : isCurrentWinner ? candidateCode : undefined;

  if (!address) return { name: '', path: '' };
  if (directoryCode) return { name: directoryCode, path: getDirectoryPath(directoryCode) };
  return { name: getShortDisplayAddress(address), path: getCommunityPath(address) };
};

export default useCommunityDisplayName;
