import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Account, Community } from '@bitsocial/bitsocial-react-hooks';
import { getPublishedProfileRecord } from '../lib/utils/author-profile-utils';

export const hasProfileRpc = (account: Account | undefined) => Boolean(account?.pkcOptions?.pkcRpcClientsOptions?.length);

interface ProfileState {
  profiles: Record<string, { local?: boolean; backup?: boolean }>;
  update: (address: string, changes: { local?: boolean; backup?: boolean }) => void;
}

/** This device's hosting choice and publishing preference follow the signing key, including after a fresh login. */
export const useProfileStore = create<ProfileState>()(
  persist(
    (set) => ({
      profiles: {},
      update: (address, changes) => set(({ profiles }) => ({ profiles: { ...profiles, [address]: { ...profiles[address], ...changes } } })),
    }),
    { name: 'seedit-profile-preferences' },
  ),
);

export const useHasLocalProfile = (account: Account | undefined) =>
  useProfileStore((state) => hasProfileRpc(account) && Boolean(state.profiles[account?.signer?.address]?.local));

/** Only offer publishing to a profile the current signer owns and has access to. */
export const getBackupAddress = (account: Account | undefined, local: boolean, community: Community | undefined): string | undefined => {
  const address = account?.signer?.address;
  if (!address) return;
  const hosting = account?.forgeHosting;
  if (hosting?.profile) return hosting.signedIn && hosting.profile.address === address ? address : undefined;
  if ((local && hasProfileRpc(account)) || getPublishedProfileRecord(community)?.suggested?.uiType === 'author') return address;
};
