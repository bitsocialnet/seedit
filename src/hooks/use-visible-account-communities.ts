import { useMemo } from 'react';
import { useAccount, useAccountCommunities } from '@bitsocial/bitsocial-react-hooks';
import useCommunityPreference from './use-community-preference';

export const isOwnedCommunity = (community: { settings?: unknown; role?: { role?: string } } | undefined) =>
  community?.settings !== undefined || community?.role?.role === 'owner';

/** Ignore unsolicited roles only in the active account's lists. Permissions and public rosters are untouched. */
const useVisibleAccountCommunities = () => {
  const account = useAccount();
  const result = useAccountCommunities();
  const communities = result.accountCommunities;
  const ignoredRoles = useCommunityPreference('ignored-roles', account?.id);
  const accountCommunities = useMemo(() => {
    if (!ignoredRoles.length) return communities;
    const hidden = new Set(ignoredRoles);
    return Object.fromEntries(Object.entries(communities).filter(([address, community]) => !hidden.has(address) || isOwnedCommunity(community)));
  }, [communities, ignoredRoles]);
  return { ...result, accountCommunities, ignoredRoles };
};

export default useVisibleAccountCommunities;
