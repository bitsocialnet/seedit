import { create } from 'zustand';

const STORAGE_KEY = 'modernRecentCommunities';
export const MAX_RECENT_COMMUNITIES = 5;

const storeAddresses = (addresses: string[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(addresses));
  } catch {
    // Without storage the list still holds for this session.
  }
};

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
  /** Takes a community off the list, as one the user's NSFW setting hides. */
  forgetCommunity: (address: string) => void;
}

const useRecentCommunitiesStore = create<RecentCommunitiesState>((set, get) => ({
  addresses: readInitialAddresses(),
  visitCommunity: (address) => {
    const { addresses } = get();
    if (addresses[0] === address) return;
    const next = [address, ...addresses.filter((recent) => recent !== address)].slice(0, MAX_RECENT_COMMUNITIES);
    storeAddresses(next);
    set({ addresses: next });
  },
  forgetCommunity: (address) => {
    const { addresses } = get();
    if (!addresses.includes(address)) return;
    const next = addresses.filter((recent) => recent !== address);
    storeAddresses(next);
    set({ addresses: next });
  },
}));

export default useRecentCommunitiesStore;
