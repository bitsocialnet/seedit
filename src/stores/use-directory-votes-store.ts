import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Community } from '@bitsocial/pubsub-voting';

/** The standing vote one voting wallet cast in one directory contest. */
export interface StoredDirectoryVote {
  address: string;
  contestId: string;
  /** The contest topic the vote was published on; a regenerated manifest means a new topic. */
  topic: string;
  /** The community voted for; undefined for a withdrawal, which is forgotten once its bucket has passed and no re-sign is pending. */
  community?: Community;
  /** `bundle.blockNumber` of the latest publish, or of the ballot it replaced when that is higher, which drives the refresh schedule. */
  blockNumber: number;
  /**
   * Set when this ballot replaced another without being signed in a later bucket. Equal block numbers resolve
   * by the lowest CID, not publish order, and a lower one loses, so the choice is re-signed once the next bucket starts.
   */
  resignNextBucket?: boolean;
  /**
   * When a background refresh last re-signed this vote (ms). The next refresh needs a visit to the
   * directory after it (lib/directory-vote-visits); a vote the user just cast or changed has none.
   */
  refreshedAt?: number;
}

interface DirectoryVotesState {
  votes: Record<string, StoredDirectoryVote>;
  setVote: (vote: StoredDirectoryVote) => void;
  removeVote: (address: string, contestId: string) => void;
}

export const getDirectoryVoteKey = (address: string, contestId: string) => `${address.toLowerCase()}:${contestId}`;

const STORAGE_NAME = 'directory-votes';

/**
 * The browser's storage, except that votes it has no room for stay in memory. The ballot is already published by then, so
 * reading the older vote back would show, and later re-sign, a choice the user replaced. Once another tab saves votes,
 * those are read instead: they can be newer, and the next save here would erase them.
 */
const createVotesStorage = (storage: Storage) => {
  let unsaved: { value: string; stored: string | null } | undefined;
  return {
    getItem: (name: string) => {
      const stored = storage.getItem(name);
      if (unsaved?.stored === stored) return unsaved.value;
      unsaved = undefined;
      return stored;
    },
    setItem: (name: string, value: string) => {
      try {
        storage.setItem(name, value);
        unsaved = undefined;
      } catch (error) {
        unsaved = { value, stored: storage.getItem(name) };
        console.warn('Failed to save directory votes, keeping them for this session:', error);
      }
    },
    removeItem: (name: string) => storage.removeItem(name),
  };
};

const useDirectoryVotesStore = create<DirectoryVotesState>()(
  persist(
    (set) => ({
      votes: {},
      setVote: (vote) => set((state) => ({ votes: { ...state.votes, [getDirectoryVoteKey(vote.address, vote.contestId)]: vote } })),
      removeVote: (address, contestId) =>
        set((state) => {
          const key = getDirectoryVoteKey(address, contestId);
          if (!(key in state.votes)) return state;
          const { [key]: _removed, ...votes } = state.votes;
          return { votes };
        }),
    }),
    { name: STORAGE_NAME, storage: createJSONStorage(() => createVotesStorage(localStorage)), partialize: (state) => ({ votes: state.votes }) },
  ),
);

// Every write persists the whole map, so a tab that missed another tab's vote, or a background
// refresh in it, would erase that vote from storage. Reload the map whenever another tab saves it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_NAME) void useDirectoryVotesStore.persist?.rehydrate();
  });
}

export default useDirectoryVotesStore;
