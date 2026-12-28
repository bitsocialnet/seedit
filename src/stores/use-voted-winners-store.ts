import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isDirectoryCode } from '../lib/utils/directory-codes';
import type { DirectoryListCommunity } from '../lib/utils/directory-list-utils';

export type VotedWinner = Pick<DirectoryListCommunity, 'address' | 'publicKey'>;
type VotedWinners = Readonly<Record<string, VotedWinner>>;

const isVotedWinners = (value: unknown): value is VotedWinners =>
  typeof value === 'object' && value !== null && Object.values(value).every((winner) => typeof winner?.address === 'string');

/**
 * The community that the last confirmed votes chose for each directory. Saved, so the next visit opens it before the
 * votes have loaded again. A damaged save is ignored: every page that links a community reads this while it renders.
 */
const useVotedWinnersStore = create<{ winners: VotedWinners }>()(
  persist(() => ({ winners: {} }), {
    name: 'directory-voted-winners',
    merge: (saved, initial) => {
      const winners = (saved as { winners?: unknown } | null | undefined)?.winners;
      return isVotedWinners(winners) ? { winners } : initial;
    },
  }),
);

/** The directory whose votes chose this community, as long as the directory exists. Hooks pass `codes`, as for isDirectoryCode. */
export const findVotedDirectoryCode = (winners: VotedWinners, address: string | undefined, codes?: readonly string[]): string | undefined => {
  const lowercaseAddress = address?.toLowerCase();
  return Object.keys(winners).find((directoryCode) => isDirectoryCode(directoryCode, codes) && winners[directoryCode].address.toLowerCase() === lowercaseAddress);
};

export default useVotedWinnersStore;
