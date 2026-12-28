import { createStore } from 'zustand/vanilla';
import { accountAvailableForRecovery } from '../lib/utils/starter-account-persistence';
import { resumeAfterFailedDeletion, writeOrder } from '../lib/utils/subscription-order';

// Ordering is a display preference. Never rewrite a whole account or change its subscriptions.
export const subscriptionOrders = createStore<Map<string, string[]>>(() => new Map());
const pendingMoves = new Map<string, { check: Promise<boolean> }>();

export const saveOrder = async (id: string, order: string[]) => {
  if (!writeOrder(id, order)) {
    // Keep the displayed order while a deletion is in flight. Its rollback may restore that order.
    // Consecutive moves share the same lock request. Only the latest may apply its result.
    const pending = { check: pendingMoves.get(id)?.check ?? resumeAfterFailedDeletion(id, accountAvailableForRecovery) };
    pendingMoves.set(id, pending);
    const recovered = await pending.check;
    if (pendingMoves.get(id) !== pending) return;
    pendingMoves.delete(id);
    if (!recovered || !writeOrder(id, order)) return;
  } else pendingMoves.delete(id);
  // An empty order must also invalidate mounted consumers that read the previous value only from storage.
  subscriptionOrders.setState((current) => new Map(current).set(id, order), true);
};
