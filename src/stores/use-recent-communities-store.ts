import { create } from 'zustand';

const STORAGE_KEY = 'modernRecentCommunities';
export const MAX_RECENT_COMMUNITIES = 5;

const readInitialAddresses = (): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((address): address is string => typeof address === 'string').slice(0, MAX_RECENT_COMMUNITIES) : [];
  } catch {
    return [];
  }
};

interface RecentCommunitiesState {
  /** The communities last visited, the latest first, as reddit's navigation lists them. */
  addresses: string[];
  visitCommunity: (address: string) => void;
}

const useRecentCommunitiesStore = create<RecentCommunitiesState>((set, get) => ({
  addresses: readInitialAddresses(),
  visitCommunity: (address) => {
    const { addresses } = get();
    if (addresses[0] === address) return;
    const next = [address, ...addresses.filter((recent) => recent !== address)].slice(0, MAX_RECENT_COMMUNITIES);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Without storage the list still holds for this session.
    }
    set({ addresses: next });
  },
}));

export default useRecentCommunitiesStore;
