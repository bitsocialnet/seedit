import { create } from 'zustand';
import type { DmOwner, dmThreads } from '../lib/dm-inbox';
import type { DmSnapshot } from '../lib/dm-types';

type Phase = 'loading' | 'paused' | 'setup' | 'publish' | 'active' | 'inactive' | 'unsupported' | 'no-account';
type DmState = {
  owner?: DmOwner;
  phase: Phase;
  data?: DmSnapshot;
  threads: ReturnType<typeof dmThreads>;
  peer?: string;
  discovery?: 'loading' | 'dm_unavailable' | 'dm_missing' | 'dm_invalid';
  drafts: Record<string, string>;
  working: boolean;
  syncing: boolean;
  error?: 'dm_save_failed' | 'dm_activation_failed' | 'dm_profile_required' | 'dm_invalid' | 'dm_expired';
  syncFailed: boolean;
  rejected: boolean;
};

export const initialDmState = (): DmState => ({
  phase: 'loading',
  threads: [],
  drafts: {},
  working: false,
  syncing: false,
  syncFailed: false,
  rejected: false,
});
// This store is memory-only. The ordinary build can drop its initializer.
const useDmStore = /* @__PURE__ */ create<DmState>(() => initialDmState());
export default useDmStore;
