import { create } from 'zustand';
import { PURE_P2P_STATS_STORAGE_KEY } from '../lib/stats-providers';

const readInitialUsePureP2PStats = (): boolean => {
  try {
    return localStorage.getItem(PURE_P2P_STATS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
};

interface StatsProvidersStore {
  /** Skips every stats provider and loads the home page's recent posts over P2P. */
  usePureP2PStats: boolean;
  setUsePureP2PStats: (value: boolean) => void;
}

const useStatsProvidersStore = create<StatsProvidersStore>((set) => ({
  usePureP2PStats: readInitialUsePureP2PStats(),
  setUsePureP2PStats: (value) => {
    try {
      if (value) {
        localStorage.setItem(PURE_P2P_STATS_STORAGE_KEY, 'true');
      } else {
        localStorage.removeItem(PURE_P2P_STATS_STORAGE_KEY);
      }
    } catch {
      // Storage can be unavailable, as in some private windows; the choice then lasts for the visit.
    }
    set({ usePureP2PStats: value });
  },
}));

export default useStatsProvidersStore;
