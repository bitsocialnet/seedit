import { createStore } from 'zustand/vanilla';
import { accountAvailableForRecovery } from '../lib/utils/starter-account-persistence';
import { preferenceKey, readPreference, resumeAfterFailedDeletion, retiredKey, writePreference, type CommunityPreference } from '../lib/utils/community-preferences';

// Keep display preferences on this device. Never overwrite an account, its public roles or its subscriptions.
export const communityPreferences = createStore<Map<string, string[]>>(() => new Map());
const pendingMoves = new Map<string, { check: Promise<boolean> }>();
const sessionOnly = new WeakSet<string[]>();

const displayPreference = (key: string, value: string[]) => {
  communityPreferences.setState((current) => new Map(current).set(key, value), true);
};

export const savePreference = async (name: CommunityPreference, id: string, order: string[]) => {
  const key = preferenceKey(name, id);
  let written = writePreference(name, id, order);
  if (!written) {
    // Keep the displayed order while a deletion is in flight. Its rollback may restore that order.
    // Consecutive moves share the same lock request. Only the latest may apply its result.
    const pending = { check: pendingMoves.get(key)?.check ?? resumeAfterFailedDeletion(id, accountAvailableForRecovery) };
    pendingMoves.set(key, pending);
    const recovered = await pending.check;
    if (pendingMoves.get(key) !== pending) return;
    pendingMoves.delete(key);
    if (!recovered) return;
    written = writePreference(name, id, order);
    if (!written) return;
  } else pendingMoves.delete(key);
  if (written === 'session') sessionOnly.add(order);
  // An empty order must also invalidate mounted consumers that read the previous value only from storage.
  displayPreference(key, order);
};

// Ignoring and restoring are independent edits, unlike replacing the entire subscription order.
// Serialize through recovery and read inside the lock, even if a storage event has not arrived yet.
const queuedRoles = new Map<string, Promise<void>>();
export const setRoleIgnored = async (id: string, address: string, ignored: boolean) => {
  const key = preferenceKey('ignored-roles', id);
  const update = () => {
    const current = communityPreferences.getState().get(key);
    const next = new Set(current && sessionOnly.has(current) ? current : readPreference('ignored-roles', id));
    if (ignored) next.add(address);
    else next.delete(address);
    return savePreference('ignored-roles', id, [...next]);
  };
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(key, update);
  // Without Web Locks we can still serialize concurrent edits from this tab.
  const pending = (queuedRoles.get(key) ?? Promise.resolve()).then(update);
  queuedRoles.set(key, pending);
  try {
    await pending;
  } finally {
    if (queuedRoles.get(key) === pending) queuedRoles.delete(key);
  }
};

if (typeof window !== 'undefined') {
  const roles = preferenceKey('ignored-roles', '');
  const retirement = retiredKey('');
  window.addEventListener('storage', ({ key }) => {
    // A rollback can restore the list before it releases the account's retirement marker.
    const id = key?.startsWith(roles) ? key.slice(roles.length) : key?.startsWith(retirement) ? key.slice(retirement.length) : undefined;
    if (id) displayPreference(roles + id, readPreference('ignored-roles', id));
  });
}
