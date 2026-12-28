import { useMemo } from 'react';
import { useAccount, useAccountCommunities } from '@bitsocial/bitsocial-react-hooks';
import { savePreference } from '../lib/utils/community-preferences';
import useCommunityPreference from './use-community-preference';

export const isOwnedCommunity = (community: { settings?: unknown; role?: { role?: string } } | undefined) =>
  community?.settings !== undefined || community?.role?.role === 'owner';

export const useIgnoredAddresses = (id?: string) => {
  const ignored = useCommunityPreference('ignored-roles', id);
  return useMemo(() => new Set(ignored), [ignored]);
};

/** Ignore unsolicited roles only in the active account's lists. Permissions and public rosters are untouched. */
const useVisibleAccountCommunities = () => {
  const account = useAccount();
  const result = useAccountCommunities();
  const communities = result.accountCommunities;
  const id = account?.id;
  const ignoredRoles = useIgnoredAddresses(id);
  const accountCommunities = useMemo(() => {
    if (!ignoredRoles.size) return communities;
    return Object.fromEntries(Object.entries(communities).filter(([address, community]) => !ignoredRoles.has(address) || isOwnedCommunity(community)));
  }, [communities, ignoredRoles]);
  const ignoreRole = (address: string) => {
    if (!id || !Object.hasOwn(accountCommunities, address) || isOwnedCommunity(accountCommunities[address])) return;
    savePreference('ignored-roles', id, [...ignoredRoles, address]);
  };
  return { ...result, accountCommunities, ignoredRoles, ignoreRole };
};

export default useVisibleAccountCommunities;
