import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/index.js';
import type { DmOwner } from './dm-inbox';
import { dmStorageKeys } from './dm-storage-keys';
import { retiredKey } from './utils/community-preferences';

export const invalidateDmSession = (owner: Pick<DmOwner, 'id'>, existingOnly = false) => {
  const { marker, generation } = dmStorageKeys(owner.id);
  try {
    // Logout must still win if a simultaneous deletion later rolls back.
    // Never recreate keys for an account being removed.
    if (localStorage.getItem(retiredKey(owner.id))) return localStorage.removeItem(generation);
    if (existingOnly && !localStorage.getItem(generation) && !localStorage.getItem(marker)) return;
    localStorage.setItem(generation, crypto.randomUUID());
  } catch {
    // A frozen tab checks both keys before authorizing a write, even if it
    // missed the event. Remove a key if storage is too full to replace it.
    try {
      if (localStorage.getItem(generation)) localStorage.removeItem(generation);
      else localStorage.removeItem(marker);
    } catch {
      /* Storage is disabled. */
    }
  }
};

// A sibling's opt-in session can outlive a rollback, or the user's account
// can change before the lazy runtime arrives. Don't fetch the chat client,
// open its vault or create keys for someone who never enrolled.
export const watchDmLogout = () =>
  accountsStore.subscribe((state, previous) => {
    const id = previous.activeAccountId;
    if (!id) return;
    const prior = previous.accounts[id];
    if (!prior) return;
    const next = state.accounts[id];
    if (
      state.activeAccountId !== id ||
      prior.signer?.address !== next?.signer?.address ||
      (prior.forgeHosting?.signedIn && !next?.forgeHosting?.signedIn) ||
      (prior.forgeHosting?.imported && !next?.forgeHosting?.imported)
    )
      invalidateDmSession({ id }, true);
  });
