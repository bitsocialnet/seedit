import { createStore } from 'zustand/vanilla';
import { accountAvailableForRecovery } from '../lib/utils/starter-account-persistence';
import { preferenceKey, resumeAfterFailedDeletion, writePreference, type CommunityPreference } from '../lib/utils/community-preferences';

// Keep display preferences on this device. Never overwrite an account, its public roles or its subscriptions.
export const communityPreferences = createStore<Map<string, string[]>>(() => new Map());
const pendingMoves = new Map<string, { check: Promise<boolean> }>();

export const savePreference = async (name: CommunityPreference, id: string, order: string[]) => {
  const key = preferenceKey(name, id);
  if (!writePreference(name, id, order)) {
    // Keep the displayed order while a deletion is in flight. Its rollback may restore that order.
    // Consecutive moves share the same lock request. Only the latest may apply its result.
    const pending = { check: pendingMoves.get(key)?.check ?? resumeAfterFailedDeletion(id, accountAvailableForRecovery) };
    pendingMoves.set(key, pending);
    const recovered = await pending.check;
    if (pendingMoves.get(key) !== pending) return;
    pendingMoves.delete(key);
    if (!recovered || !writePreference(name, id, order)) return;
  } else pendingMoves.delete(key);
  // An empty order must also invalidate mounted consumers that read the previous value only from storage.
  communityPreferences.setState((current) => new Map(current).set(key, order), true);
};
